"""DeckGenerator: сопоставление слайдов спецификации (§9.3 ТЗ) со SlideSpec.

Мост между контрактом DeckGenerator (style_code, slides[{type, data}]) и
внутренней моделью задач (SlideSpec), чтобы единый пайплайн сборки PPTX/PDF
обрабатывал оба формата ввода.
"""

from app.schemas import DeckOptions, DeckSlideInput, PresentationCreate, SlideSpec, TaskCreate

LAYOUT_BY_TYPE = {
    "title_slide": "title_slide",
    "bar_chart": "chart_full",
    "comparison_table": "comparison_table",
    "text_block": "text_block",
    "process": "process_diagram",
}


def to_task_create(
    title: str,
    slides: list,
    style_code: str | None = None,
    options: dict | None = None,
    correlation_id: str | None = None,
    mode: str = "async",
) -> TaskCreate:
    template_id = None
    if style_code and style_code.startswith("template:"):
        try:
            template_id = int(style_code.removeprefix("template:"))
        except ValueError:
            template_id = None
    return TaskCreate(
        title=title,
        slides=[to_slide_spec(s) for s in slides],
        slides_count=len(slides),
        template_id=template_id,
        style_code=style_code,
        options=options,
        correlation_id=correlation_id,
        want_pdf=True,
        mode=mode,
    )


def to_slide_spec(slide) -> SlideSpec:
    slide_type = slide.type if isinstance(slide, DeckSlideInput) else slide["type"]
    data = slide.data if isinstance(slide, DeckSlideInput) else slide["data"]
    layout = LAYOUT_BY_TYPE[slide_type]

    if slide_type == "title_slide":
        return SlideSpec(type="text", title=data["title"], bullets=[data.get("subtitle", "")] if data.get("subtitle") else [])
    if slide_type == "bar_chart":
        return _bar_chart_spec(data)
    if slide_type == "comparison_table":
        return _comparison_spec(data)
    return _text_spec(data, slide_type)


def _bar_chart_spec(data: dict) -> SlideSpec:
    categories = data.get("categories") or []
    values = data.get("values") or []
    if not categories or not values:
        raise ValueError("bar_chart требует categories и values")
    series_names = data.get("series_names") or []
    return SlideSpec(
        type="chart",
        title=data["title"],
        chart={
            "kind": "column",
            "categories": categories,
            "series": [
                {"name": series_names[i] if i < len(series_names) else f"Ряд {i + 1}", "values": vals}
                for i, vals in enumerate(values)
            ],
        },
    )


def _comparison_spec(data: dict) -> SlideSpec:
    header = data.get("header") or []
    rows = data.get("rows") or []
    if not header or not rows:
        raise ValueError("comparison_table требует header и rows")
    if len(header) < 2:
        raise ValueError("comparison_table требует минимум два столбца")
    if any(len(row) != len(header) for row in rows):
        raise ValueError("Каждая строка comparison_table должна совпадать по длине с header")
    # Первые два столбца — «вариант A» и «вариант B», остальные — критерии.
    left = [row[0] for row in rows]
    right = [row[1] if len(row) > 1 else "" for row in rows]
    return SlideSpec(
        type="comparison",
        title=data["title"],
        comparison={
            "left_title": header[0],
            "left_items": left,
            "right_title": header[1],
            "right_items": right,
        },
    )


def _text_spec(data: dict, slide_type: str) -> SlideSpec:
    lines = [line.strip() for line in str(data.get("content", "")).split("\n") if line.strip()]
    if slide_type == "process":
        lines = [f"{i}. {line}" for i, line in enumerate(lines, 1)]
    if data.get("footer"):
        lines.append(f"Источник: {data['footer']}")
    return SlideSpec(type="text", title=data["title"], bullets=lines)
