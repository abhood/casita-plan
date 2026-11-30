"""Casita Plan: live floor plan + multi-radar people tracking."""
from __future__ import annotations

import logging
from datetime import timedelta
from pathlib import Path

from aiohttp import web

from homeassistant.components import panel_custom
from homeassistant.components.frontend import add_extra_js_url, async_remove_panel, remove_extra_js_url
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.http import KEY_HASS

from . import services, websocket
from .const import ASSET_URL, DOMAIN, PANEL_ELEMENT, PANEL_URL, SIGNAL_PLAN, STATIC_URL
from .engine import PlanEngine
from .store import PlanStore

_LOGGER = logging.getLogger(__name__)
PLATFORMS = [Platform.BINARY_SENSOR, Platform.SENSOR, Platform.EVENT]
WWW = Path(__file__).parent / "www"


def _bundle_version() -> str:
    js = WWW / "casita-plan.js"
    return str(int(js.stat().st_mtime)) if js.exists() else "0"


class AssetView(HomeAssistantView):
    """Plan images (base.svg, photos). Auth required; the card loads them through signed paths."""
    url = ASSET_URL + "/{name}"
    name = "api:casita_plan:asset"
    requires_auth = True

    async def get(self, request: web.Request, name: str) -> web.StreamResponse:
        hass = request.app[KEY_HASS]
        data = hass.data.get(DOMAIN)
        if not data:
            return web.Response(status=404)
        path = await hass.async_add_executor_job(data["store"].asset_path, name)
        if path is None:
            return web.Response(status=404)
        return web.FileResponse(path, headers={"Cache-Control": "private, max-age=300"})


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    store = PlanStore(hass)
    await store.async_load()
    engine = PlanEngine(hass)
    hass.data[DOMAIN] = {"store": store, "engine": engine, "entry": entry}

    if not hass.data.get(f"{DOMAIN}_http"):
        await hass.http.async_register_static_paths([StaticPathConfig(STATIC_URL, str(WWW), False)])
        hass.http.register_view(AssetView())
        websocket.async_register(hass)
        services.async_register(hass)
        hass.data[f"{DOMAIN}_http"] = True

    ver = await hass.async_add_executor_job(_bundle_version)
    module_url = f"{STATIC_URL}/casita-plan.js?v={ver}"
    add_extra_js_url(hass, module_url)          # makes custom:casita-plan-card available on every dashboard
    hass.data[DOMAIN]["module_url"] = module_url
    await panel_custom.async_register_panel(
        hass, webcomponent_name=PANEL_ELEMENT, frontend_url_path=PANEL_URL, module_url=module_url,
        sidebar_title="Casita Plan", sidebar_icon="mdi:floor-plan", require_admin=False, config={}, embed_iframe=False)

    engine.async_configure(store.doc)

    @callback
    def _plan_changed(doc):
        engine.async_configure(doc)
        if _entity_keys(doc) != hass.data[DOMAIN].get("entity_keys"):
            hass.config_entries.async_schedule_reload(entry.entry_id)

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_PLAN, _plan_changed))

    async def _poll_file(_now):
        try:
            await store.async_reload_if_changed()      # plan.yaml edited on disk
        except ValueError as err:
            _LOGGER.error("plan.yaml on disk is invalid, keeping the loaded plan: %s", err)

    entry.async_on_unload(async_track_time_interval(hass, _poll_file, timedelta(seconds=30)))
    hass.data[DOMAIN]["entity_keys"] = _entity_keys(store.doc)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


def _entity_keys(doc: dict) -> tuple:
    from .entities_spec import entity_keys
    return entity_keys(doc)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    data = hass.data.get(DOMAIN)
    if data:
        data["engine"].async_stop()
        if data.get("module_url"):
            remove_extra_js_url(hass, data["module_url"])
    async_remove_panel(hass, PANEL_URL)
    hass.data.pop(DOMAIN, None)
    return ok
