"""Locations shared by backend readers and the web server."""

from pathlib import Path

_source_parent = Path(__file__).resolve().parent.parent
PROJECT_ROOT = _source_parent.parent if _source_parent.name == 'backend' else Path.cwd()
