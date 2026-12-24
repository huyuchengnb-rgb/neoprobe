"""Tests for the GitHub Pages static site & snapshot builder."""

from __future__ import annotations

import http.client
import json
import tempfile
import threading
import time
import unittest
from html.parser import HTMLParser
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from neoprobe import a2s, manager, rounds, server
from tools import build_pages


class MergeServersTest(unittest.TestCase):
    def test_merges_public_catalog_and_skips_private(self):
        base = [{"address": "1.1.1.1:27015", "label": "Server A"}]
        cat = [
            {"address": "1.1.1.1:27015", "name": "Ignored Override", "visible_to": []},
            {"address": "2.2.2.2:27016", "name": "Server B", "visible_to": []},
            {"address": "3.3.3.3:27017", "name": "Private", "visible_to": ["76561198000000000"]},
            {"address": "1.2.3.4:abc", "name": "Bad", "visible_to": []},
        ]
        merged = build_pages.merge_servers(base, cat)
        self.assertEqual(
            merged,
            [
                {"address": "1.1.1.1:27015", "label": "Server A"},
                {"address": "2.2.2.2:27016", "label": "Server B"},
            ],
        )


class CollectSnapshotTest(unittest.TestCase):
    def test_uses_public_fallback_when_catalog_is_unavailable(self):
        snap = build_pages.collect_snapshot(
            rounds_url="https://example.invalid/status.php",
            query_fn=lambda _address: {"info": {}},
            rounds_fn=lambda _url: rounds.FetchResult(error="timeout"),
            catalog_fn=lambda _url: ([], "timeout"),
        )
        addresses = {row["address"] for row in snap["servers"]}
        self.assertTrue({"202.189.10.95:27045", "202.189.10.95:27265",
                         "202.189.10.95:27852"} <= addresses)
        self.assertNotIn("43.249.193.77:31585", addresses)

    def test_collects_online_offline_and_rounds(self):
        servers = [
            {"address": "1.1.1.1:27015", "label": "Alpha"},
            {"address": "2.2.2.2:27016", "label": "Beta"},
        ]

        def fake_query(addr: str) -> dict:
            if addr.startswith("2.2.2.2"):
                raise a2s.A2STimeout("timeout")
            return {
                "address": addr,
                "info": {"name": "Alpha Real", "map": "gm_test", "players": 42, "max_players": 70, "rtt_ms": 18.5},
                "players": [{"index": 0, "name": "Alice", "score": 3, "duration": 120.0}],
                "rules": {"br_time_round": "1080"},
            }

        def fake_rounds(_url: str) -> rounds.FetchResult:
            st = rounds.RoundStatus(
                key="1.1.1.1:27015",
                phase="回合中",
                rounds_left=5,
                time_left=300,
                synced_at=1000.0,
                updated_at=999,
            )
            return rounds.FetchResult(statuses={"1.1.1.1:27015": st}, ok=True, fetched_at=1000.0)

        snap = build_pages.collect_snapshot(
            servers=servers,
            rounds_url="https://example.invalid/status.php",
            query_fn=fake_query,
            rounds_fn=fake_rounds,
            catalog_fn=lambda _u: ([], None),
        )

        self.assertEqual(snap["count"], 2)
        self.assertEqual(snap["online"], 1)
        self.assertEqual(snap["total_players"], 42)
        self.assertTrue(snap["rounds_meta"]["ok"])

        a, b = snap["servers"]
        self.assertEqual(a["state"], "ok")
        self.assertEqual(a["rtt_ms"], 18.5)
        self.assertEqual(a["rounds"]["rounds_left"], 5)
        self.assertEqual(a["rounds"]["timer"], "countdown")
        self.assertEqual(b["state"], "error")
        self.assertIn("timeout", b["error"])
        self.assertIsNone(b["rounds"])

    def test_build_site_writes_bundle(self):
        snap = {"schema_version": 1, "count": 0, "online": 0, "total_players": 0, "servers": []}
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "_site"
            state_path = build_pages.build_site(out, snap)
            self.assertTrue((out / "index.html").is_file())
            self.assertTrue((out / ".nojekyll").is_file())
            self.assertTrue(state_path.is_file())
            loaded = json.loads(state_path.read_text("utf-8"))
            self.assertEqual(loaded["schema_version"], 1)

    def test_preview_escapes_server_text_and_keeps_details_separate(self):
        label = "</script><script>alert(1)</script>"
        snap = {"servers": [{"address": "192.0.2.5:27015", "label": label,
                             "players": [{"name": "do-not-embed"}], "rules": {"test": 1}}]}
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            path = build_pages.build_site(out, snap)
            html = (out / "index.html").read_text("utf-8")
            self.assertNotIn(label, html)
            self.assertNotIn("do-not-embed", html)
            preview = json.loads(html.split('id="server-preview">')[1].split("</script>")[0])
            self.assertEqual(preview["servers"][0]["label"], label)
            self.assertNotIn("rules", preview["servers"][0])
            self.assertEqual(json.loads(path.read_text("utf-8")), snap)


class LocalLatencyTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.m = manager.QueryManager(Path(folder.name), rounds_enabled=False)
        self.addCleanup(self.m.stop)
        self.m._game_cache = (time.time(), {})
        self.public = build_pages.PUBLIC_SERVERS[0]["address"]
        for address in [self.public, "127.0.0.1:27015"]:
            entry = manager.Entry(address, "private label")
            entry.rtt_ms = 23.4
            entry.checked_at = time.time()
            entry.state = "ok"
            entry.history.append([1, 20, 23.4])
            self.m._entries[entry.key] = entry

    def test_desktop_first_start_preserves_existing_lists(self):
        with tempfile.TemporaryDirectory() as folder:
            m = manager.QueryManager(Path(folder))
            try:
                m.seed_desktop()
                self.assertEqual(m.counts(), (0, len(build_pages.PUBLIC_SERVERS)))
                m.clear()
                m.seed_desktop()
                self.assertEqual(m.counts(), (0, 0))
            finally:
                m.stop()

    def test_only_fresh_public_samples(self):
        self.assertEqual(self.m.public_latency(), {
            "source": "neoprobe-a2s", "rtt": {self.public: 23.4}, "paused": False,
        })
        self.m._entries[self.public].checked_at -= 300
        self.assertEqual(self.m.public_latency()["rtt"], {})
        self.assertEqual(self.m.counts(), (2, 2))

    def test_public_catalog_does_not_publish_restricted_servers(self):
        private = "127.0.0.1:27015"
        public = "192.0.2.1:27015"
        catalog = [{"address": private, "visible_to": ["user"]}, {"address": public}]
        with patch.object(rounds, "fetch_catalog", return_value=(catalog, None)), \
                patch.object(self.m, "refresh") as refresh:
            self.m._sync_catalog()
            refresh.assert_called_once_with([public])
        self.assertIn(public, self.m._public_keys)
        self.assertNotIn(private, self.m._public_keys)

    def test_latency_service_is_read_only_and_origin_limited(self):
        httpd = server.create_latency_server(self.m, 0)
        self.addCleanup(httpd.server_close)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.shutdown)
        origin = "https://huyuchengnb-rgb.github.io"
        def request(method="GET", path="/api/latency", site=origin):
            conn = http.client.HTTPConnection("127.0.0.1", httpd.server_port, timeout=3)
            try:
                conn.request(method, path, headers={"Origin": site})
                resp = conn.getresponse()
                return resp.status, resp.headers, resp.read()
            finally:
                conn.close()
        with patch.object(self.m, "refresh") as refresh:
            code, headers, body = request()
            self.assertEqual(code, 200)
            self.assertEqual(headers["Access-Control-Allow-Origin"], origin)
            self.assertEqual(json.loads(body)["rtt"], {self.public: 23.4})
            self.assertNotIn(b"private", body)
            self.assertEqual(request("OPTIONS")[0], 204)
            self.assertEqual(request(path="/api/state")[0], 403)
            self.assertEqual(request(site="https://s0yor1n.cv")[0], 200)
            self.assertEqual(request(site="http://s0yor1n.cv")[0], 403)
            self.assertEqual(request(site="https://evil.example")[0], 403)
            self.assertEqual(request("POST", "/api/queue")[0], 501)
            refresh.assert_not_called()

    def test_panel_cache_retains_default_history_and_invalidates(self):
        api = server.Api(self.m)
        panel = json.loads(api.state_bytes(panel=True))
        self.assertNotIn("history", panel["servers"][0])
        self.assertIn("history", json.loads(api.state_bytes())["servers"][0])
        since = panel["revision"]
        self.assertTrue(json.loads(api.state_bytes(panel=True, since=since))["unchanged"])
        self.assertNotIn("unchanged", json.loads(server.Api(self.m).state_bytes(panel=True, since=since)))
        self.m.clear()
        self.assertEqual(json.loads(api.state_bytes(panel=True, since=since))["servers"], [])


class _DummyManager:
    def stamp(self):
        return (1, 0, (0, 0), 0)

    def snapshot(self):
        return {"servers": [], "rounds_meta": {}, "client_meta": {}, "game": {}, "queue": None, "vip": {}}


class ServerCorsTest(unittest.TestCase):
    def test_queue_preparation_is_local_ui_only(self):
        mgr = _DummyManager()
        from unittest.mock import Mock
        mgr.prepare_queue = Mock(return_value={"ok": True})
        api = server.Api(mgr)
        remote = "https://s0yor1n.cv"
        with ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(api, [remote])) as httpd:
            port = httpd.server_port
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            try:
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
                for origin, status in ((remote, 403), ("null", 403), (f"http://127.0.0.1:{port}", 200)):
                    conn.request("POST", "/api/queue/prepare", json.dumps({"action": "launcher"}),
                                 {"Content-Type": "application/json", "Origin": origin})
                    response = conn.getresponse()
                    response.read()
                    self.assertEqual(response.status, status)
                conn.close()
                mgr.prepare_queue.assert_called_once_with("launcher")
            finally:
                httpd.shutdown()

    def test_cors_allows_configured_origin_and_pna_only(self):
        api = server.Api(_DummyManager())
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(
            api, cors_origins=["https://huyuchengnb-rgb.github.io"],
        ))
        port = httpd.server_address[1]
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
            conn.request("OPTIONS", "/api/queue", headers={
                "Origin": "https://huyuchengnb-rgb.github.io",
                "Access-Control-Request-Private-Network": "true",
            })
            r1 = conn.getresponse()
            r1.read()
            self.assertEqual(r1.status, 204)
            self.assertEqual(r1.getheader("Access-Control-Allow-Origin"), "https://huyuchengnb-rgb.github.io")
            self.assertEqual(r1.getheader("Access-Control-Allow-Private-Network"), "true")

            conn.request("OPTIONS", "/api/queue", headers={"Origin": "https://evil.example"})
            r2 = conn.getresponse()
            r2.read()
            self.assertEqual(r2.status, 403)
            self.assertIsNone(r2.getheader("Access-Control-Allow-Origin"))
            conn.close()
        finally:
            httpd.shutdown()
            httpd.server_close()


class OnlineViewTest(unittest.TestCase):
    def test_rx_library_tabs_match_across_desktop_and_pages(self):
        for root in (server.WEB_DIR, build_pages.DOCS_DIR):
            with self.subTest(root=root):
                page = (root / "index.html").read_text("utf-8")
                self.assertIn('id="mods-personal" aria-pressed="true" aria-controls="mods-panel">本站资源</button>', page)
                self.assertIn('id="mods-original" aria-pressed="false" aria-controls="mods-directory">社区美化包目录</button>', page)
                self.assertIn('id="mods-directory" hidden', page)
                self.assertIn('id="mods-panel"', page)
                self.assertIn('id="mods-search"', page)
                self.assertIn('modsSwitch(true);', page)

    def test_mio_policy_and_document_links_match_across_panels(self):
        sections = []
        for root in (server.WEB_DIR, build_pages.DOCS_DIR):
            with self.subTest(root=root):
                page = (root / "index.html").read_text("utf-8")
                self.assertIn('href="#rules" id="tab-rules"', page)
                self.assertIn('id="rx-rules"', page)
                section = page.split('<section id="view-rules"', 1)[1].split("</section>", 1)[0]
                sections.append(section)
                for text in ('datetime="2027-01-01"', "瞄具美化包", "人事主管美化包", "脚步声美化包",
                             "视为作弊", "允许瞄具换色", "不得通过瞄具获得优势", "0.7.9.7"):
                    self.assertIn(text, section)
                self.assertIn('data-url="https://www.kdocs.cn/l/cgGHaGrTnZvj"', section)
                self.assertIn('data-url="https://www.kdocs.cn/l/cdFj0kIcjmUO"', section)
                self.assertIn('id="rules-frame"', section)
                self.assertNotIn('target="_blank"', section)
                self.assertNotIn(' src=', section)
                self.assertNotIn('allow-top-navigation', section)
                self.assertIn('rulesReader.setVisible(v === "rules")', page)
                self.assertIn('src="./assets/mio-reader.js', page)
        source = json.loads((build_pages.DOCS_DIR / "assets/mio-source.json").read_text("utf-8"))
        self.assertRegex(source["rules"], r"^[a-zA-Z0-9_-]{6,64}$")
        self.assertEqual((server.WEB_DIR / "assets/mio-reader.js").read_bytes(),
                         (build_pages.DOCS_DIR / "assets/mio-reader.js").read_bytes())
        self.assertEqual(sections[0], sections[1])

    def test_desktop_and_pages_load_online_tools_only_on_demand(self):
        class Elements(HTMLParser):
            def __init__(self):
                super().__init__()
                self.elements = {}

            def handle_starttag(self, tag, attrs):
                attributes = dict(attrs)
                if "id" in attributes:
                    self.elements[attributes["id"]] = attributes

        urls = {
            "wiki": "https://mio.jamvtblive.cn/",
            "o4": "https://bairen048-design.github.io/RXSEND/o4.html",
        }
        for root in (server.WEB_DIR, build_pages.DOCS_DIR):
            with self.subTest(root=root):
                page = Elements()
                page.feed((root / "index.html").read_text("utf-8"))
                self.assertEqual(page.elements["tab-wiki"]["href"], "#wiki")
                for key, url in urls.items():
                    self.assertEqual(page.elements[key + "-open"]["href"], url)
                    frame = page.elements[key + "-frame"]
                    self.assertNotIn("src", frame)
                    self.assertEqual(frame["referrerpolicy"], "no-referrer")
                    self.assertNotIn("allow-top-navigation", frame["sandbox"])
                goc = (root / "goc.html").read_text("utf-8")
                self.assertIn('href="./#o4"', goc)
                self.assertIn("neoprobe-open-o4", goc)


class LocalWebIntegrationTest(unittest.TestCase):
    def test_serves_index_goc_and_range_audio(self):
        api = server.Api(_DummyManager())
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(api))
        port = httpd.server_address[1]
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)

            conn.request("GET", "/")
            r_idx = conn.getresponse()
            idx_html = r_idx.read().decode("utf-8")
            self.assertEqual(r_idx.status, 200)
            self.assertIn('id="tab-goc"', idx_html)
            self.assertIn('id="tab-rx"', idx_html)
            self.assertIn('id="goc-frame"', idx_html)
            self.assertIn("https://rx.l1ght.xyz", idx_html)

            conn.request("GET", "/goc.html?embed=1")
            r_goc = conn.getresponse()
            goc_html = r_goc.read().decode("utf-8")
            self.assertEqual(r_goc.status, 200)
            self.assertIn("GOC 奇术终端", goc_html)
            self.assertIn("./assets/goc-yuai.mp3", goc_html)

            conn.request("GET", "/favicon.png")
            r_fav = conn.getresponse()
            fav_bytes = r_fav.read()
            self.assertEqual(r_fav.status, 200)
            self.assertEqual(r_fav.getheader("Content-Type"), "image/png")
            self.assertGreater(len(fav_bytes), 100)

            conn.request("GET", "/assets/round-events/class_d.png")
            icon = conn.getresponse()
            self.assertEqual(icon.status, 200)
            self.assertEqual(icon.getheader("Content-Type"), "image/png")
            self.assertIn("max-age=", icon.getheader("Cache-Control"))
            self.assertEqual(icon.read(), (build_pages.DOCS_DIR / "assets/round-events/class_d.png").read_bytes())

            conn.request("GET", "/assets/goc-yuai.mp3", headers={"Range": "bytes=0-15"})
            r_mp3 = conn.getresponse()
            chunk = r_mp3.read()
            self.assertEqual(r_mp3.status, 206)
            self.assertEqual(r_mp3.getheader("Content-Type"), "audio/mpeg")
            self.assertEqual(r_mp3.getheader("Accept-Ranges"), "bytes")
            self.assertTrue((r_mp3.getheader("Content-Range") or "").startswith("bytes 0-15/"))
            self.assertEqual(len(chunk), 16)

            conn.request("HEAD", "/assets/goc-yuai.mp3", headers={"Range": "bytes=-8"})
            r_head = conn.getresponse()
            self.assertEqual(r_head.status, 206)
            self.assertEqual(r_head.getheader("Content-Length"), "8")
            self.assertEqual(r_head.read(), b"")

            conn.request("GET", "/assets/goc-yuai.mp3", headers={"Range": "bytes=1-66536"})
            self.assertEqual(conn.getresponse().read(), (server.WEB_DIR / "assets/goc-yuai.mp3").read_bytes()[1:66537])

            conn.request("GET", "/assets/../server.py")
            r_bad = conn.getresponse()
            r_bad.read()
            self.assertEqual(r_bad.status, 403)
            conn.close()
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main()


class ModsProxyTest(unittest.TestCase):
    def test_proxy_target_accepts_only_public_mods_paths(self):
        self.assertEqual(
            server._mods_proxy_target("/mods-api/v1/public/mods", "q=a&page=1"),
            "https://mods-api.s0yor1n.cv/v1/public/mods?q=a&page=1",
        )
        self.assertTrue(server._mods_proxy_target("/mods-api/v1/public/mods/demo/cover", ""))
        for path in (
            "/mods-api/",
            "/mods-api/v2/private",
            "/mods-api/v1/public/mods/../admin",
            "/api/state",
            "/mods-api/v1/public/mods/..",
        ):
            self.assertIsNone(server._mods_proxy_target(path, ""))

    def test_local_proxy_relays_json_cover_and_download(self):
        from http.server import BaseHTTPRequestHandler
        payload = b"PK\x03\x04proxy-download"

        class Upstream(BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                pass

            def _send(self, status, body=b"", ctype="application/json", extra=()):
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                for key, value in extra:
                    self.send_header(key, value)
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(body)

            def do_HEAD(self):
                self.do_GET()

            def do_GET(self):
                path = self.path.split("?", 1)[0]
                if path == "/v1/public/mods":
                    self._send(200, b'{"items":[],"total":0}')
                elif path == "/v1/public/mods/demo/cover":
                    self._send(200, b"\xff\xd8\xffcover", "image/jpeg")
                elif path == "/v1/public/mods/demo/versions/v1/download":
                    self.send_response(302)
                    self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/asset/file.zip")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                elif path == "/asset/file.zip":
                    self._send(200, payload, "application/octet-stream",
                               [("Content-Disposition", "attachment; filename=file.zip")])
                else:
                    self._send(404, b'{"error":{"status":404,"message":"missing"}}')

        upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        threading.Thread(target=upstream.serve_forever, daemon=True).start()
        self.addCleanup(upstream.server_close)
        self.addCleanup(upstream.shutdown)
        api = server.Api(_DummyManager())
        with patch.object(server, "MODS_API_ORIGIN", f"http://127.0.0.1:{upstream.server_port}"):
            httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(api))
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            self.addCleanup(httpd.server_close)
            self.addCleanup(httpd.shutdown)
            port = httpd.server_port

            def request(method, path):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
                try:
                    conn.request(method, path)
                    resp = conn.getresponse()
                    return resp.status, resp.headers, resp.read()
                finally:
                    conn.close()

            status, headers, body = request("GET", "/mods-api/v1/public/mods?q=x")
            self.assertEqual((status, headers.get("Content-Type")), (200, "application/json"))
            self.assertEqual(json.loads(body), {"items": [], "total": 0})

            status, headers, body = request("GET", "/mods-api/v1/public/mods/demo/cover")
            self.assertEqual((status, headers.get("Content-Type")), (200, "image/jpeg"))
            self.assertEqual(body, b"\xff\xd8\xffcover")

            status, headers, body = request("HEAD", "/mods-api/v1/public/mods/demo/versions/v1/download")
            self.assertEqual(status, 200)
            self.assertEqual(headers.get("Content-Length"), str(len(payload)))
            self.assertEqual(body, b"")

            status, headers, body = request("GET", "/mods-api/v1/public/mods/demo/versions/v1/download")
            self.assertEqual(status, 200)
            self.assertEqual(headers.get("Content-Disposition"), "attachment; filename=file.zip")
            self.assertEqual(body, payload)

            self.assertEqual(request("GET", "/mods-api/v1/public/mods/demo")[0], 404)
            self.assertEqual(request("GET", "/mods-api/v1/private")[0], 404)
