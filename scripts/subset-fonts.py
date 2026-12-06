# /// script
# requires-python = ">=3.12"
# dependencies = ["fonttools==4.69.1"]
# ///
"""Rebuild the committed OGP font subsets in assets/fonts/ from pinned upstream sources.

Run with `uv run scripts/subset-fonts.py`. The build itself never downloads fonts.
"""

import hashlib
import io
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "fonts"

NOTO_COMMIT = "66a36c8c94b1a5d992ee4e7f392fccfe4945767c"
NOTO_BASE = f"https://raw.githubusercontent.com/google/fonts/{NOTO_COMMIT}/ofl/notosansjp"
NOTO_TTF = (f"{NOTO_BASE}/NotoSansJP%5Bwght%5D.ttf", "c2f3b4d463500a2ddcd3849cded1fceeb9fd6d1c32e6cbecd568453ba50fc68f")
NOTO_OFL = (f"{NOTO_BASE}/OFL.txt", "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9")
JBM_ZIP = (
    "https://github.com/JetBrains/JetBrainsMono/releases/download/v2.304/JetBrainsMono-2.304.zip",
    "6f6376c6ed2960ea8a963cd7387ec9d76e3f629125bc33d1fdcd7eb7012f7bbf",
)

BASIC_LATIN = range(0x20, 0x7F)
LATIN_1_SUPPLEMENT = range(0xA0, 0x100)
JAPANESE_PUNCTUATION = [
    *range(0x3000, 0x3040),
    *range(0xFF01, 0xFF61),
    *range(0xFF61, 0xFFA0),
    *range(0x2010, 0x2028),
    0x2030,
    0x203B,
]


def fetch(url: str, sha256: str) -> bytes:
    with urllib.request.urlopen(url, timeout=120) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != sha256:
        raise SystemExit(f"checksum mismatch for {url}: {digest}")
    return data


def jis_x_0208() -> set[int]:
    code_points: set[int] = set()
    for row in range(0x21, 0x75):
        for cell in range(0x21, 0x7F):
            try:
                char = bytes([row | 0x80, cell | 0x80]).decode("euc_jp")
            except UnicodeDecodeError:
                continue
            code_points.update(ord(c) for c in char)
    return code_points


def write_subset(font: TTFont, unicodes: set[int], name: str) -> None:
    options = subset.Options()
    options.layout_features = []
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.recalc_timestamp = False
    options.hinting = False
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=sorted(unicodes))
    subsetter.subset(font)
    font.recalcTimestamp = False
    font["head"].created = font["head"].modified = 0
    out = io.BytesIO()
    font.save(out, reorderTables=True)
    (OUT / name).write_bytes(out.getvalue())
    print(f"{name}: {len(unicodes)} requested code points, {len(out.getvalue())} bytes")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    latin = set(BASIC_LATIN) | set(LATIN_1_SUPPLEMENT)

    with tempfile.TemporaryDirectory() as tmp:
        noto_path = Path(tmp) / "NotoSansJP.ttf"
        noto_path.write_bytes(fetch(*NOTO_TTF))
        noto = instancer.instantiateVariableFont(TTFont(noto_path), {"wght": 700}, updateFontNames=False)
        write_subset(noto, latin | set(JAPANESE_PUNCTUATION) | jis_x_0208(), "NotoSansJP-Bold.subset.ttf")

    archive = zipfile.ZipFile(io.BytesIO(fetch(*JBM_ZIP)))
    for weight in ("Bold", "Regular"):
        font = TTFont(io.BytesIO(archive.read(f"fonts/ttf/JetBrainsMono-{weight}.ttf")))
        write_subset(font, latin, f"JetBrainsMono-{weight}.subset.ttf")

    noto_ofl = fetch(*NOTO_OFL).decode("utf-8").strip()
    jbm_ofl = archive.read("OFL.txt").decode("utf-8").strip()
    (OUT / "OFL.txt").write_text(
        "Noto Sans JP (NotoSansJP-Bold.subset.ttf)\n\n"
        + noto_ofl
        + "\n\n----------------------------------------------------------------------\n\n"
        + "JetBrains Mono (JetBrainsMono-Bold.subset.ttf, JetBrainsMono-Regular.subset.ttf)\n\n"
        + jbm_ofl
        + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
