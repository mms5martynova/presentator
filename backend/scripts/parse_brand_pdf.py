"""CLI для разбора PDF-брендбука и генерации монохромных ассетов."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.brand_parser import generate_monochrome_assets, parse_brand_pdf, save_profile


def main() -> int:
    parser = argparse.ArgumentParser(description="Разбор PDF-брендбука")
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--assets-dir", type=Path, default=Path("assets/extracted"))
    parser.add_argument("--output", type=Path, default=Path("brand_profile.json"))
    args = parser.parse_args()

    profile = parse_brand_pdf(args.pdf, args.assets_dir)
    profile.assets.update({
        key: value
        for key, value in generate_monochrome_assets(args.assets_dir).items()
    })
    save_profile(profile, args.output)
    print(f"Готово: {args.output}")
    print(f"Страниц: {profile.pages}; шрифтов: {len(profile.fonts['detected'])}; цветов: {sum(map(len, profile.palette.values()))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
