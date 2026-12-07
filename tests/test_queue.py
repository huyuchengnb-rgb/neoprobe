"""自动挤服的行为测试：满员等待 → 空位 → 启动；以及取消、并发、直接进。"""

import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from mock_server import MockServer
from neoprobe import a2s, launch, queue
from neoprobe.manager import QueryManager

FAKE_LAUNCH = {"ok": True, "action": "spawn", "command": "gmod.exe -steam +connect 1.2.3.4:27015",
               "message": "已启动 Garry's Mod", "pid": 4242}


class QueueWatcherTests(unittest.TestCase):
    def _server(self, players: int, max_players: int = 32) -> MockServer:
        srv = MockServer(players=players, max_players=max_players)
        srv.start()
        return srv

    def _wait_for(self, predicate, seconds=3.0):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if predicate():
                return
            time.sleep(0.01)
        self.fail("Queue did not reach the expected state")

    def test_waits_while_full_then_launches(self):
        srv = self._server(players=32)
        try:
            with mock.patch.object(launch, "launch", return_value=dict(FAKE_LAUNCH)) as fake:
                w = queue.QueueWatcher(f"127.0.0.1:{srv.port}", interval=0.4,
                                       timeout=0.6, retries=1)
                w.start()
                self._wait_for(lambda: w.snapshot()["attempts"] >= 1)
                snap = w.snapshot()
                self.assertTrue(snap["active"])
                self.assertFalse(snap["has_slot"])
                self.assertEqual(snap["players"], 32)
                self.assertGreaterEqual(snap["attempts"], 1)

                srv.players = 31          # 有人掉线
                self._wait_for(lambda: not w.active)
                snap = w.snapshot()

            self.assertEqual(snap["status"], "launched")
            self.assertFalse(snap["active"])
            self.assertTrue(snap["has_slot"])
            self.assertIn("message", snap)
            fake.assert_called_once()
            self.assertEqual(fake.call_args[0][0], f"127.0.0.1:{srv.port}")
            self.assertEqual(srv.requests, snap["attempts"] + 1)
        finally:
            srv.stop()

    def test_stop_cancels(self):
        srv = self._server(players=32)
        try:
            w = queue.QueueWatcher(f"127.0.0.1:{srv.port}", interval=0.4, timeout=0.6)
            w.start()
            time.sleep(0.4)
            w.stop()
            snap = w.snapshot()
            self.assertEqual(snap["status"], "cancelled")
            self.assertFalse(snap["active"])
        finally:
            srv.stop()

    def test_reserved_slot_hint(self):
        # 70 人上限、人数到 62 以上（且已满）时给预留位提示，与原启动器一致
        srv = self._server(players=70, max_players=70)
        try:
            w = queue.QueueWatcher(f"127.0.0.1:{srv.port}", interval=0.4, timeout=0.6)
            w.start()
            time.sleep(0.5)
            snap = w.snapshot()
            self.assertTrue(snap["reserved"])
            self.assertIn("预留位", snap["message"])
        finally:
            w.stop()
            srv.stop()

    def test_probe_failure_does_not_launch(self):
        # 指向一个没有监听者的端口：应当只是记错误，绝不能误判成"有空位"
        with mock.patch.object(launch, "launch", return_value=dict(FAKE_LAUNCH)) as fake:
            w = queue.QueueWatcher("127.0.0.1:1", interval=0.3, timeout=0.3, retries=1)
            w.start()
            time.sleep(1.0)
            w.stop()
            snap = w.snapshot()
        self.assertEqual(snap["status"], "cancelled")
        self.assertFalse(snap["has_slot"])
        self.assertTrue(snap["last_error"])
        fake.assert_not_called()

    def test_confirmation_requires_a_fresh_response(self):
        w = queue.QueueWatcher("127.0.0.1:1", retries=1)
        with mock.patch.object(a2s, "query_info", side_effect=[
            {"players": 31, "max_players": 32}, a2s.A2STimeout("no confirmation"),
        ]), mock.patch.object(launch, "launch") as fake:
            w.start()
            try:
                self._wait_for(lambda: w.snapshot()["last_error"] is not None)
                self.assertTrue(w.active)
                self.assertFalse(w.snapshot()["has_slot"])
                fake.assert_not_called()
            finally:
                w.stop()
                w._thread.join(1.0)

    def test_fast_timeout_retries_with_full_timeout_on_a_new_socket(self):
        w = queue.QueueWatcher("127.0.0.1:1", timeout=1.5, retries=2)
        info = {"players": 32, "max_players": 32}
        first, retry = mock.Mock(), mock.Mock()
        with mock.patch.object(a2s, "Session", side_effect=[first, retry]) as sessions, \
                mock.patch.object(a2s, "query_info", side_effect=[info, a2s.A2STimeout("dropped"), info]):
            try:
                self.assertEqual(w._probe(), info)
                self.assertEqual(w._probe(), info)
                first.set_timeout.assert_called_once_with(queue.MIN_FAST_TIMEOUT)
                first.close.assert_called_once()
                self.assertEqual(sessions.call_args_list, [mock.call(w._addr, 1.5, retry_timeouts=False)] * 2)
            finally:
                w._close_session()

    def test_cancel_during_confirmation_prevents_handoff(self):
        w = queue.QueueWatcher("127.0.0.1:1")
        with mock.patch.object(queue, "CONFIRM_DELAY", 10.0), \
                mock.patch.object(a2s, "query_info", return_value={"players": 31, "max_players": 32}), \
                mock.patch.object(launch, "launch") as fake:
            w.start()
            self._wait_for(lambda: w.snapshot()["has_slot"])
            self.assertTrue(w.stop())
            w._thread.join(1.0)
            self.assertFalse(w._thread.is_alive())
            self.assertEqual(w.snapshot()["status"], "cancelled")
            fake.assert_not_called()

    def test_drops_counted(self):
        srv = self._server(players=32)
        try:
            with mock.patch.object(launch, "launch", return_value=dict(FAKE_LAUNCH)):
                w = queue.QueueWatcher(f"127.0.0.1:{srv.port}", interval=0.35, timeout=0.6)
                w.start()
                self._wait_for(lambda: w.snapshot()["attempts"] >= 1)
                srv.players = 28
                self._wait_for(lambda: not w.active)
                self.assertEqual(w.snapshot()["drops"], 1)
        finally:
            w.stop()
            srv.stop()


class ManagerQueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_full_server_enters_queue(self):
        srv = MockServer(players=32)
        srv.start()
        try:
            mgr = QueryManager(self.data_dir, timeout=0.6, samples=1)
            try:
                res = mgr.start_queue(f"127.0.0.1:{srv.port}", interval=0.4)
                self.assertTrue(res["ok"])
                self.assertFalse(res["launched"])
                self.assertEqual(res["queue"]["status"], "watching")
                self.assertTrue(mgr.snapshot()["queue"]["active"])
            finally:
                mgr.stop()
        finally:
            srv.stop()

    def test_available_slot_is_confirmed_before_handoff(self):
        srv = MockServer(players=3)
        srv.start()
        try:
            mgr = QueryManager(self.data_dir, timeout=0.6, samples=1)
            try:
                with mock.patch.object(launch, "launch", return_value=dict(FAKE_LAUNCH)) as fake:
                    res = mgr.start_queue(f"127.0.0.1:{srv.port}")
                    self.assertTrue(res["ok"])
                    self.assertFalse(res["launched"])
                    mgr._queue._thread.join(2.0)
                    self.assertEqual(mgr.queue_snapshot()["status"], "launched")
                    self.assertEqual(mgr.queue_snapshot()["attempts"], 2)
                    fake.assert_called_once()
            finally:
                mgr.stop()
        finally:
            srv.stop()

    def test_second_queue_rejected(self):
        srv = MockServer(players=32)
        srv.start()
        try:
            mgr = QueryManager(self.data_dir, timeout=0.6, samples=1)
            try:
                first = mgr.start_queue(f"127.0.0.1:{srv.port}", interval=0.5)
                self.assertTrue(first["ok"])
                second = mgr.start_queue("127.0.0.1:29999")
                self.assertFalse(second["ok"])
                self.assertIn("已有排队", second["error"])
                self.assertTrue(second["queue"]["active"])
            finally:
                mgr.stop()
        finally:
            srv.stop()

    def test_stop_queue(self):
        srv = MockServer(players=32)
        srv.start()
        try:
            mgr = QueryManager(self.data_dir, timeout=0.6, samples=1)
            try:
                mgr.start_queue(f"127.0.0.1:{srv.port}", interval=0.5)
                res = mgr.stop_queue()
                self.assertEqual(res["queue"]["status"], "cancelled")
                self.assertFalse(mgr.snapshot()["queue"]["active"])
            finally:
                mgr.stop()
        finally:
            srv.stop()

    def test_start_and_cancel_do_not_wait_for_first_probe(self):
        mgr = QueryManager(self.data_dir)
        probing = threading.Event()
        finish = threading.Event()

        def delayed_probe(*_args, **_kwargs):
            probing.set()
            finish.wait(2.0)
            return {"players": 31, "max_players": 32}

        with mock.patch.object(a2s, "query_info", side_effect=delayed_probe), \
                mock.patch.object(launch, "launch") as fake:
            try:
                res = mgr.start_queue("127.0.0.1:1")
                self.assertTrue(probing.wait(1.0))
                self.assertEqual(res["queue"]["attempts"], 0)
                self.assertEqual(mgr.stop_queue()["queue"]["status"], "cancelled")
                finish.set()
                mgr._queue._thread.join(1.0)
                fake.assert_not_called()
            finally:
                finish.set()
                mgr.stop()

    def test_handoff_keeps_queue_exclusive_until_launch_returns(self):
        mgr = QueryManager(self.data_dir)
        dispatching = threading.Event()
        finish = threading.Event()

        def delayed_launch(*_args, **_kwargs):
            dispatching.set()
            finish.wait(2.0)
            return dict(FAKE_LAUNCH)

        with mock.patch.object(a2s, "query_info", return_value={"players": 31, "max_players": 32}), \
                mock.patch.object(launch, "launch", side_effect=delayed_launch) as fake:
            try:
                mgr.start_queue("127.0.0.1:27015")
                self.assertTrue(dispatching.wait(1.0))
                self.assertEqual(mgr.queue_snapshot()["status"], "launching")
                self.assertFalse(mgr.start_queue("127.0.0.1:27016")["ok"])
                self.assertFalse(mgr.stop_queue()["ok"])
                finish.set()
                mgr._queue._thread.join(1.0)
                self.assertEqual(mgr.queue_snapshot()["status"], "launched")
                fake.assert_called_once()
            finally:
                finish.set()
                mgr.stop()


if __name__ == "__main__":
    unittest.main()
