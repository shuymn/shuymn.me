# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow==13.0.0"]
# ///
"""Downscale docs/design/avatar.png into the committed 112x112 public/avatar.png."""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SIZE = 112

with Image.open(ROOT / "docs" / "design" / "avatar.png") as source:
    image = source.convert("RGBA") if source.mode not in ("RGB", "RGBA") else source.copy()
    image.resize((SIZE, SIZE), Image.Resampling.LANCZOS).save(ROOT / "public" / "avatar.png", optimize=True)
