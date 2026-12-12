"""用单个 UDP 会话等待服务器空位，确认后向 Steam 发出连接请求。"""

from __future__ import annotations

import math
import threading
import time
from typing import Any

from . import a2s, launch
from .connection import ConnectionLog

# 原启动器的预留位提示：70 人上限、人数到 62 时会提醒普通用户可能挤不进去
RESERVED_MAX = 70
RESERVED_NEAR = 62
DEFAULT_INTERVAL = 0.5
MAX_HANDOFFS = 4
RETRY_PAUSE = 2.0
CONFIRM_DELAY = 0.1
MIN_FAST_TIMEOUT = 0.3


class QueueWatcher:
    """一台服务器的排队监视器（线程内循环，一个实例对应一次排队）。"""

    def __init__(self, address: str, label: str = "", interval: float = DEFAULT_INTERVAL,
                 timeout: float = 2.0, retries: int = 2, gmod_path: str = "",
                 dry_run: bool = False) -> None:
        addr = a2s.parse_address(address)          # 非法地址抛 ValueError
        self.address = str(addr)
        self.key = addr.key
        self._addr = addr
        self.label = label or str(addr)
        interval = float(interval)
        if not math.isfinite(interval) or interval > threading.TIMEOUT_MAX:
            raise ValueError("挤服探测间隔必须为有限秒数")
        self.interval = max(DEFAULT_INTERVAL, interval)
        self.timeout = max(0.5, float(timeout))
        self._fast_timeout = self.timeout
        self.retries = max(1, int(retries))
        self.gmod_path = gmod_path
        self.dry_run = dry_run

        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._session: a2s.Session | None = None

        self._status = "watching"
        self._started_at = time.time()
        self._finished_at: float | None = None
        self._last_probe_at = 0.0
        self._attempts = 0
        self._handoffs = 0
        self._retry_reason = ""
        self._last_full = 0.0
        self._monitor: ConnectionLog | None = None
        self._players: int | None = None
        self._max_players: int | None = None
        self._last_error: str | None = None
        self._message = "已开始监视，等待空位"
        self._result: dict[str, Any] | None = None
        self._history: list[list[float]] = []      # [ts, players]
        self._drops = 0                            # 人数下降次数
        self.revision = 0                          # 供 /api/state 判断是否需要重新序列化

    # ------------------------------------------------------------ 生命周期

    def start(self) -> "QueueWatcher":
        with self._lock:
            if self._thread is None:
                self._thread = threading.Thread(target=self._loop, name=f"queue-{self.key}",
                                                daemon=True)
                self._thread.start()
        return self

    def stop(self, reason: str = "已取消排队", *, shutdown: bool = False) -> bool:
        with self._lock:
            if self._status not in ("watching", "verifying") and not (shutdown and self._status == "launching"):
                return False
            self._stop.set()
            self._status = "cancelled"
            self._message = reason
            self._finished_at = time.time()
            self.revision += 1
            return True

    @property
    def active(self) -> bool:
        with self._lock:
            return self._status in ("watching", "launching", "verifying")

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            now = self._finished_at if self._finished_at is not None else time.time()
            return {
                "active": self.active,
                "status": self._status,
                "address": self.address,
                "label": self.label,
                "started_at": self._started_at,
                "elapsed": round(now - self._started_at, 1),
                "interval": self.interval,
                "attempts": self._attempts,
                "handoffs": self._handoffs,
                "retry_reason": self._retry_reason,
                "players": self._players,
                "max_players": self._max_players,
                "has_slot": self._has_slot(),
                "reserved": self._reserved_hint(),
                "drops": self._drops,
                "last_probe_at": self._last_probe_at,
                "last_error": self._last_error,
                "message": self._message,
                "result": self._result,
                "history": list(self._history[-40:]),
                "dry_run": self.dry_run,
            }

    # ------------------------------------------------------------ 内部

    def _has_slot(self) -> bool:
        if self._last_error or self._players is None or not self._max_players:
            return False
        return 0 <= self._players < self._max_players

    def _reserved_hint(self) -> bool:
        return bool(self._max_players and self._max_players >= RESERVED_MAX
                    and self._players is not None and self._players >= RESERVED_NEAR)

    def _probe(self) -> dict | None:
        last: Exception | None = None
        for attempt in range(self.retries):
            if self._stop.is_set():
                return None
            timeout = self._fast_timeout if attempt == 0 and self.retries > 1 else self.timeout
            started = time.monotonic()
            try:
                if self._session is None:
                    self._session = a2s.Session(self._addr, timeout, retry_timeouts=False)
                else:
                    self._session.set_timeout(timeout)
                info = a2s.query_info(self._addr, samples=1, session=self._session)
                # 依据上次完整查询（含 challenge）的耗时快速识别丢包，重试仍使用配置的超时。
                self._fast_timeout = min(self.timeout, max(MIN_FAST_TIMEOUT, 3 * (time.monotonic() - started)))
                return info
            except (a2s.A2SError, OSError) as exc:
                last = exc
                # 超时后的迟到 UDP 响应不能用于下一次空位复核。
                self._close_session()
                if attempt + 1 < self.retries and self._stop.wait(0.15):
                    return None
        with self._lock:
            if not self._stop.is_set():
                self._last_full = 0.0
                self._last_error = str(last) if last else "无有效响应"
                self._attempts += 1
                self._last_probe_at = time.time()
                self._message = "探测失败，稍后重试"
                self.revision += 1
        return None

    def _close_session(self) -> None:
        if self._session is not None:
            self._session.close()
            self._session = None

    def _record(self, info: dict) -> bool:
        players = info.get("players")
        max_players = info.get("max_players")
        with self._lock:
            if self._stop.is_set():
                return False
            now = time.monotonic()
            # A fresh, same-capacity full -> available edge is already two samples.
            edge = (self._last_full > 0 and now - self._last_full <= 1.5
                    and self._max_players == max_players and self._players == max_players)
            self.revision += 1
            if (self._players is not None and isinstance(players, int)
                    and players < self._players):
                self._drops += 1
            self._players = players if isinstance(players, int) else None
            self._max_players = max_players if isinstance(max_players, int) else None
            self._attempts += 1
            self._last_probe_at = time.time()
            self._last_error = None
            self._history.append([round(self._last_probe_at, 1), self._players or 0])
            del self._history[:-60]
            self._last_full = now if self._max_players and self._players == self._max_players else 0.0
            if self._has_slot():
                self._message = f"检测到空位 {self._players}/{self._max_players}，正在确认"
            else:
                self._message = (f"服务器已满 {self._players}/{self._max_players}，继续等待"
                                 if self._max_players else "等待服务器数据")
                if self._reserved_hint():
                    self._message += "（该服有预留位，普通玩家可能挤不进）"

            return edge and self._has_slot()

    def _loop(self) -> None:
        failures = 0
        try:
            while not self._stop.is_set():
                started = time.monotonic()
                info = self._probe()
                if self._stop.is_set():
                    return
                if info is not None:
                    fresh_drop = self._record(info)
                    if self._has_slot() and not fresh_drop:
                        if self._stop.wait(CONFIRM_DELAY):
                            return
                        info = self._probe()
                        if info is not None:
                            self._record(info)
                    if info is not None and self._has_slot():
                        if not self._do_launch():
                            return
                        failures = 0
                        continue
                if info is None:
                    failures = min(failures + 1, 3)
                    delay = max(self.interval, min(12.0, self.interval * 2 ** failures))
                else:
                    failures = 0
                    delay = max(0.0, self.interval - (time.monotonic() - started))
                self._stop.wait(delay)
        except Exception as exc:
            self._finish("failed", f"排队中断：{exc}")
        finally:
            self._close_session()

    def _finish(self, status: str, message: str) -> None:
        with self._lock:
            if self._stop.is_set():
                return
            self._status = status
            self._message = message
            self._finished_at = time.time()
            self.revision += 1

    def _do_launch(self) -> bool:
        """Return True only when a confirmed, retryable rejection re-arms the queue."""
        if self._monitor is not None:
            # A user may have switched servers or connected during the cooldown.
            if (self._monitor.poll() or self._monitor.started or not launch.is_game_running()):
                self._finish("failed", "游戏连接状态已改变，已停止自动重试")
                return False
        monitor = self._monitor
        if monitor is None and not self.dry_run:
            monitor = ConnectionLog.capture(self.address, self.gmod_path)
        with self._lock:
            if self._status != "watching" or self._stop.is_set():
                return False
            self._status = "launching"
            self._message = "检测到空位，正在发起连接"
            self._handoffs += 1
            self.revision += 1
        try:
            result = launch.launch(self.address, self.gmod_path, dry_run=self.dry_run)
        except Exception as exc:
            result = {"ok": False, "error": f"启动失败：{exc}"}
        with self._lock:
            if self._stop.is_set():
                return False
            self._result = result
        if not result.get("ok"):
            self._finish("failed", result.get("error") or "启动失败")
            return False
        if monitor is None or result.get("action") != "rungame-uri" or self.dry_run:
            self._finish("launched", result.get("message") if self.dry_run else "已发送连接请求，未确认是否进服")
            return False
        with self._lock:
            if self._stop.is_set():
                return False
            self._status = "verifying"
            self._message = "已发送请求，等待游戏确认"
            self.revision += 1
        outcome = monitor.wait(self._stop)
        if outcome == "connected":
            self._finish("connected", "游戏已连接到目标服务器")
        elif outcome in ("full", "timeout"):
            reason = "空位已被占用" if outcome == "full" else "游戏连接超时"
            if self._handoffs >= MAX_HANDOFFS:
                self._finish("failed", f"{reason}，已尝试 {self._handoffs} 次，自动重试已停止")
                return False
            with self._lock:
                if self._stop.is_set():
                    return False
                self._status = "watching"
                self._retry_reason = reason
                self._message = reason + "，继续等位"
                self._result = None
                self._players = None
                self._last_full = 0.0
                self.revision += 1
            monitor.rearm()
            self._monitor = monitor
            self._close_session()
            return not self._stop.wait(RETRY_PAUSE * self._handoffs)
        elif outcome in ("reserved", "rejected", "other"):
            self._finish("failed", {
                "reserved": "服务器提示预留位限制，已停止重试",
                "rejected": "游戏断开了连接，请查看游戏提示",
                "other": "检测到其他服务器连接，已停止排队",
            }[outcome])
        else:
            self._finish("launched", "已发送连接请求，未收到可核实的游戏反馈")
        return False
