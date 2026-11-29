# 產生測試／示範用的虛構名片圖（人名、公司、電話、Email 全部虛構，程式自繪）
import os
from PIL import Image, ImageDraw, ImageFont
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'samples')
os.makedirs(OUT, exist_ok=True)
F = r'C:\Windows\Fonts\msjh.ttc'
FB = r'C:\Windows\Fonts\msjhbd.ttc'
def font(sz, b=False): return ImageFont.truetype(FB if b else F, sz)
CARDS = [
    ('sample1.png', '#FFFFFF', [((60, 50), '晨光數位科技股份有限公司', 40, True), ((60, 160), '王小明', 64, True), ((320, 178), '總經理', 40, False),
     ((60, 300), 'Tel: 02-2711-1234 #305', 34, False), ((60, 350), 'Mobile: 0912-345-678', 34, False), ((60, 400), 'E-mail: ming.wang@chenguang-demo.com.tw', 34, False),
     ((60, 450), '台北市大安區復興南路一段100號8樓', 34, False)]),
    ('sample2.png', '#FFF8EC', [((60, 50), '好味道餐飲有限公司', 42, True), ((60, 150), '行銷企劃部 經理', 36, False), ((60, 210), '林美華', 64, True),
     ((60, 330), '手機 0933-222-111', 34, False), ((60, 380), 'meihua@goodtaste-demo.tw', 34, False), ((60, 430), '台中市西區公益路二段50號', 34, False)]),
    ('sample3.png', '#F2F5FA', [((60, 50), '大川精密機械有限公司', 42, True), ((60, 150), '張家豪', 64, True), ((300, 168), '業務代表', 40, False),
     ((60, 300), '電話 04-2345-6789', 34, False), ((60, 350), '手機 0911-000-111', 34, False), ((60, 400), 'jh.chang@dachuan-demo.com.tw', 34, False)]),
]
for name, bg, items in CARDS:
    im = Image.new('RGB', (1050, 600), bg); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 18, 600], fill='#1F2C3F')
    for (x, y), t, sz, b in items: d.text((x, y), t, fill='#1E2430', font=font(sz, b))
    im.save(os.path.join(OUT, name))
print('ok')
