# Development

## Setup

```sh
git clone https://github.com/abhood/casita-plan && cd casita-plan
python -m venv .venv && . .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cd frontend && npm ci && cd ..
```

Python 3.12+ and Node 20+ (CI uses Python 3.13 and Node 22).

## Where things live

| Change | Edit | Then |
|---|---|---|
| Model, validation, geometry, tracker | `planlib/` | `python tools/sync_core.py` (copies them into the integration) |
| Integration runtime (entities, websocket, store) | `custom_components/casita_plan/*.py` | restart HA |
| Panel, card, editor, widgets, fixtures | `frontend/src/*.ts` | `cd frontend && npm run build` (writes `custom_components/casita_plan/www/casita-plan.js`) |
| Demo house | `examples/demo-house/build.py` | `python examples/demo-house/build.py` (also refreshes `frontend/harness/plan.json`) |
| Radar firmware | `esphome/packages/ld2450-xiao-c6.yaml` | `esphome config` on a node file |
| Enclosure | `hardware/enclosure/radar_enclosure.scad` | re-export the STLs and renders you changed |

**Commit the built bundle.** HACS installs straight from the repository, so `www/casita-plan.js` must match
`frontend/src`. CI rebuilds it and fails if it differs. Likewise the integration's `core/` must match `planlib/`, and the
demo plan must match its build script.

## Checks

```sh
pytest -q                                    # model, DSL, tracker, replay, vendored-core check
cd frontend && npm run typecheck             # tsc --noEmit
cd frontend && npm run smoke                 # Playwright: panel, editor and card render without errors
```

CI (`.github/workflows/`) also runs:

- **integration tests** (`tests/integration/`) against a real Home Assistant, with
  `pytest-homeassistant-custom-component`: entities, frame events to occupancy, services, websocket tools and
  diagnostics. They need Linux and the Python version Home Assistant requires. Locally, run them in WSL or the
  devcontainer:
  `pip install pytest-homeassistant-custom-component home-assistant-frontend && pytest tests/integration -o asyncio_mode=auto`.
  Without that package installed, plain `pytest` skips them.
- **hassfest** and the **HACS** validation action.

To tune the tracker against real data, record frames in the panel (Radar tools → Record) and replay them with
`tools/replay.py`; see [tracking.md](tracking.md#recording-and-replay).

## The dev harness (frontend without Home Assistant)

`frontend/harness/index.html` loads the built bundle against a mocked `hass` object: the demo plan, made-up entity
states, and two simulated people walking about.

```sh
cd frontend && npm run watch      # rebuilds on save
# in another terminal, from the repository root:
python -m http.server 8765
```

Open <http://localhost:8765/frontend/harness/index.html>. Query flags:

| Flag | Effect |
|---|---|
| `?el=casita-plan-card&region=living` | the card instead of the panel |
| `?edit=1&sel=radar_living` | open the editor with an item selected |
| `?tap=<id>` | open a widget's detail card |
| `?w=800&h=600` | fixed size |
| `?dimoff`, `?unlocked` | alternative states |
| `?side=radar` / `settings` / `lights` | open a side panel |
| `?tool=measure` / `add-opening` / `auto-room` …, `?multi=a,b` | start with a tool or a multi-selection |
| `?cal=radar_living` | open the calibration wizard |
| `?layers=heatmap,analysis` | turn extra layers on |
| `?empty`, `?metric`, `?learn` | an empty plan (onboarding), metric display, learn mode running |
| `?others` | adds a held person (on the couch), a vacuum and a pet to the mock tracks |
| `?catalog` | one of everything in the design library (lights, fans, cameras, openings closed and open, furniture, widgets); add `&layers=labels` for names |
| `?el=casita-plan-card&catalog&region=devices&x=0,22` | zoom the card onto the catalogue's device widgets |
| `?tap=media:living_tv_player`, `?leak` | open a widget's card; the demo's leak sensor in alarm |

The README screenshots come from this harness, rendered with headless Chrome or Edge:

```sh
msedge --headless=new --window-size=1400,1000 --virtual-time-budget=4000 \
  --screenshot=docs/images/panel.png "http://127.0.0.1:8765/frontend/harness/index.html"
```

## Trying it in a real Home Assistant

Use a test instance, or the [devcontainer](https://developers.home-assistant.io/docs/development_environment), or your
own if you're brave:

```sh
python tools/deploy.py component --config /path/to/ha/config      # sync core, build, copy the integration
```

Restart Home Assistant after Python changes. Frontend-only changes need just a browser refresh.

## Releasing

1. Update `CHANGELOG.md`, and bump `version` in `custom_components/casita_plan/manifest.json` (and in
   `frontend/package.json`).
2. Make sure CI is green: bundle built, core synced, demo plan rebuilt.
3. Tag `vX.Y.Z` and create a GitHub release with the changelog section. HACS offers releases to users.

## Code style

- Python: type hints, `from __future__ import annotations`, 140-column lines (see `pyproject.toml`).
- TypeScript: strict mode; Lit elements; plan coordinates in feet everywhere. Convert to pixels only in the view.
- Keep `planlib` free of Home Assistant imports. It must run standalone and in tests.

## Translations

The panel and card take their language from the Home Assistant user profile. Strings are keyed by their English text in
[`frontend/src/i18n.ts`](../frontend/src/i18n.ts), so anything untranslated falls back to English. Spanish and German
cover the toolbar, tools, layers, multi-select and onboarding. To add a language, copy a table, translate the values,
register it in `TABLES`, and check it in the harness with `?lang=<code>`. The integration's own strings (config flow,
services) are in `custom_components/casita_plan/translations/`.
