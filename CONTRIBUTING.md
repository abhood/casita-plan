# Contributing

Thanks for helping. Bug reports, plan files that break things, enclosure improvements and pull requests are all
welcome.

## Before you open a pull request

- Read [docs/development.md](docs/development.md) for setup and the dev harness.
- `pytest -q` and `cd frontend && npm run typecheck` pass.
- If you changed `planlib/`: run `python tools/sync_core.py`.
- If you changed `frontend/src/`: run `npm run build` and commit `custom_components/casita_plan/www/casita-plan.js`.
- If you changed the demo house: run `python examples/demo-house/build.py` and commit the outputs.
- Update the docs if behaviour or the plan format changed, and add a line to `CHANGELOG.md` under *Unreleased*.

## Privacy

Plans describe real homes. **Do not commit your own `plan.yaml`, background images, ESPHome node files or
`secrets.yaml`.** The `.gitignore` keeps `plan/` and `esphome/*.yaml` out of git. When you attach a plan to an issue,
trim it to the relevant items first.

## Licensing of contributions

By contributing, you agree that your contribution is licensed under this repository's licenses: MIT for software,
CERN-OHL-P-2.0 for the enclosure design in `hardware/`, and CC BY 4.0 for documentation. See [README](README.md#license).
