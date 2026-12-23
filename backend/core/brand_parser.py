"""Извлечение машиночитаемого профиля бренда из PDF-брендбука."""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, field
from pathlib import Path

RGB_PATTERN = re.compile(
    r"RGB\s*[-:—]?\s*(\d{1,3})[_ ,;/]+(\d{1,3})[_ ,;/]+(\d{1,3})",
    re.IGNORECASE,
)
CMYK_PATTERN = re.compile(
    r"CMYK\s*[-:—]?\s*(\d{1,3})[_ ,;/]+(\d{1,3})[_ ,;/]+(\d{1,3})[_ ,;/]+(\d{1,3})",
    re.IGNORECASE,
)
PANTONE_PATTERN = re.compile(r"Pantone\s*[-:—]?\s*([0-9]{2,4}\s*[A-Z]?)", re.IGNORECASE)


@dataclass
class ExtractedColor:
    name: str
    rgb: list[int] | None = None
    hex: str | None = None
    cmyk: list[int] | None = None
    pantone: str | None = None
    page: int | None = None


@dataclass
class ParsedBrandProfile:
    brand_name: str = ""
    source_document: str = ""
    palette: dict[str, list[dict]] = field(
        default_factory=lambda: {"primary": [], "secondary": [], "metallic": []}
    )
    fonts: dict[str, object] = field(default_factory=lambda: {"detected": [], "fallback": {}})
    assets: dict[str, str] = field(default_factory=dict)
    rules: dict[str, object] = field(default_factory=dict)
    pages: int = 0

    def to_dict(self) -> dict:
        return asdict(self)


def parse_brand_pdf(
    pdf_path: str | Path,
    asset_dir: str | Path | None = None,
    source_document: str | None = None,
) -> ParsedBrandProfile:
    """Извлекает цвета, шрифты и встроенные изображения из PDF."""
    try:
        import fitz
    except ImportError as exc:
        raise RuntimeError("Для разбора PDF установите PyMuPDF") from exc

    path = Path(pdf_path)
    if not path.exists():
        raise FileNotFoundError(path)
    profile = ParsedBrandProfile(source_document=source_document or path.name)
    output_dir = Path(asset_dir) if asset_dir else None
    if output_dir:
        output_dir.mkdir(parents=True, exist_ok=True)

    with fitz.open(path) as document:
        profile.pages = len(document)
        fonts: set[str] = set()
        seen_images: set[int] = set()
        for page_number, page in enumerate(document, start=1):
            text = page.get_text()
            _extract_colors(text, page_number, profile)
            for block in page.get_text("dict").get("blocks", []):
                for line in block.get("lines", []):
                    for span in line.get("spans", []):
                        font = str(span.get("font", "")).strip()
                        if font:
                            fonts.add(font)
            if output_dir:
                _extract_images(page, page_number, document, output_dir, profile, seen_images)

    profile.fonts["detected"] = sorted(fonts)
    profile.fonts["fallback"] = {"family": "Arial", "weights": ["Regular", "Bold"]}
    _deduplicate_colors(profile)
    return profile


def generate_monochrome_assets(
    asset_dir: str | Path,
    output_dir: str | Path | None = None,
    suffix: str = "_monochrome",
) -> dict[str, str]:
    """Создаёт grayscale-версии логотипов и волны, сохраняя прозрачность."""
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise RuntimeError("Для монохромных ассетов установите Pillow") from exc

    source_dir = Path(asset_dir)
    target_dir = Path(output_dir) if output_dir else source_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    generated: dict[str, str] = {}
    candidates = [
        path
        for path in sorted(source_dir.glob("*.png"))
        if suffix not in path.stem and path.stem != "wave_metal_0"
    ]
    for source in candidates:
        target = target_dir / f"{source.stem}{suffix}.png"
        with Image.open(source) as image:
            rgba = image.convert("RGBA")
            gray = ImageOps.grayscale(rgba)
            monochrome = Image.merge("RGBA", (gray, gray, gray, rgba.getchannel("A")))
            monochrome.save(target, format="PNG", optimize=True)
        generated[source.stem] = str(target)
    return generated


def save_profile(profile: ParsedBrandProfile | dict, output_path: str | Path) -> None:
    data = profile.to_dict() if isinstance(profile, ParsedBrandProfile) else profile
    Path(output_path).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _extract_colors(text: str, page_number: int, profile: ParsedBrandProfile) -> None:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for index, line in enumerate(lines):
        rgb_match = RGB_PATTERN.search(line)
        cmyk_match = CMYK_PATTERN.search(line)
        pantone_match = PANTONE_PATTERN.search(line)
        if not (rgb_match or cmyk_match or pantone_match):
            continue
        context = " ".join(lines[max(0, index - 1) : index + 1])
        rgb = [int(value) for value in rgb_match.groups()] if rgb_match else None
        cmyk = [int(value) for value in cmyk_match.groups()] if cmyk_match else None
        color = ExtractedColor(
            name=_color_name(context),
            rgb=rgb,
            hex="#%02X%02X%02X" % tuple(rgb) if rgb else None,
            cmyk=cmyk,
            pantone=pantone_match.group(1).upper() if pantone_match else None,
            page=page_number,
        )
        target = "metallic" if color.pantone in {"871 C", "877 C"} else "primary"
        profile.palette[target].append(asdict(color))


def _extract_images(page, page_number, document, output_dir, profile, seen_images: set[int]) -> None:
    for image_index, image in enumerate(page.get_images(full=True), start=1):
        xref = image[0]
        if xref in seen_images:
            continue
        seen_images.add(xref)
        extracted = document.extract_image(xref)
        extension = extracted.get("ext", "png")
        output = output_dir / f"page_{page_number:03d}_image_{image_index:02d}.{extension}"
        output.write_bytes(extracted["image"])
        profile.assets[f"page_{page_number}_image_{image_index}"] = str(output)


def _color_name(context: str) -> str:
    normalized = context.lower()
    for name in ("тёмно-синий", "синий", "красный", "белый", "светло-серый", "голубой", "тёмно-красный", "золото", "серебро"):
        if name in normalized:
            return name.capitalize()
    return "Извлечённый цвет"


def _deduplicate_colors(profile: ParsedBrandProfile) -> None:
    for group, colors in profile.palette.items():
        unique: dict[tuple, dict] = {}
        for color in colors:
            key = (tuple(color.get("rgb") or []), color.get("pantone"), color.get("hex"))
            unique[key] = color
        profile.palette[group] = list(unique.values())
