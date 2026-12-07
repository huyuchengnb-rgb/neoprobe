"""用单个 UDP 会话等待服务器空位，确认后向 Steam 发出连接请求。"""

from __future__ import annotations

import math
import threading
import time
from typing import Any

from . import a2s, launch

# 原启动器的预留位提示：70 人上限、人数到 62 时会提醒普通用户可能挤不进去
RESERVED_MAX = 70
RESERVED_NEAR = 62
DEFAULT_INTERVAL = 1.0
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
        self.interval = max(1.0, interval)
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

    def stop(self, reason: str = "已取消排队") -> bool:
        with self._lock:
            if self._status != "watching":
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
            return self._status in ("watching", "launching")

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

    def _record(self, info: dict) -> None:
        players = info.get("players")
        max_players = info.get("max_players")
        with self._lock:
            if self._stop.is_set():
                return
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
            if self._has_slot():
                self._message = f"检测到空位 {self._players}/{self._max_players}，正在确认"
            else:
                self._message = (f"服务器已满 {self._players}/{self._max_players}，继续等待"
                                 if self._max_players else "等待服务器数据")
                if self._reserved_hint():
                    self._message += "（该服有预留位，普通玩家可能挤不进）"

    def _loop(self) -> None:
        failures = 0
        try:
            while not self._stop.is_set():
                started = time.monotonic()
                info = self._probe()
                if self._stop.is_set():
                    return
                if info is not None:
                    self._record(info)
                    if self._has_slot():
                        if self._stop.wait(CONFIRM_DELAY):
                            return
                        info = self._probe()
                        if info is not None:
                            self._record(info)
                            if self._has_slot():
                                self._do_launch()
                                return
                if info is None:
                    failures = min(failures + 1, 3)
                    delay = max(self.interval, min(12.0, self.interval * 2 ** failures))
                else:
                    failures = 0
                    delay = max(0.0, self.interval - (time.monotonic() - started))
                self._stop.wait(delay)
        finally:
            self._close_session()

    def _do_launch(self) -> None:
        with self._lock:
            if self._status != "watching":
                return
            self._status = "launching"
            self._message = "已确认空位，正在发起连接"
            self.revision += 1
        try:
            result = launch.launch(self.address, self.gmod_path, dry_run=self.dry_run)
        except Exception as exc:
            result = {"ok": False, "error": f"启动失败：{exc}"}
        with self._lock:
            self.revision += 1
            self._finished_at = time.time()
            self._result = result
            if result.get("ok"):
                self._status = "launched"
                self._message = result.get("message") or "已启动"
            else:
                self._status = "failed"
                self._message = result.get("error") or "启动失败"
