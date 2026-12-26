"""服务器名称里嵌入的实时状态（n!n 服）：只读解析，不猜语义。

规则与网页端 docs/assets/round-name.js 保持一致（tests/test_round_name.cjs 钉同一组用例）。
"""

from __future__ import annotations

import json
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from neoprobe import rounds     # noqa: E402


class TestParseNameRounds(unittest.TestCase):
    def test_real_observed_name_formats(self):
        self.assertEqual(
            rounds.parse_name_rounds("[CN]Neo RXBreach n!n 正式服 #1|剩余04:28|回合2"),
            {"phase": "回合中", "remaining": 268, "round": 2})
        # 有的服在 | 前多一个空格
        self.assertEqual(
            rounds.parse_name_rounds("[CN]Neo RXBreach n!n 正式服 #2 |剩余00:00|回合10"),
            {"phase": "", "remaining": 0, "round": 10})

    def test_event_with_countdown_keeps_label(self):
        self.assertEqual(
            rounds.parse_name_rounds("[CN]Neo RXBreach n!n 正式服 #3|叙事打击 01:56|回合4"),
            {"phase": "叙事打击", "remaining": 116, "round": 4})

    def test_event_without_countdown_is_status_only(self):
        self.assertEqual(
            rounds.parse_name_rounds("[CN]Neo RXBreach n!n 正式服 #3|特殊事件进行中|回合4"),
            {"phase": "特殊事件进行中", "remaining": None, "round": 4})

    def test_round_number_alone(self):
        self.assertEqual(rounds.parse_name_rounds("x|回合7"),
                         {"phase": "", "remaining": None, "round": 7})

    def test_ordinary_names_yield_none(self):
        for name in ("[CN]Neo RXBreach mio服①服|Q群:491888598",
                     "[CN]Neo RXBreach 兑换服", "", None):
            self.assertIsNone(rounds.parse_name_rounds(name))

    def test_malformed_clock_is_dropped(self):
        self.assertEqual(rounds.parse_name_rounds("x|剩余12:99|回合1"),
                         {"phase": "", "remaining": None, "round": 1})
        self.assertIsNone(rounds.parse_name_rounds("x|剩余12:99"))
        self.assertEqual(rounds.parse_name_rounds("x|剩余99:59|回合999"),
                         {"phase": "回合中", "remaining": 5999, "round": 999})
        self.assertEqual(rounds.parse_name_rounds("x|剩余00:00"),
                         {"phase": "", "remaining": 0, "round": None})


class TestNameRoundDict(unittest.TestCase):
    def test_dict_shape_matches_status_payload(self):
        at = time.time() - 5
        d = rounds.name_round_dict(
            "43.249.195.159:30303",
            "[CN]Neo RXBreach n!n 正式服 #1|剩余04:28|回合2", at)
        self.assertEqual(d["source"], "name")
        self.assertEqual(d["phase"], "回合中")
        self.assertEqual(d["rounds_left"], 2)
        self.assertEqual(d["time_left"], 268)
        self.assertEqual(d["synced_at"], round(at, 2))
        self.assertFalse(d["stale"])
        self.assertEqual(d["timer"], "countdown")
        self.assertEqual(d["server_name"], "[CN]Neo RXBreach n!n 正式服 #1")
        self.assertIn("source", d)

    def test_status_only_has_no_countdown(self):
        d = rounds.name_round_dict("k", "x|特殊事件进行中|回合4", time.time())
        self.assertIsNone(d["time_left"])
        self.assertEqual(d["timer"], "none")
        self.assertEqual(d["rounds_left"], 4)

    def test_stale_when_sampled_long_ago(self):
        d = rounds.name_round_dict("k", "x|剩余01:00|回合2", time.time() - 600)
        self.assertTrue(d["stale"])

    def test_plain_name_returns_none(self):
        self.assertIsNone(rounds.name_round_dict("k", "[CN]Neo RXBreach mio服①服|Q群:491888598", time.time()))


class TestManagerFallback(unittest.TestCase):
    """status.php 没有这台服时，快照要自动退回名称解析。"""

    def test_snapshot_falls_back_to_name(self):
        import tempfile
        from neoprobe.manager import Entry, QueryManager

        with tempfile.TemporaryDirectory() as tmp:
            m = QueryManager(data_dir=Path(tmp), rounds_enabled=False)
            try:
                e = Entry("43.249.195.159:30303", "n!n 正式服 #1")
                e.state = "ok"
                e.info = {"name": "[CN]Neo RXBreach n!n 正式服 #1|剩余04:28|回合2",
                          "players": 10, "max_players": 70}
                e.checked_at = time.time() - 2
                e.rtt_ms = 30.0
                m._entries[e.key] = e            # noqa: SLF001
                snap = m.snapshot(history=False)
                srv = next(s for s in snap["servers"] if s["address"] == e.address)
                self.assertEqual(srv["rounds"]["source"], "name")
                self.assertEqual(srv["rounds"]["rounds_left"], 2)
                self.assertEqual(srv["rounds"]["time_left"], 268)
                self.assertEqual(srv["rounds"]["phase"], "回合中")
            finally:
                m.stop()

    def test_status_rounds_take_priority_over_name(self):
        import tempfile
        from neoprobe.manager import Entry, QueryManager

        with tempfile.TemporaryDirectory() as tmp:
            m = QueryManager(data_dir=Path(tmp), rounds_enabled=False)
            try:
                e = Entry("1.2.3.4:27015", "接口服")
                e.state = "ok"
                e.info = {"name": "x|剩余01:00|回合9", "players": 1, "max_players": 10}
                e.checked_at = time.time()
                m._entries[e.key] = e            # noqa: SLF001
                m._rounds[e.key] = rounds.RoundStatus(   # noqa: SLF001
                    key=e.key, phase="回合中", rounds_left=5, time_left=100,
                    synced_at=time.time(), updated_at=int(time.time()))
                srv = next(s for s in m.snapshot(history=False)["servers"]
                           if s["address"] == e.address)
                self.assertNotIn("source", srv["rounds"])
                self.assertEqual(srv["rounds"]["rounds_left"], 5)
            finally:
                m.stop()


class TestDirectOpener(unittest.TestCase):
    def test_community_requests_bypass_system_proxy(self):
        """Clash/VPN 的系统代理会把境内接口绕到境外，直连打开器必须不带任何代理。"""
        from unittest import mock
        captured = {}

        class FakeOpener:
            def open(self, req, timeout=None):
                captured["timeout"] = timeout
                return "resp"

        def fake_build(handler):
            captured["proxies"] = handler.proxies
            return FakeOpener()

        with mock.patch("urllib.request.build_opener", side_effect=fake_build):
            resp = rounds.open_direct("req", 4.0)
        self.assertEqual(resp, "resp")
        self.assertEqual(captured["proxies"], {})
        self.assertEqual(captured["timeout"], 4.0)

    def test_fetch_uses_direct_opener(self):
        from unittest import mock
        payload = json.dumps({"server_time": 1, "servers": []}).encode("utf-8")

        class FakeResp:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, n): return payload

        with mock.patch.object(rounds, "open_direct", return_value=FakeResp()) as direct:
            res = rounds.fetch("https://example.invalid/status.php", timeout=3.0)
        self.assertTrue(res.ok)
        direct.assert_called_once()


if __name__ == "__main__":
    unittest.main()
