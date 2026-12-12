"""Compile assets/rxsend.svg into Windows and web icons.

    python -m pip install resvg-py==0.5.0
    python tools/make_icon.py

Release builds use the checked-in files and do not require resvg.
"""
from pathlib import Path
from struct import pack

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
SIZES = (16, 20, 24, 32, 40, 48, 64, 96, 128, 256)


def main() -> None:
    from resvg_py import svg_to_bytes

    svg = (ASSETS / "rxsend.svg").read_text(encoding="utf-8")
    frames = {n: svg_to_bytes(svg_string=svg, width=n, height=n) for n in SIZES}
    # Vista and later support PNG frames directly in an ICO directory.
    directory = bytearray(pack("<HHH", 0, 1, len(frames)))
    offset = 6 + 16 * len(frames)
    for n, png in frames.items():
        edge = n if n < 256 else 0
        directory += pack("<BBBBHHII", edge, edge, 0, 0, 1, 32, len(png), offset)
        offset += len(png)
    (ASSETS / "rxsend.ico").write_bytes(directory + b"".join(frames.values()))
    (ASSETS / "rxsend.png").write_bytes(frames[256])
    for base in (ROOT / "docs", ROOT / "neoprobe" / "web"):
        (base / "favicon.png").write_bytes(frames[64])


if __name__ == "__main__":
    main()
