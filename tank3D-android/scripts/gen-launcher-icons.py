# -*- coding: utf-8 -*-
"""从 scripts/icon-source.png 生成各密度启动图标。"""
from PIL import Image, ImageDraw
from pathlib import Path

SIZES = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}
ROOT = Path(__file__).resolve().parents[1] / "android" / "app" / "src" / "main" / "res"
SRC = Path(__file__).resolve().parent / "icon-source.png"
BG = (10, 12, 16, 255)


def extract_circle(src: Image.Image) -> Image.Image:
    """抠出圆形主体，白底变透明。"""
    im = src.convert("RGBA")
    w, h = im.size
    px = im.load()
    cx, cy = w / 2, h / 2
    # 估计圆半径：从边缘向内找非白像素
    r = min(w, h) / 2 - 2
    for y in range(h):
        for x in range(w):
            dx, dy = x - cx + 0.5, y - cy + 0.5
            if dx * dx + dy * dy > r * r:
                px[x, y] = (0, 0, 0, 0)
                continue
            r0, g0, b0, a0 = px[x, y]
            # 接近白底 → 透明
            if r0 > 245 and g0 > 245 and b0 > 245:
                px[x, y] = (0, 0, 0, 0)
    return im


def fit(im: Image.Image, size: int, pad_ratio: float, with_bg: bool) -> Image.Image:
    pad = int(size * pad_ratio)
    inner = max(1, size - 2 * pad)
    tank = im.resize((inner, inner), Image.Resampling.LANCZOS)
    if with_bg:
        out = Image.new("RGBA", (size, size), BG)
    else:
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(tank, (pad, pad), tank)
    return out


def round_mask(im: Image.Image) -> Image.Image:
    size = im.size[0]
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    out = im.copy()
    out.putalpha(mask)
    return out


def main():
    if not SRC.exists():
        raise SystemExit(f"missing source: {SRC}")
    circle = extract_circle(Image.open(SRC))

    preview = Path(__file__).resolve().parent / "launcher-preview.png"
    fit(circle, 512, 0.02, True).save(preview)
    print("preview", preview)

    # 网页 favicon
    www = Path(__file__).resolve().parents[1] / "www" / "favicon.png"
    fit(circle, 64, 0.02, True).save(www)
    print("favicon", www)

    for dens, (full, fg) in SIZES.items():
        d = ROOT / f"mipmap-{dens}"
        d.mkdir(parents=True, exist_ok=True)
        icon = fit(circle, full, 0.0, True)
        icon.save(d / "ic_launcher.png")
        round_mask(icon).save(d / "ic_launcher_round.png")
        # 自适应前景：留安全边，避免被系统裁切
        fit(circle, fg, 0.12, False).save(d / "ic_launcher_foreground.png")
        print(dens, full, fg, "ok")
    print("done")


if __name__ == "__main__":
    main()
