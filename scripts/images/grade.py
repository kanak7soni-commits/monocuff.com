"""
The grade of the editorial stand-in photographs in public/images/editorial, which came with the
shop it was made from (Tenter): desaturate about 10%, lift blacks, soft highlight roll-off,
split-tone shadows toward that shop's dark green-black and highlights toward its warm white,
fine luminance grain. monocuff's own house grade (design/DESIGN.md §14: neutral white balance,
about 5% less saturation, no split tone) is for its own photographs, which replace these
(design/MONOCUFF.md §4.5); this script and manifest.json reproduce the stand-ins until then.

Usage:
  python3 scripts/images/grade.py               # download sources and grade into public/images
  python3 scripts/images/grade.py --local DIR [DIR ...]   # grade from downloaded <id>.jpg files

Writes public/images/<out> and records each photograph's size and credit in src/data/images.json
(dimensions for next/image), keeping the entries other scripts record there: the generated shirt
images and drawings (scripts/shirtgen/publish.mjs, credit "monocuff").
"""
import io
import json
import os
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageEnhance

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MANIFEST = os.path.join(ROOT, 'scripts', 'images', 'manifest.json')
PUBLIC = os.path.join(ROOT, 'public', 'images')
DIMENSIONS = os.path.join(ROOT, 'src', 'data', 'images.json')

SHADOW = np.array([0x1F, 0x23, 0x1C], dtype=np.float32) / 255.0  # the old shop's green-black
HIGHLIGHT = np.array([0xF4, 0xEF, 0xE6], dtype=np.float32) / 255.0  # the old shop's warm white


def grade(im: Image.Image, width: int, seed: int) -> Image.Image:
    im = im.convert('RGB')
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im = ImageEnhance.Color(im).enhance(0.90)
    a = np.asarray(im).astype(np.float32) / 255.0
    lum = (a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722)[..., None]
    a = 0.045 + a * 0.93
    a = a - 0.04 * (a - 0.5) * (1 - np.abs(2 * a - 1))
    shadow_w = np.clip(1 - lum * 2.2, 0, 1) * 0.10
    highlight_w = np.clip(lum * 1.6 - 0.75, 0, 1) * 0.10
    a = a * (1 - shadow_w - highlight_w) + SHADOW * shadow_w + HIGHLIGHT * highlight_w
    rng = np.random.default_rng(seed)
    a = np.clip(a + rng.normal(0, 0.010, a.shape[:2])[..., None], 0, 1)
    return Image.fromarray((a * 255 + 0.5).astype(np.uint8))


def source(photo_id: int, width: int, local_dirs: list[str]) -> Image.Image:
    for d in local_dirs:
        path = os.path.join(d, f'{photo_id}.jpg')
        if os.path.exists(path):
            return Image.open(path)
    if local_dirs:
        raise FileNotFoundError(f'{photo_id}.jpg not found in {local_dirs}')
    url = f'https://images.pexels.com/photos/{photo_id}/pexels-photo-{photo_id}.jpeg?auto=compress&cs=tinysrgb&w={width}'
    with urllib.request.urlopen(url, timeout=60) as r:
        return Image.open(io.BytesIO(r.read()))


def main() -> None:
    local_dirs = sys.argv[2:] if len(sys.argv) > 2 and sys.argv[1] == '--local' else []
    manifest = json.load(open(MANIFEST))
    dims = json.load(open(DIMENSIONS)) if os.path.exists(DIMENSIONS) else {}
    for item in manifest['images']:
        width = item.get('width', 2880 if item.get('landscape') else 2000)
        out_path = os.path.join(PUBLIC, item['out'])
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        im = grade(source(item['id'], width, local_dirs), width, seed=item['id'] % 9973)
        im.save(out_path, quality=86, optimize=True, progressive=True)
        dims['/images/' + item['out']] = {'width': im.width, 'height': im.height, 'credit': item['credit'], 'pexelsId': item['id']}
        print(item['out'], im.size, os.path.getsize(out_path) // 1024, 'KB')
    with open(DIMENSIONS, 'w') as f:
        json.dump(dims, f, indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
