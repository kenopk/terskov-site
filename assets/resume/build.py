"""PDF-резюме RU/EN в стиле гибрида (тёмная шапка «стратосфера», Geologica + Geist Mono).

Запуск из корня репозитория:
    python3 -I assets/resume/build.py
Выход: assets/resume/terskov-resume-ru.pdf, assets/resume/terskov-resume-en.pdf

Все подписи берутся из content/site.json, content/ui.json, content/tags.json,
content/projects/*/project.json. В скрипте нет текстов-утверждений о владельце;
единственная строка не из content — адрес сайта (из брифа руководителя, SITE_URL).
Цвета — design-tokens.json v0.5 (color.*), для белого листа — paper-muted и day-zenith.
Перед записью скрипт проверяет: контраст текста ≥ 4,5:1, что ничего не вылезло за поля.
"""
from __future__ import annotations

import io
import json
import math
import random
import re
import sys
from pathlib import Path

from PIL import Image, ImageFilter
from reportlab.lib.colors import Color, HexColor
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "resume"
PORTRAIT = OUT_DIR / "portrait-cutout.png"
SITE_URL = "https://kenopk.github.io/terskov-site/"
PROBLEMS: list[str] = []

W, H = 595.2756, 841.8898  # A4, pt
MX = 40  # поля

# --- шрифты ---------------------------------------------------------------
FONT_DIR = ROOT / "assets" / "fonts"
FONTS = {
    "G-200": "geologica/ttf/Geologica-ExtraLight.ttf",
    "G-300": "geologica/ttf/Geologica-Light.ttf",
    "G-400": "geologica/ttf/Geologica-Regular.ttf",
    "G-500": "geologica/ttf/Geologica-Medium.ttf",
    "G-600": "geologica/ttf/Geologica-SemiBold.ttf",
    "Mono": "geist-mono/ttf/GeistMono-Regular.ttf",
}
for name, rel in FONTS.items():
    pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / rel)))
pdfmetrics.registerFontFamily("G-400", normal="G-400", bold="G-500", italic="G-400", boldItalic="G-500")

# --- токены ---------------------------------------------------------------
TOK = json.loads((ROOT / "design-tokens.json").read_text())["color"]
NIGHT = HexColor(TOK["night"]["value"])  # #0A1426
DUSK = HexColor(TOK["dusk"]["value"])  # #1B2C4A
EARTH = HexColor(TOK["earth"]["value"])  # #070F1E
INK = HexColor(TOK["ink"]["value"])  # #EAF2FA
INK_MUTED = HexColor(TOK["derived"]["ink-muted"]["value"])  # #C3D0E0
ACCENT = HexColor(TOK["accent"]["value"])  # #8FD3FF
GLOW = HexColor(TOK["glow"]["value"])  # #9FD8FF
DAWN = HexColor(TOK["dawn"]["value"])  # #FFC9A3
ZENITH = HexColor(TOK["day-zenith"]["value"])  # #14305E
PAPER_MUTED = HexColor(TOK["derived"]["paper-muted"]["value"])  # #33415C
WHITE = HexColor("#FFFFFF")
# печатные производные (на белом листе): графика, не текст
HAIR = HexColor("#D3DCE7")
TICK = HexColor("#2E78B7")  # засечки и уголки лидара на белом (≥ 3:1 как графика)
STATUS = HexColor("#E8925C")  # точка «в разработке» на белом (рядом всегда слово)


def lum(c: Color) -> float:
    def ch(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return 0.2126 * ch(c.red) + 0.7152 * ch(c.green) + 0.0722 * ch(c.blue)


def contrast(a: Color, b: Color) -> float:
    la, lb = sorted([lum(a), lum(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)


def mix(a: Color, b: Color, t: float) -> Color:
    return Color(a.red + (b.red - a.red) * t, a.green + (b.green - a.green) * t, a.blue + (b.blue - a.blue) * t)


# --- content --------------------------------------------------------------
def load(lang: str):
    site = json.loads((ROOT / "content/site.json").read_text())
    ui = json.loads((ROOT / "content/ui.json").read_text())
    tags = json.loads((ROOT / "content/tags.json").read_text())
    projects = []
    for f in sorted((ROOT / "content/projects").glob("*/project.json")):
        if f.parent.name.startswith("_"):
            continue
        projects.append(json.loads(f.read_text()))
    projects.sort(key=lambda p: p["order"])
    return site, ui, tags, projects


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def bare(url: str) -> str:
    return re.sub(r"^(https?://|mailto:)", "", url).rstrip("/")


# --- рисование ------------------------------------------------------------
class Page:
    def __init__(self, c: canvas.Canvas):
        self.c = c
        self.boxes: list[tuple[str, float, float, float, float]] = []  # для проверки полей

    def par(self, text: str, style: ParagraphStyle, x: float, top: float, w: float, tag: str = "") -> float:
        p = Paragraph(text, style)
        _, h = p.wrap(w, 10_000)
        p.drawOn(self.c, x, top - h)
        self.boxes.append((tag or text[:24], x, top - h, x + w, top))
        return h

    def text(self, s, font, size, x, y, color, link=None, right=False):
        c = self.c
        c.setFont(font, size)
        c.setFillColor(color)
        tw = pdfmetrics.stringWidth(s, font, size)
        if right:
            x -= tw
        c.drawString(x, y, s)
        if link:
            c.linkURL(link, (x, y - size * 0.25, x + tw, y + size * 0.9), relative=0, thickness=0)
        self.boxes.append((s[:24], x, y - size * 0.25, x + tw, y + size * 0.9))
        return tw


def style(name, font, size, leading, color, **kw) -> ParagraphStyle:
    return ParagraphStyle(name, fontName=font, fontSize=size, leading=leading, textColor=color, alignment=TA_LEFT, **kw)


def stars(c, x0, y0, x1, y1, n, seed, avoid):
    rnd = random.Random(seed)
    for _ in range(n):
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        if any(ax0 - 6 <= x <= ax1 + 6 and ay0 - 6 <= y <= ay1 + 6 for ax0, ay0, ax1, ay1 in avoid):
            continue
        r = rnd.choice([0.25, 0.3, 0.35, 0.45, 0.6])
        c.setFillColor(INK)
        c.setFillAlpha(rnd.uniform(0.25, 0.75))
        c.circle(x, y, r, stroke=0, fill=1)
    c.setFillAlpha(1)


def limb(c, cx, cy, r, x0, y0, x1, y1, dawn_x=None):
    """Край Земли: тёмный диск + свечение атмосферы (кольца с убывающей альфой)."""
    c.saveState()
    p = c.beginPath()
    p.rect(x0, y0, x1 - x0, y1 - y0)
    c.clipPath(p, stroke=0, fill=0)
    # свечение: снаружи внутрь
    for i in range(22, 0, -1):
        t = i / 22
        c.setStrokeColor(GLOW)
        c.setStrokeAlpha(0.018 + 0.05 * (1 - t) ** 2)
        c.setLineWidth(2.2)
        c.circle(cx, cy, r + i * 1.9, stroke=1, fill=0)
    if dawn_x is not None:  # тёплая заря у кромки справа (как «Контакты» на сайте)
        dy = cy + math.sqrt(max(r * r - (dawn_x - cx) ** 2, 0))
        for i in range(16, 0, -1):
            c.setFillColor(DAWN)
            c.setFillAlpha(0.022)
            c.ellipse(dawn_x - i * 9, dy - i * 2.2, dawn_x + i * 9, dy + i * 2.6, stroke=0, fill=1)
    c.setFillAlpha(1)
    c.setStrokeAlpha(1)
    c.setFillColor(EARTH)
    c.circle(cx, cy, r, stroke=0, fill=1)
    # тонкая яркая кромка
    c.setStrokeColor(GLOW)
    c.setStrokeAlpha(0.85)
    c.setLineWidth(0.9)
    c.circle(cx, cy, r, stroke=1, fill=0)
    c.setStrokeAlpha(0.35)
    c.setLineWidth(2.4)
    c.circle(cx, cy, r + 1.2, stroke=1, fill=0)
    c.restoreState()


def sky(c, y0, y1):
    c.saveState()
    p = c.beginPath()
    p.rect(0, y0, W, y1 - y0)
    c.clipPath(p, stroke=0, fill=0)
    c.linearGradient(0, y1, 0, y0, (NIGHT, HexColor("#10223F"), DUSK), (0, 0.55, 1), extend=True)
    c.restoreState()


def brackets(c, x0, y0, x1, y1, L=12, color=ACCENT, width=1.2, alpha=1.0):
    """Уголки-рамка лидара (spec §4: 14 px, 1,5 px)."""
    c.setStrokeColor(color)
    c.setStrokeAlpha(alpha)
    c.setLineWidth(width)
    c.setLineCap(0)
    for (x, y, dx, dy) in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        c.line(x, y, x + dx * L, y)
        c.line(x, y, x, y + dy * L)
    c.setStrokeAlpha(1)


def rail(c, x, y_top, y_bot, n=13, active=0, color_inactive=INK, color_active=ACCENT, alpha=0.45):
    """Рейка-высотомер: 13 засечек, активная длиннее и в цвет акцента (spec §8)."""
    for i in range(n):
        y = y_top - (y_top - y_bot) * i / (n - 1)
        if i == active:
            c.setStrokeColor(color_active)
            c.setStrokeAlpha(1)
            c.setLineWidth(1.5)
            c.line(x - 10, y, x, y)
        else:
            c.setStrokeColor(color_inactive)
            c.setStrokeAlpha(alpha)
            c.setLineWidth(1.1)
            c.line(x - 5, y, x, y)
    c.setStrokeAlpha(1)


def portrait_layers(target_w_pt: float):
    """Вырезка + свечение-контур (холодный контровой свет, как у моделей на сайте)."""
    im = Image.open(PORTRAIT).convert("RGBA")
    # края кадра у плеч (вертикальный срез отпечатка) растворяем в небо: альфа × линейный спад 7 %
    import numpy as np

    arr = np.asarray(im).astype(np.float32)
    wpx = arr.shape[1]
    ramp = np.clip(np.minimum(np.arange(wpx), wpx - 1 - np.arange(wpx)) / (0.07 * wpx), 0, 1)
    arr[..., 3] *= ramp[None, :]
    im = Image.fromarray(arr.astype(np.uint8), "RGBA")
    a = im.getchannel("A")
    pad = 40
    big = Image.new("L", (im.width + 2 * pad, im.height + 2 * pad), 0)
    big.paste(a, (pad, pad))
    glow_a = big.filter(ImageFilter.GaussianBlur(18)).point(lambda v: int(min(255, v * 0.38)))
    glow = Image.new("RGBA", big.size, (159, 216, 255, 0))
    glow.putalpha(glow_a)
    b1, b2 = io.BytesIO(), io.BytesIO()
    glow.save(b1, "PNG")
    im.save(b2, "PNG")
    scale = target_w_pt / im.width
    return ImageReader(io.BytesIO(b1.getvalue())), ImageReader(io.BytesIO(b2.getvalue())), im.size, pad, scale


# --- документ -------------------------------------------------------------
def build(lang: str, with_photo: bool = True) -> Path:
    site, ui, tags, projects = load(lang)
    PROBLEMS.clear()
    t = lambda d: d[lang]  # noqa: E731
    secs = site["sections"]

    suffix = "" if with_photo else "-nophoto"
    out = OUT_DIR / f"terskov-resume-{lang}{suffix}.pdf"
    c = canvas.Canvas(str(out), pagesize=(W, H), lang="ru-RU" if lang == "ru" else "en-US", initialFontName="G-400", initialFontSize=9)
    c.setTitle(f"{t(site['name']['short'])} · {t(site['role'])}")
    c.setAuthor(t(site["name"]["short"]))
    c.setSubject(t(site["meta"]["description"]))
    c.setCreator("assets/resume/build.py (reportlab)")

    checks: list[tuple[str, Color, Color]] = []

    # ================= страница 1 =================
    pg = Page(c)
    HB = 324  # высота шапки
    hy = H - HB  # низ шапки
    sky(c, hy, H)

    # прямоугольники текста — звёзды их обходят
    name_box = (MX, H - 226, 392, H - 62)
    cont_box = (MX, hy + 6, 392, hy + 84)
    stars(c, 0, hy + 40, W, H, 120, 7 if lang == "ru" else 8, [name_box, cont_box, (MX, H - 52, W - MX, H - 16)])

    # край Земли: поднимается вправо, под бюстом
    limb(c, cx=600, cy=hy - 662, r=700, x0=0, y0=hy, x1=W, y1=H, dawn_x=575)

    # капсула-шапка как на сайте: «АТ» слева, языки справа
    c.setFillColor(NIGHT)
    c.setFillAlpha(0.55)
    c.setStrokeColor(INK)
    c.setStrokeAlpha(0.28)
    c.setLineWidth(0.8)
    c.roundRect(MX, H - 50, W - 2 * MX, 28, 14, stroke=1, fill=1)
    c.setFillAlpha(1)
    c.setStrokeAlpha(1)
    mono = "АТ" if lang == "ru" else "AT"  # монограмма шапки сайта
    mw = pg.text(mono, "G-500", 10, MX + 16, H - 39.5, INK)
    # адрес сайта (из брифа руководителя) — в капсуле, как адресная строка
    pg.text(bare(SITE_URL) + " ↗", "G-400", 8.6, MX + 16 + mw + 18, H - 39.5, INK_MUTED, link=SITE_URL)
    cur, oth = ui["langSwitch"]["current"][lang], ui["langSwitch"]["other"][lang]
    w2 = pg.text(oth, "G-400", 9, W - MX - 16, H - 39.5, INK_MUTED, right=True)
    pg.text(cur, "G-500", 9, W - MX - 16 - w2 - 12, H - 39.5, INK, right=True)
    checks += [("капсула: текст", INK, mix(NIGHT, NIGHT, 0)), ("капсула: второй язык", INK_MUTED, NIGHT)]

    # полное имя (кикер), имя крупно, роль, направление
    full, short = t(site["name"]["full"]), t(site["name"]["short"])
    if full != short:
        pg.text(full, "G-400", 9, MX, H - 76, INK_MUTED)
    first, last = short.split(" ", 1)
    pg.text(first, "G-200", 50, MX - 2, H - 124, INK)
    pg.text(last, "G-200", 50, MX - 2, H - 171, INK)
    top = H - 184
    top -= pg.par(esc(t(site["role"])), style("role", "G-400", 11.8, 15.5, INK), MX, top, 345)
    top -= 3
    top -= pg.par(esc(t(site["direction"])), style("dir", "G-300", 9.3, 13, INK_MUTED), MX, top, 352)
    head_text_bottom = top
    checks += [("шапка: имя/роль на небе", INK, DUSK), ("шапка: вторичный на небе", INK_MUTED, DUSK)]

    # контакты: 3 колонки × 2 строки
    items = [(t(it["label"]), it["value"], it["url"]) for it in secs["contacts"]["items"]]
    cols = [MX, MX + 150]
    for i, (lab, val, url) in enumerate(items):
        cx_, row = cols[i % 2], i // 2
        yy = hy + 56 - row * 32
        pg.text(lab, "G-400", 7.5, cx_, yy + 11, INK_MUTED)
        pg.text(val, "G-500", 8.8, cx_, yy, INK, link=url)
    # кромка атмосферы под контактами смешивает небо с glow — берём худший фон
    worst_cont_bg = mix(DUSK, GLOW, 0.12)
    checks += [("контакты: подпись", INK_MUTED, worst_cont_bg), ("контакты: значение", INK, worst_cont_bg)]

    # портрет + свечение + уголки лидара
    if with_photo:
        pw = 156
        glow_r, img_r, (iw, ih), pad, sc = portrait_layers(pw)
        ph = ih * sc
        px = W - MX - pw + 2
        py = hy
        c.saveState()
        p = c.beginPath()
        p.rect(0, hy, W, HB)
        c.clipPath(p, stroke=0, fill=0)
        c.drawImage(glow_r, px - pad * sc, py - pad * sc, (iw + 2 * pad) * sc, (ih + 2 * pad) * sc, mask="auto")
        c.drawImage(img_r, px, py, pw, ph, mask="auto")
        c.restoreState()
        brackets(c, px - 12, py + 10, px + pw + 12, py + ph + 12, L=14, width=1.3)
        # линия скана лидара у верхнего края рамки
        c.setStrokeColor(ACCENT)
        for k, a in enumerate((0.55, 0.25, 0.1)):
            c.setStrokeAlpha(a)
            c.setLineWidth(0.7)
            c.line(px + 6, py + ph + 4 - k * 2.2, px + pw - 6, py + ph + 4 - k * 2.2)
        c.setStrokeAlpha(1)
    else:  # запасной вариант без фото: справа рейка-высотомер, как на сайте
        rail(c, W - MX - 4, H - 96, hy + 120, active=0)

    # ---------- тело страницы 1 (белый лист) ----------
    assert head_text_bottom > hy + 78, f"шапка: направление наезжает на контакты ({head_text_bottom - hy:.0f})"
    body_top = hy - 22
    s_intro = style("intro", "G-300", 10.8, 15, NIGHT)
    top = body_top
    intro = f'{esc(t(site["intro"]))} <font name="G-500">{esc(t(site["zeroToHundred"]))}</font>'
    top -= pg.par(intro, s_intro, MX, top, W - 2 * MX - 20)
    checks += [("тело: основной", NIGHT, WHITE), ("тело: вторичный", PAPER_MUTED, WHITE), ("тело: ссылка", ZENITH, WHITE)]
    cols_top = top - 18

    LW = 162
    RX = MX + LW + 26
    RW = W - MX - RX

    def heading(text, x, top_, w):
        c.setStrokeColor(TICK)
        c.setLineWidth(1.5)
        c.line(x, top_ - 7, x + 12, top_ - 7)
        pg.text(text, "G-500", 10.5, x + 18, top_ - 10.5, NIGHT)
        c.setStrokeColor(HAIR)
        c.setLineWidth(0.6)
        tw = pdfmetrics.stringWidth(text, "G-500", 10.5)
        c.line(x + 26 + tw, top_ - 7, x + w, top_ - 7)
        return 22

    s_lab = style("lab", "G-500", 8.6, 11.5, NIGHT)
    s_txt = style("txt", "G-400", 8.3, 11.3, PAPER_MUTED)

    # левая колонка: навыки, образование
    top = cols_top
    top -= heading(t(secs["skills"]["heading"]), MX, top, LW)
    for it in secs["skills"]["items"]:
        top -= pg.par(esc(t(it["label"])), s_lab, MX, top, LW)
        top -= 1
        top -= pg.par(esc(t(it["text"])), s_txt, MX, top, LW)
        top -= 6.5
    left_bottom = top

    # правая колонка: опыт, образование
    top = cols_top
    top -= heading(t(secs["experience"]["heading"]), RX, top, RW)
    s_pos = style("pos", "G-500", 10.5, 13.5, NIGHT)
    s_pt = style("pt", "G-400", 8.5, 11.6, PAPER_MUTED)
    for it in secs["experience"]["items"]:
        top -= pg.par(esc(t(it["position"])), s_pos, RX, top, RW)
        line = f'{esc(t(it["org"]))}  <font color="{ZENITH.hexval().replace("0x", "#")}">·  {esc(t(it["period"]))}</font>'
        top -= pg.par(line, style("org", "G-400", 8.6, 12.5, PAPER_MUTED), RX, top, RW)
        top -= 4
        for ptx in it["points"]:
            c.setStrokeColor(TICK)
            c.setLineWidth(1.2)
            c.line(RX, top - 6.2, RX + 6, top - 6.2)
            top -= pg.par(esc(t(ptx)), s_pt, RX + 12, top, RW - 12)
            top -= 2
        top -= 10
    right_bottom = top

    cols_bottom = min(left_bottom, right_bottom) + 4
    c.setStrokeColor(HAIR)
    c.setLineWidth(0.6)
    c.line(MX + LW + 13, cols_top + 2, MX + LW + 13, cols_bottom)

    # образование — полоса во всю ширину, два пункта рядом
    top = cols_bottom - 14
    top -= heading(t(secs["education"]["heading"]), MX, top, W - 2 * MX)
    ew = (W - 2 * MX - 24) / 2
    bottoms = []
    for k, it in enumerate(secs["education"]["items"]):
        ex, et = MX + k * (ew + 24), top
        et -= pg.par(esc(t(it["org"])), s_lab, ex, et, ew)
        et -= 1
        if "specialty" in it:
            et -= pg.par(esc(t(it["specialty"])), s_txt, ex, et, ew)
            et -= pg.par(esc(t(it["qualification"])), s_txt, ex, et, ew)
            et -= pg.par(esc(t(it["period"])), style("per", "G-400", 8.3, 11.4, ZENITH), ex, et, ew)
        else:
            et -= pg.par(esc(t(it["text"])), s_txt, ex, et, ew)
        bottoms.append(et)
    left_bottom = right_bottom = min(bottoms)

    footer(pg, ui, lang, 1, 2)
    assert min(left_bottom, right_bottom) > 50, f"стр. 1 переполнена: {left_bottom:.0f}, {right_bottom:.0f}"
    c.showPage()

    # ================= страница 2: проекты =================
    pg2 = Page(c)
    BH = 100
    by = H - BH
    sky(c, by, H)
    stars(c, 0, by, W, H, 40, 21, [(MX, by + 20, W - MX, H - 20)])
    limb(c, cx=200, cy=by - 1618, r=1638, x0=0, y0=by, x1=W, y1=H)
    pg2.text(short, "G-300", 11, MX, H - 36, INK_MUTED)
    head = t(ui["projectList"]["heading"])
    hw = pg2.text(head, "G-200", 34, MX - 1, H - 76, INK)
    pg2.text(f"{len(projects):02d}", "Mono", 12, MX + hw + 10, H - 76 + 21, ACCENT)
    checks += [("стр.2: акцент-число на небе", ACCENT, DUSK)]
    # «70 %» — на сайте глава сразу перед проектами; здесь — в полосе над индексом
    num = t(ui["rail"]["ru70"])
    nx = 318
    nw = pg2.text(num, "G-200", 34, nx, H - 76, INK)
    pg2.par(esc(t(site["russianComponents"])), style("ru70", "G-400", 8.8, 12, INK), nx + nw + 12, H - 46, W - MX - 22 - (nx + nw + 12))
    checks += [("стр.2: 70 % над кромкой атмосферы", INK, mix(DUSK, GLOW, 0.25))]
    rail(c, W - MX + 6, H - 26, by + 26, active=2)

    # индекс проектов, как на сайте (spec §5): строки с волосяными разделителями,
    # слева номер / название / строка, справа статус, теги, ссылки
    s_title = style("ptitle", "G-500", 10.4, 13, NIGHT)
    s_sum = style("psum", "G-400", 8.3, 11.4, PAPER_MUTED)
    s_tag = style("ptag", "G-400", 7.6, 10, PAPER_MUTED)
    s_link = style("plink", "G-400", 7.5, 10, ZENITH)
    status = t(ui["status"]["in-progress"])
    soon = t(ui["projectList"]["repoSoon"])
    zen = ZENITH.hexval().replace("0x", "#")

    NX, TX = MX, MX + 34
    SX = MX + 300
    TW, SW = SX - 18 - TX, W - MX - SX
    top = by - 22
    c.setStrokeColor(HAIR)
    c.setLineWidth(0.6)
    for i, p in enumerate(projects):
        row_top = top
        pg2.text(f"{i + 1:02d}", "Mono", 8, NX, top - 10, TICK if i == 0 else PAPER_MUTED)
        lt = top - 1
        lt -= pg2.par(esc(t(p["title"])), s_title, TX, lt, TW)
        lt -= 1.5
        lt -= pg2.par(esc(t(p["summary"])), s_sum, TX, lt, TW)
        rt = top - 1
        c.setFillColor(STATUS)
        c.circle(SX + 3, rt - 6.6, 2.7, stroke=0, fill=1)
        pg2.text(status, "G-500", 8, SX + 11, rt - 9.4, NIGHT)
        rt -= 14
        tg = "  ·  ".join(esc(t(tags[k])) for k in p["tags"] if k in tags)
        rt -= pg2.par(tg, s_tag, SX, rt, SW)
        rt -= 2
        links = [lk for lk in p.get("links", []) if lk.get("url")]
        if links:
            txt = "<br/>".join(f'<a href="{lk["url"]}" color="{zen}">↗&nbsp;{esc(bare(lk["url"]))}</a>' for lk in links)
        else:
            txt = f'<font color="{PAPER_MUTED.hexval().replace("0x", "#")}">{esc(soon)}</font>'
        rt -= pg2.par(txt, s_link, SX, rt, SW, tag="links")
        top = min(lt, rt) - 7
        if i < len(projects) - 1:
            c.setStrokeColor(HAIR)
            c.setLineWidth(0.6)
            c.line(TX, top, W - MX, top)
            top -= 7
    # «Все проекты» → сайт
    top -= 10
    c.setStrokeColor(TICK)
    c.setLineWidth(1.5)
    c.line(MX, top - 7, MX + 12, top - 7)
    aw = pg2.text(t(ui["projectList"]["allHeading"]), "G-500", 10, MX + 18, top - 10.5, NIGHT)
    pg2.text("↗ " + bare(SITE_URL), "G-500", 10, MX + 18 + aw + 12, top - 10.5, ZENITH, link=SITE_URL)
    assert top - 14 > 50, f"стр. 2 переполнена: {top - 14:.0f}"

    footer(pg2, ui, lang, 2, 2)
    c.showPage()

    # --- проверки ---
    for name_, fg, bg in checks:
        r = contrast(fg, bg)
        assert r >= 4.5, f"контраст {name_}: {r:.2f}"
    for pgx in (pg, pg2):
        for tag, x0, y0, x1, y1 in pgx.boxes:
            ok = x0 >= MX - 3 and x1 <= W - MX + 1 and y0 >= 18 and y1 <= H - 14
            if not ok:
                PROBLEMS.append(f"за полями: {tag} {x0:.0f},{y0:.0f},{x1:.0f},{y1:.0f}")
    c.save()
    if PROBLEMS and "--draft" not in sys.argv:
        out.unlink()
        raise SystemExit("\n".join(PROBLEMS))
    for pr in PROBLEMS:
        print("DRAFT:", pr)
    print(out.relative_to(ROOT), "ok;", ", ".join(f"{n}: {contrast(f, b):.2f}" for n, f, b in checks))
    return out


def footer(pg: Page, ui, lang, n, total):
    c = pg.c
    c.setStrokeColor(HAIR)
    c.setLineWidth(0.6)
    c.line(MX, 40, W - MX, 40)
    pg.text(bare(SITE_URL), "G-400", 7.6, MX, 26, PAPER_MUTED, link=SITE_URL)
    pg.text(f"{n} / {total}", "Mono", 7.6, W - MX, 26, PAPER_MUTED, right=True)


if __name__ == "__main__":
    langs = [a for a in sys.argv[1:] if not a.startswith("--")] or ["ru", "en"]
    for lg in langs:
        build(lg, with_photo=True)
        build(lg, with_photo=False)
