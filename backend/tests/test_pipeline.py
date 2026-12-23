"""Тесты PipelineRunner и run_factory.py (subprocess-пайплайн)."""

import json
import subprocess
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from core.pipeline_runner import PipelineError, PipelineRunner

SCRIPT = BACKEND_ROOT / "core" / "scripts" / "run_factory.py"


def _make_template(workspace: Path) -> str:
    from pptx import Presentation

    prs = Presentation()
    path = workspace / "template.pptx"
    prs.save(str(path))
    return "template.pptx"


def test_pipeline_run_success(tmp_path):
    runner = PipelineRunner(workspace_root=str(tmp_path / "workspaces"))
    config = {
        "template_path": _make_template(runner.create_workspace("task-1")),
        "slides": [{"layout": "title slide", "data": {"title": "Отчёт"}}],
    }
    result = runner.run("task-1", config, script=str(SCRIPT))
    assert result.returncode == 0
    assert result.artifacts["ok"] is True
    assert result.artifacts["slide_count"] == 1
    assert Path(result.artifacts["pptx_path"]).exists()


def test_pipeline_run_invalid_config(tmp_path):
    runner = PipelineRunner(workspace_root=str(tmp_path / "workspaces"))
    runner.create_workspace("task-2")
    try:
        runner.run("task-2", {"slides": []}, script=str(SCRIPT))
        raise AssertionError("expected PipelineError")
    except PipelineError:
        pass
    result_path = tmp_path / "workspaces" / "task-2" / "result.json"
    payload = json.loads(result_path.read_text(encoding="utf-8"))
    assert payload["ok"] is False


def test_pipeline_missing_script(tmp_path):
    runner = PipelineRunner(workspace_root=str(tmp_path / "workspaces"))
    try:
        runner.run("task-3", {"template_path": "x.pptx", "slides": []}, script="nope.py")
        raise AssertionError("expected PipelineError")
    except PipelineError:
        pass


def test_workspace_cleanup(tmp_path):
    runner = PipelineRunner(workspace_root=str(tmp_path / "workspaces"))
    runner.create_workspace("task-4")
    assert (tmp_path / "workspaces" / "task-4").exists()
    runner.clean_workspace("task-4")
    assert not (tmp_path / "workspaces" / "task-4").exists()
