# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow==13.0.0"]
# ///
"""Derive the committed avatar images and site icons from docs/design/avatar.png.

- assets/avatar.png: 112x112 PNG, the OGP card input.
- assets/avatar.webp: 112x112 lossy WebP, the page avatar (largest display is 56 CSS px at 2x).
- public/favicon.ico (16/32/48), public/apple-touch-icon.png (180), public/icon-192.png (192).
  The two PNG icons use a 256-color palette, about a quarter of the truecolor size.
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
AVATAR_SIZE = 112
FAVICON_SIZES = (16, 32, 48)


def resized(image: Image.Image, size: int) -> Image.Image:
    return image.resize((size, size), Image.Resampling.LANCZOS)


with Image.open(ROOT / "docs" / "design" / "avatar.png") as source:
    image = source.convert("RGBA") if source.mode not in ("RGB", "RGBA") else source.copy()

avatar = resized(image, AVATAR_SIZE)
avatar.save(ROOT / "assets" / "avatar.png", optimize=True)
avatar.save(ROOT / "assets" / "avatar.webp", quality=85, method=6)

icons = [resized(image, size) for size in FAVICON_SIZES]
icons[-1].save(
    ROOT / "public" / "favicon.ico",
    sizes=[(size, size) for size in FAVICON_SIZES],
    append_images=icons[:-1],
)
for name, size in (("apple-touch-icon.png", 180), ("icon-192.png", 192)):
    resized(image, size).quantize(256, Image.Quantize.FASTOCTREE).save(ROOT / "public" / name, optimize=True)
