"""Cut a tall screenshot into viewable tiles: python3 scripts/dev/tile.py <png> [tile_height]"""
import sys
from PIL import Image

png = sys.argv[1]
step = int(sys.argv[2]) if len(sys.argv) > 2 else 1100
im = Image.open(png).convert('RGB')
n = 0
for y in range(0, im.height, step):
    n += 1
    im.crop((0, y, im.width, min(im.height, y + step))).save(png.replace('.png', f'_{n:02d}.jpg'), quality=82)
print(f'{n} tiles from {png} ({im.width}x{im.height})')
