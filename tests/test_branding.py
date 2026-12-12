"""Guard the public name and icon when rebuilding the desktop and Pages assets."""

import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from neoprobe import APP_TITLE, __version__, desktop
from tools import build_pages, make_icon, pack, release


class BrandingTest(unittest.TestCase):
    def test_windows_icons_and_pages_share_artwork(self):
        ico = release.ICON.read_bytes()
        self.assertEqual(struct.unpack_from("<HHH", ico), (0, 1, len(make_icon.SIZES)))
        frames = {}
        for i, size in enumerate(make_icon.SIZES):
            w, h, _, _, _, _, length, start = struct.unpack_from("<BBBBHHII", ico, 6 + 16 * i)
            self.assertEqual((w or 256, h or 256), (size, size))
            png = ico[start:start + length]
            self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack_from(">II", png, 16), (size, size))
            frames[size] = png
        self.assertEqual(release.ICON.with_suffix(".png").read_bytes(), frames[256])
        with tempfile.TemporaryDirectory() as folder:
            build_pages.build_site(Path(folder), {"servers": []})
            for root in (Path(folder), pack.PKG / "web"):
                self.assertEqual((root / "favicon.png").read_bytes(), frames[64])
                for name in ("index.html", "goc.html"):
                    html = (root / name).read_text("utf-8")
                    self.assertIn(APP_TITLE, html.split("<title>")[1].split("</title>")[0])
                    self.assertIn('href="./favicon.png', html)

    def test_window_and_release_names(self):
        manager = Mock()
        manager.counts.return_value = (2, 4)
        with tempfile.TemporaryDirectory() as folder:
            app = desktop.DesktopApp(manager, Path(folder))
            window = Mock()
            app._title_stop = Mock()
            app._title_stop.is_set.side_effect = [False, True]
            app._watch_title(window)
            window.set_title.assert_called_once_with(f"{APP_TITLE} · 在线 2/4")
        self.assertEqual(pack.OUT.stem, APP_TITLE)
        metadata = (release.ROOT / "tools/version_info.txt").read_text("utf-8")
        self.assertIn(f"u'OriginalFilename', u'{APP_TITLE}.exe'", metadata)
        self.assertIn(f"u'ProductName', u'{APP_TITLE}'", metadata)
        self.assertIn(f"u'ProductVersion', u'{__version__}.0'", metadata)
