"""run_factory.py — точка входа для PipelineRunner.

Читает config.json, собирает презентацию через PresentationFactory
и сохраняет результат в result.json рядом с конфигом.

Запуск: python run_factory.py --config /path/to/config.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from core.config_manager import ConfigManager, TemplateContext
from core.factory import FactoryConfigError, PresentationFactory
from core.template_parser import TemplateError


def main() -> int:
    parser = argparse.ArgumentParser(description="Сборка презентации по JSON-конфигу")
    parser.add_argument("--config", required=True, help="Путь к config.json")
    args = parser.parse_args()

    config_path = Path(args.config)
    workspace = config_path.parent
    config = json.loads(config_path.read_text(encoding="utf-8"))
    config["template_path"] = str(workspace / config.get("template_path", "template.pptx"))

    result_payload: dict = {}
    try:
        config_manager = ConfigManager()
        context = TemplateContext(config_manager.get_company_config())
        factory = PresentationFactory(context, config_manager=config_manager)
        result = factory.build_presentation(config)
        result_payload = {
            "ok": True,
            "pptx_path": result.pptx_path,
            "pdf_path": result.pdf_path,
            "slide_count": result.slide_count,
            "status": result.status,
            "warnings": result.warnings,
        }
    except (FactoryConfigError, TemplateError) as exc:
        result_payload = {"ok": False, "error": str(exc)}

    (workspace / "result.json").write_text(
        json.dumps(result_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return 0 if result_payload.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
