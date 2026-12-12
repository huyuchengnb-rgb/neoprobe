"""Connection feedback is local, scoped to one target and never assumed from Steam."""
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from neoprobe import connection, launch, queue

TARGET = "127.0.0.1:27015"
START = f"Connecting to {TARGET}...\r\n"
FULL = {"players": 70, "max_players": 70}
FREE = {"players": 69, "max_players": 70}
SENT = {"ok": True, "action": "rungame-uri"}


class QueueFeedbackTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.game = self.root / "gmod.exe"
        self.game.touch()
        self.log = self.root / "garrysmod" / "console.log"
        self.log.parent.mkdir()
        self.log.write_bytes(b"")
        self.w = queue.QueueWatcher(TARGET, gmod_path=str(self.game))

    def append(self, lines):
        with self.log.open("ab") as stream:
            stream.write(lines.encode())
        return SENT

    def test_old_records_partial_lines_chat_and_timeouts(self):
        self.append(START + "Disconnect: Server is full.\n")
        follow = connection.ConnectionLog(self.log, TARGET)
        self.append("Disconnected: Server is full.\n" + START + "Player: Server is full.\nDiscon")
        self.assertIsNone(follow.poll())
        self.append("nected: Connection failed after 6 retries.\n")
        self.assertEqual(follow.poll(), "timeout")

    def test_game_switch_and_restrictions(self):
        for log, status in [
            ("Connecting to 127.0.0.1:27017...\n", "other"),
            ("Disconnected: VIP reserved slot.\n", "reserved"),
            ("Disconnect: wrong password\n", "rejected"),
            ("Disconnected: 服务器已满。\n", "full"),
        ]:
            with self.subTest(status=status):
                follow = connection.ConnectionLog(self.log, TARGET)
                self.append(START + log)
                self.assertEqual(follow.poll(), status)

    def test_fast_edge_only_on_recent_same_capacity(self):
        self.assertFalse(self.w._record(FULL))
        self.assertTrue(self.w._record(FREE))
        self.assertFalse(self.w._record(FREE))
        self.w._record(FULL)
        self.assertFalse(self.w._record({"players": 69, "max_players": 71}))
        self.w._record(FULL)
        self.w._last_full -= 2
        self.assertFalse(self.w._record(FREE))

    def test_contested_slot_then_reconnect_without_extra_probe(self):
        responses = iter([START + "Disconnect: Server is full.\n", START + f"Connected to {TARGET}\n"])
        self.w.interval = 0.005
        with mock.patch.object(queue, "RETRY_PAUSE", 0), \
             mock.patch.object(queue, "CONFIRM_DELAY", 10), \
             mock.patch.object(connection, "SETTLE", 0), \
             mock.patch.object(self.w, "_probe", side_effect=[FULL, FREE, FULL, FREE]), \
             mock.patch.object(launch, "is_game_running", return_value=True), \
             mock.patch.object(launch, "launch", side_effect=lambda *_a, **_k: self.append(next(responses))) as send:
            self.w.start()
            self.w._thread.join(1)
            self.assertFalse(self.w.active)
            self.assertEqual(send.call_count, 2)
            self.assertEqual(self.w.snapshot()["status"], "connected")
            self.assertEqual(self.w.snapshot()["attempts"], 4)

    def test_no_feedback_never_retries(self):
        with mock.patch.object(connection, "START_TIMEOUT", 0), mock.patch.object(launch, "launch", return_value=SENT):
            self.assertFalse(self.w._do_launch())
            self.assertEqual(self.w.snapshot()["status"], "launched")

    def test_retry_cap_and_cooldown_game_switch(self):
        with mock.patch.object(queue, "RETRY_PAUSE", 0), \
             mock.patch.object(launch, "is_game_running", return_value=True), \
             mock.patch.object(launch, "launch", side_effect=lambda *_a, **_k: self.append(START + "Server is full.\n")) as send:
            for _ in range(queue.MAX_HANDOFFS - 1):
                self.assertTrue(self.w._do_launch())
            self.assertFalse(self.w._do_launch())
            self.assertEqual(self.w.snapshot()["status"], "failed")
            self.assertEqual(send.call_count, queue.MAX_HANDOFFS)
            self.w = queue.QueueWatcher(TARGET, gmod_path=str(self.game))
            self.assertTrue(self.w._do_launch())
            self.append("Connecting to 127.0.0.1:27019...\n")
            self.assertFalse(self.w._do_launch())
            self.assertEqual(self.w.snapshot()["handoffs"], 1)

    def test_stop_during_feedback(self):
        with mock.patch.object(launch, "launch", return_value=SENT):
            t = threading.Thread(target=self.w._do_launch)
            t.start()
            for _ in range(100):
                if self.w.snapshot()["status"] == "verifying":
                    break
                time.sleep(0.005)
            self.assertTrue(self.w.stop())
            t.join(1)
            self.assertFalse(t.is_alive())
            self.assertEqual(self.w.snapshot()["status"], "cancelled")

    def test_optional_game_log_does_not_change_default_launch(self):
        with mock.patch.object(launch, "_process_names", return_value={"steam.exe"}):
            regular = launch.launch(configured_gmod=str(self.game), dry_run=True)
            warm = launch.launch(configured_gmod=str(self.game), dry_run=True, prepare_queue=True)
            self.assertNotIn("-condebug", regular["argv"])
            self.assertIn("-condebug", warm["argv"])
            self.assertNotIn("+connect", warm["argv"])

    def test_official_launcher_only_opens_installed_copy_once(self):
        path = self.root / "Neomio" / "Neobreach.exe"
        with mock.patch.object(launch, "neobreach_path", return_value=path), \
             mock.patch.object(launch, "_process_names", side_effect=[set(), {"neobreach.exe"}]), \
             mock.patch.object(launch, "_spawn") as spawn:
            self.assertTrue(launch.open_neobreach()["ok"])
            self.assertTrue(launch.open_neobreach()["ok"])
            spawn.assert_called_once_with([str(path)], cwd=str(path.parent))
