"""Draws icon.png. Run once: python make_icon.py"""
from PIL import Image, ImageDraw
S = 512
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([16, 16, S - 16, S - 16], radius=96, fill=(35, 64, 199))
d.rounded_rectangle([110, 90, 402, 422], radius=22, fill=(255, 255, 255))
d.rectangle([150, 142, 300, 164], fill=(35, 64, 199))
d.rectangle([140, 212, 372, 262], fill=(255, 211, 60))
for y, w in ((226, 340), (302, 362), (350, 290)):
    d.rectangle([150, y, w, y + 20], fill=(60, 66, 84))
img.resize((256, 256), Image.LANCZOS).save("icon.png")
