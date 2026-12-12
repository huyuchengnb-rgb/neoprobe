"""Read only new Source connection messages for the current queue attempt."""

from __future__ import annotations

from pathlib import Path
import re
import time

from . import launch

START_TIMEOUT = 10.0
RESULT_TIMEOUT = 45.0
SETTLE = 3.0
# Match engine lines, never search chat messages for a substring.
_TARGET = re.compile(r"^(Connecting to|Connected to|Retrying) (\S+?)(?:\.{3})?$", re.I)
_FULL = re.compile(r"(?:server is full|server full|服务器已满(?:员)?|服务器人数已满|服务器已爆满)[.!。！]*", re.I)
_TIMEOUT = re.compile(r"(?:connection failed after \d+ retries|connection to server timed out|connection timed out|连接超时)[.!。！]*", re.I)


class ConnectionLog:
    """One local file cursor. Never send log text to the UI or a remote host."""

    @classmethod
    def capture(cls, address: str, configured: str):
        exe = launch.resolve_gmod(configured) or launch.find_gmod()
        if not exe:
            return None
        root = Path(exe).parent
        if root.name.lower() == "win64" and root.parent.name.lower() == "bin":
            root = root.parent
        if root.name.lower() == "bin":
            root = root.parent
        try:
            return cls(root / "garrysmod" / "console.log", address)
        except OSError:
            return None

    def __init__(self, path: Path, address: str):
        self.path = path
        self.address = address.casefold()
        stat = path.stat()
        self.offset = stat.st_size
        self.inode = stat.st_ino
        self.partial = b""
        self.rearm()

    def rearm(self) -> None:
        # Keep the same cursor to notice a manual connection between attempts.
        self.started = False
        self.connected_at = None

    def poll(self) -> str | None:
        try:
            stat = self.path.stat()
            if stat.st_ino != self.inode or not 0 <= stat.st_size - self.offset <= 262144:
                return "unknown"
            if stat.st_size == self.offset:
                return None
            with self.path.open("rb") as stream:
                stream.seek(self.offset)
                buf = stream.read(stat.st_size - self.offset)
                self.offset += len(buf)
        except OSError:
            return "unknown"

        lines = (self.partial + buf).split(b"\n")
        self.partial = lines.pop()
        if len(self.partial) > 8192:
            return "unknown"
        outcome = None
        for raw in lines:
            line = raw.decode("utf-8", "replace").strip()
            target = _TARGET.fullmatch(line)
            if target:
                if target[2].casefold() != self.address:
                    return "other"
                if target[1].lower() == "connected to":
                    self.connected_at = time.monotonic()
                    self.started = True
                    outcome = None
                elif target[1].lower() == "connecting to":
                    self.started = True
                    self.connected_at = None
                    outcome = None
                continue
            if not self.started:
                continue
            reason = re.sub(r"^(?:Disconnected|Disconnect|已断开连接)[:：]\s*", "", line, flags=re.I)
            if re.search(r"reserved slot|预留位|保留位|vip", reason, re.I) and reason != line:
                return "reserved"
            if _FULL.fullmatch(reason):
                outcome = "full"
            elif _TIMEOUT.fullmatch(reason) and self.connected_at is None:
                outcome = "timeout"
            elif reason != line:
                return "rejected"
        return outcome

    def wait(self, stop) -> str:
        start = time.monotonic()
        while not stop.is_set():
            outcome = self.poll()
            if outcome:
                return outcome
            now = time.monotonic()
            if self.connected_at is not None and now - self.connected_at >= SETTLE:
                return "connected"
            if now - start > (RESULT_TIMEOUT if self.started else START_TIMEOUT):
                return "unknown"
            stop.wait(0.2)
        return "cancelled"
