# -*- coding: utf-8 -*-
"""
generate_brand_template.py
Генерация эталонного корпоративного шаблона PPTX по бренд-профилю:
тема (палитра + шрифты), макеты, ассеты (логотип, волна).

Использование:
    python generate_brand_template.py [brand_profile.json] [-o out.pptx]
"""
import json, re, sys, zipfile
from pathlib import Path

from pptx import Presentation
from pptx.oxml import parse_xml
from pptx.oxml.ns import qn
from pptx.util import Emu

BRAND_PROFILE = {
    "brand_name": "ГК «Росводоканал»",
    "palette": {
        "primary": [
            {"name": "Тёмно-синий", "hex": "243970", "pantone": "275 C"},
            {"name": "Синий",       "hex": "1074B9", "pantone": "300 C"},
            {"name": "Красный",     "hex": "EA222D", "pantone": "485 C"},
        ],
        "secondary": [
            {"name": "Белый",        "hex": "FFFFFF"},
            {"name": "Светло-серый", "hex": "D2D2D2", "usage": "фоновый"},
            {"name": "Голубой",      "hex": "65B3E4", "usage": "мероприятия"},
            {"name": "Тёмно-красный","hex": "A83338", "usage": "мероприятия"},
        ],
    },
    "fonts": {
        "primary": {"family": "PF BeauSans Pro", "weights": ["Light", "Regular", "Bbook", "Bold"]},
        "fallback": {"family": "Arial", "weights": ["Regular", "Bold"]},
    },
    "rules": [
        "Не изменять пропорции и цвета логотипа",
        "Не размещать логотип на сложносоставном фоне или фотографии",
        "Минимальный размер логотипа — 14 мм; соблюдать охранное поле",
    ],
}

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
OUT_PATH   = Path(__file__).resolve().parent / "rosvodokanal_template.pptx"

LAYOUT_RENAME = {
    0: "Cover",               # Title Slide
    1: "Title and Content 1", # Title and Content
    2: "Section 1",           # Section Header
    3: "Title and Content 2", # Two Content
    4: "Comparison 1",        # Comparison
    5: "Closing",             # Title Only
}

PIC_XML = (
    '<p:pic xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    '<p:nvPicPr><p:cNvPr id="{shape_id}" name="{name}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
    '<p:blipFill><a:blip r:embed="{rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
    '<p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
)

def add_picture_to_spTree(part, sp_tree, image_path, x, y, w, h, name):
    """python-pptx не даёт API для добавления фигур в мастера/макеты,
    поэтому собираем <p:pic> напрямую и привязываем image-part."""
    image_part, rId = part.get_or_add_image_part(str(image_path))
    ids = [int(e.get("id")) for e in sp_tree.iter()
           if e.tag == qn("p:cNvPr") and e.get("id", "").isdigit()]
    pic = parse_xml(PIC_XML.format(shape_id=(max(ids) + 1) if ids else 2,
                                   name=name, rId=rId,
                                   x=int(x), y=int(y), cx=int(w), cy=int(h)))
    sp_tree.append(pic)
    return pic

def emu(inches): return Emu(int(inches * 914400))

def build_template(profile, assets_dir, out_path):
    prs = Presentation()
    prs.slide_width, prs.slide_height = emu(13.333), emu(7.5)  # 16:9
    SW, SH, margin = prs.slide_width, prs.slide_height, emu(0.35)
    master, layouts = prs.slide_masters[0], prs.slide_masters[0].slide_layouts

    logo_h = assets_dir / "logo_horizontal.png"
    logo_v = assets_dir / "logo_vertical.png"
    wave   = assets_dir / "wave.png"

    from PIL import Image
    def aspect(p):
        with Image.open(p) as im: return im.width / im.height
    a_logo_h, a_logo_v, a_wave = aspect(logo_h), aspect(logo_v), aspect(wave)

    for idx, layout in enumerate(layouts):
        brand_name = LAYOUT_RENAME.get(idx)
        cSld = layout.element.find(qn("p:cSld"))
        if brand_name:
            cSld.set("name", brand_name)
        sp_tree = layout.shapes._spTree

        if brand_name == "Cover":            # крупный логотип сверху по центру
            h = emu(1.6); w = int(h * a_logo_v)
            add_picture_to_spTree(layout.part, sp_tree, logo_v,
                                  (SW - w) // 2, margin * 2, w, h, "LogoCover")
        elif brand_name == "Closing":        # центрированный логотип
            h = emu(1.4); w = int(h * a_logo_v)
            add_picture_to_spTree(layout.part, sp_tree, logo_v,
                                  (SW - w) // 2, emu(0.6), w, h, "LogoClosing")
        elif brand_name:                     # логотип в правом верхнем углу
            h = emu(0.55); w = int(h * a_logo_h)
            add_picture_to_spTree(layout.part, sp_tree, logo_h,
                                  SW - w - margin, margin, w, h, "LogoCorner")

        if brand_name:                       # «волна» — декоративный элемент
            if brand_name == "Cover":
                w = SW; h = int(w / a_wave * 0.9)      # крупная, во всю ширину
            elif brand_name in ("Closing", "Section 1"):
                w = SW; h = int(w / a_wave * 0.55)
            else:
                w = SW; h = int(w / a_wave * 0.33)     # тонкая полоса снизу
            add_picture_to_spTree(layout.part, sp_tree, wave,
                                  0, SH - h, w, h, "WaveStrip")

    prs.save(str(out_path))
    return out_path

CLR_SCHEME = """<a:clrScheme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Rosvodokanal">
<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>
<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="{dark_blue}"/></a:dk2>
<a:lt2><a:srgbClr val="{light_gray}"/></a:lt2>
<a:accent1><a:srgbClr val="{blue}"/></a:accent1>
<a:accent2><a:srgbClr val="{red}"/></a:accent2>
<a:accent3><a:srgbClr val="{light_blue}"/></a:accent3>
<a:accent4><a:srgbClr val="{dark_red}"/></a:accent4>
<a:accent5><a:srgbClr val="{dark_blue}"/></a:accent5>
<a:accent6><a:srgbClr val="{light_gray}"/></a:accent6>
<a:hlink><a:srgbClr val="{blue}"/></a:hlink>
<a:folHlink><a:srgbClr val="{dark_blue}"/></a:folHlink>
</a:clrScheme>"""

FONT_SCHEME = """<a:fontScheme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PF BeauSans Pro">
<a:majorFont><a:latin typeface="PF BeauSans Pro"/><a:ea typeface=""/><a:cs typeface="Arial"/></a:majorFont>
<a:minorFont><a:latin typeface="PF BeauSans Pro"/><a:ea typeface=""/><a:cs typeface="Arial"/></a:minorFont>
</a:fontScheme>"""

def patch_theme(pptx_path, profile):
    p = profile["palette"]
    clr = CLR_SCHEME.format(dark_blue=p["primary"][0]["hex"], blue=p["primary"][1]["hex"],
                            red=p["primary"][2]["hex"], light_gray=p["secondary"][1]["hex"],
                            light_blue=p["secondary"][2]["hex"], dark_red=p["secondary"][3]["hex"])
    tmp = pptx_path.with_suffix(".tmp.pptx")
    with zipfile.ZipFile(pptx_path) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if re.fullmatch(r"ppt/theme/theme\d+\.xml", item.filename):
                xml = data.decode("utf-8")
                xml = re.sub(r"<a:clrScheme[\s\S]*?</a:clrScheme>", clr, xml, count=1)
                xml = re.sub(r"<a:fontScheme[\s\S]*?</a:fontScheme>", FONT_SCHEME, xml, count=1)
                data = xml.encode("utf-8")
            zout.writestr(item, data)
    tmp.replace(pptx_path)

def verify(pptx_path, profile):
    prs = Presentation(str(pptx_path))
    names = [l.name for l in prs.slide_masters[0].slide_layouts]
    print("Макеты:", names)
    missing = set(LAYOUT_RENAME.values()) - set(names)
    assert not missing, f"Не найдены макеты: {missing}"
    with zipfile.ZipFile(pptx_path) as z:
        theme = z.read("ppt/theme/theme1.xml").decode("utf-8")
    for c in profile["palette"]["primary"] + profile["palette"]["secondary"]:
        assert c["hex"].lower() in theme.lower(), f"Цвет {c['hex']} не попал в тему"
    assert "PF BeauSans Pro" in theme
    print("Проверка темы: OK")

if __name__ == "__main__":
    args = sys.argv[1:]
    profile_path = Path(args[0]) if args and args[0].endswith(".json") else None
    out_path = Path(args[args.index("-o") + 1]) if "-o" in args else OUT_PATH
    profile = json.loads(profile_path.read_text(encoding="utf-8")) if profile_path else BRAND_PROFILE
    path = build_template(profile, ASSETS_DIR, out_path)
    patch_theme(path, profile)
    verify(path, profile)
    print(f"Готово: {path}")
