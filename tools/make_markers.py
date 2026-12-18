"""Makes the printable markers for Predator Scope (portals A-D, co-op anchor, PvP badges P1-P3).

Each marker = a QR code (read by the web camera) with a full quiet zone, inside a neon frame with a unique pattern
(gives ARCore enough detail to track the printed image). Outputs:
  www/markers/<name>.png        1024 px markers used by the app and by sheets.html
  print/*.pdf                   ready-to-print A4 sheets (print at 100% / actual size)
Run: python3 tools/make_markers.py
"""
import random
from pathlib import Path
import qrcode
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'www' / 'markers'
PRINT = ROOT / 'print'
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
BG, NEON, NEON2 = (10, 8, 18), (255, 106, 26), (155, 77, 255)
BADGE_COLORS = {'P1': (255, 59, 59), 'P2': (59, 139, 255), 'P3': (43, 214, 123)}


def qr_img(text, ecl, box):
    q = qrcode.QRCode(version=1, error_correction=ecl, box_size=10, border=4)  # full 4-module quiet zone
    q.add_data(text)
    q.make(fit=True)
    return q.make_image(fill_color='black', back_color='white').convert('RGB').resize((box, box), Image.NEAREST)


def frame(name, seed, qr_frac, accent):
    """Neon frame with a seeded pattern (unique per marker) around a white QR window."""
    S = 1024
    im = Image.new('RGB', (S, S), BG)
    d = ImageDraw.Draw(im)
    rnd = random.Random(seed)
    for _ in range(70):  # high-contrast shapes for image tracking
        x, y, r = rnd.randint(0, S), rnd.randint(0, S), rnd.randint(10, 60)
        col = rnd.choice([accent, NEON2, (255, 255, 255)])
        kind = rnd.random()
        if kind < 0.35:
            d.ellipse([x - r, y - r, x + r, y + r], outline=col, width=rnd.randint(4, 10))
        elif kind < 0.7:
            d.polygon([(x, y - r), (x + r, y + r), (x - r, y + r)], fill=col)
        else:
            d.rectangle([x - r, y - r // 2, x + r, y + r // 2], fill=col)
    d.rectangle([8, 8, S - 9, S - 9], outline=accent, width=16)
    return im, d, S


def marker(name, text, seed, accent=NEON, qr_frac=0.72, label=None, ecl=qrcode.constants.ERROR_CORRECT_M):
    im, d, S = frame(name, seed, qr_frac, accent)
    q = int(S * qr_frac)
    pad = 26
    x0 = (S - q) // 2
    y0 = (S - q) // 2 - 30
    d.rectangle([x0 - pad, y0 - pad, x0 + q + pad, y0 + q + pad], fill='white')
    im.paste(qr_img(text, ecl, q), (x0, y0))
    lab = label or name.upper()
    font = ImageFont.truetype(FONT, 64)
    tw = d.textlength(lab, font=font)
    ty = y0 + q + pad + 22
    d.rectangle([(S - tw) / 2 - 24, ty - 8, (S + tw) / 2 + 24, ty + 76], fill=BG)
    d.text(((S - tw) / 2, ty), lab, fill=accent, font=font)
    im.save(OUT / f'{name}.png', optimize=True)
    return im


def badge(pid):
    S = 1024
    col = BADGE_COLORS[pid]
    im = Image.new('RGB', (S, S), 'white')
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, S - 1, S - 1], outline=col, width=40)
    q = 780
    im.paste(qr_img(f'PSM|B|{pid}', qrcode.constants.ERROR_CORRECT_L, q), ((S - q) // 2, 60))
    font = ImageFont.truetype(FONT, 120)
    tw = d.textlength(pid, font=font)
    d.text(((S - tw) / 2, 840), pid, fill=col, font=font)
    im.save(OUT / f'badge-{pid}.png', optimize=True)
    return im


def a4_pdf(path, pages):
    """pages: list of [(image, x_mm, y_mm, w_mm), ...] plus optional title text, at 300 dpi."""
    dpi = 300
    mm = dpi / 25.4
    out = []
    for items, title in pages:
        page = Image.new('RGB', (round(210 * mm), round(297 * mm)), 'white')
        d = ImageDraw.Draw(page)
        for im, x, y, w in items:
            px = round(w * mm)
            page.paste(im.resize((px, px), Image.LANCZOS), (round(x * mm), round(y * mm)))
        f = ImageFont.truetype(FONT, 40)
        d.text((round(12 * mm), round(285 * mm)), title + '  ·  Print at 100% (actual size), not "fit to page".', fill=(60, 60, 60), font=f)
        out.append(page)
    out[0].save(path, save_all=True, append_images=out[1:], resolution=dpi)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    PRINT.mkdir(parents=True, exist_ok=True)
    portals = [marker(f'portal-{c}', f'PSM|P|{c}', 100 + i, label=f'PORTAL {c}') for i, c in enumerate('ABCD')]
    anchor = marker('anchor', 'PSM|ANCHOR', 7, accent=NEON2, label='CO-OP ANCHOR')
    badges = {p: badge(p) for p in BADGE_COLORS}
    # Portals: 2 x 135 mm per page (A+B, C+D). Anchor: 180 mm. Badges: one 170 mm badge per page.
    a4_pdf(PRINT / 'portals-A4.pdf', [([(portals[0], 37.5, 12, 135), (portals[1], 37.5, 150, 135)],
                                        'PREDATOR SCOPE · PORTAL MARKERS A + B (135 mm). Cut out, place on a table or floor.'),
                                       ([(portals[2], 37.5, 12, 135), (portals[3], 37.5, 150, 135)],
                                        'PREDATOR SCOPE · PORTAL MARKERS C + D (135 mm). Cut out, place on a table or floor.')])
    a4_pdf(PRINT / 'anchor-A4.pdf', [([(anchor, 15, 40, 180)], 'PREDATOR SCOPE · CO-OP ANCHOR (180 mm). Both phones scan it at the start.')])
    a4_pdf(PRINT / 'badges-A4.pdf', [([(badges[p], 20, 40, 170)], f'PREDATOR SCOPE · PVP CHEST BADGE {p} (170 mm). Pin it on your chest.') for p in badges])
    print('markers:', sorted(x.name for x in OUT.iterdir()))
    print('pdfs:', sorted(x.name for x in PRINT.iterdir()))
