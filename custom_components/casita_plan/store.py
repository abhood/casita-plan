"""Plan file storage: /config/casita_plan/plan.yaml with optimistic concurrency (revision)."""
from __future__ import annotations

import asyncio
import shutil
import time
from pathlib import Path
from typing import Any

import yaml

from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import async_dispatcher_send

from .const import PLAN_DIR, PLAN_FILE, SIGNAL_PLAN
from .core.model import Plan, validate

KEEP_BACKUPS = 20


class RevisionConflict(Exception):
    def __init__(self, current: int):
        super().__init__(f"plan changed on the server (now revision {current})")
        self.current = current


class PlanStore:
    def __init__(self, hass: HomeAssistant):
        self.hass = hass
        self.dir = Path(hass.config.path(PLAN_DIR))
        self.path = self.dir / PLAN_FILE
        self.doc: dict[str, Any] = {}
        self._lock = asyncio.Lock()
        self._mtime = 0.0

    # ------------------------------------------------------------------ io (executor)
    def _load_sync(self) -> dict:
        self.dir.mkdir(parents=True, exist_ok=True)
        (self.dir / "assets").mkdir(exist_ok=True)
        if not self.path.exists():
            self.path.write_text(Plan.new().dumps(), encoding="utf-8")
        doc = yaml.safe_load(self.path.read_text(encoding="utf-8"))
        self._mtime = self.path.stat().st_mtime
        return doc

    def _save_sync(self, doc: dict) -> None:
        bdir = self.dir / "backups"
        bdir.mkdir(exist_ok=True)
        if self.path.exists():
            shutil.copy2(self.path, bdir / f"plan.{int(time.time())}.r{self.doc.get('revision', 0)}.yaml")
            for old in sorted(bdir.glob("plan.*.yaml"))[:-KEEP_BACKUPS]:
                old.unlink(missing_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(Plan(doc).dumps(), encoding="utf-8")
        tmp.replace(self.path)
        self._mtime = self.path.stat().st_mtime

    async def async_load(self) -> dict:
        doc = await self.hass.async_add_executor_job(self._load_sync)
        errs = validate(doc)
        if errs:
            raise ValueError("invalid plan.yaml: " + "; ".join(errs[:10]))
        self.doc = doc
        return doc

    async def async_reload_if_changed(self) -> bool:
        """Pick up a plan.yaml changed on disk (an editor, tools/deploy.py, a git pull)."""
        def _mtime():
            return self.path.stat().st_mtime if self.path.exists() else 0.0
        if await self.hass.async_add_executor_job(_mtime) != self._mtime:
            await self.async_load()
            async_dispatcher_send(self.hass, SIGNAL_PLAN, self.doc)
            return True
        return False

    async def async_save(self, doc: dict, base_revision: int) -> dict:
        async with self._lock:
            await self.async_reload_if_changed()
            current = int(self.doc.get("revision", 0))
            if base_revision != current:
                raise RevisionConflict(current)
            errs = validate({**doc, "revision": current + 1})
            if errs:
                raise ValueError("; ".join(errs[:10]))
            doc = {**doc, "revision": current + 1}
            await self.hass.async_add_executor_job(self._save_sync, doc)
            self.doc = doc
        async_dispatcher_send(self.hass, SIGNAL_PLAN, self.doc)
        return doc

    def asset_path(self, name: str) -> Path | None:
        """Resolve an asset name safely inside the plan dir (no traversal)."""
        if not name or "/" in name or "\\" in name or name.startswith("."):
            return None
        for base in (self.dir, self.dir / "assets"):
            p = (base / name).resolve()
            if p.parent == base.resolve() and p.is_file():
                return p
        return None
