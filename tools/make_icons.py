# 產生 PWA 圖示：深藍底＋兩張疊放的米白名片＋黃銅索引籤＋「片」字（程式自繪）
import os
from PIL import Image, ImageDraw, ImageFont

MAIN, PAPER, INK, GLYPH, BRASS = '#1F2C3F', '#FBF8F1', '#1F2C3F', '片', '#C9953F'
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'icons')
os.makedirs(out, exist_ok=True)
FONT = None
for f in (r'C:\Windows\Fonts\msjhbd.ttc', r'C:\Windows\Fonts\msjh.ttc'):
    if os.path.exists(f):
        FONT = f
        break


def draw(size, pad):
    s = 4 * size
    im = Image.new('RGB', (s, s), MAIN)
    d = ImageDraw.Draw(im)
    x0, x1 = pad * s, (1 - pad) * s
    w = x1 - x0
    ch = w * .58
    y0 = s / 2 - ch / 2 + w * .06
    d.rounded_rectangle([x0 + w * .05, y0 - w * .1, x1 - w * .02, y0 - w * .1 + ch], radius=w * .05, fill='#D9CFB8')  # 後面那張
    d.rounded_rectangle([x1 - w * .36, y0 - w * .14, x1 - w * .08, y0 + w * .06], radius=w * .03, fill=BRASS)  # 索引籤
    d.rounded_rectangle([x0, y0, x1, y0 + ch], radius=w * .05, fill=PAPER)
    font = ImageFont.truetype(FONT, int(ch * .62)) if FONT else ImageFont.load_default()
    d.text((x0 + w * .27, y0 + ch / 2), GLYPH, fill=INK, font=font, anchor='mm')
    for i, k in enumerate((.62, .45, .45)):
        yy = y0 + ch * (.3 + i * .2)
        d.rounded_rectangle([x0 + w * .52, yy, x0 + w * (.52 + k * .7), yy + ch * .075], radius=ch * .03, fill=BRASS if i == 0 else '#9AA3B2')
    return im.resize((size, size), Image.LANCZOS)


draw(192, .1).save(os.path.join(out, 'icon-192.png'))
draw(512, .1).save(os.path.join(out, 'icon-512.png'))
draw(512, .2).save(os.path.join(out, 'icon-maskable-512.png'))
print('ok')
