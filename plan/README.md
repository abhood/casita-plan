# Your plan goes here

Put your own house's `plan.yaml` (and any background image) in this folder. Git ignores everything here except this
README, so your floor plan never ends up in a commit by accident.

- `python tools/deploy.py pull --config <HA config>` copies the plan Home Assistant is using into `plan/plan.yaml`.
- `python tools/deploy.py plan --config <HA config>` sends it back.
- `python tools/preview.py plan/plan.yaml` draws it to `preview.png`.

See [docs/python-authoring.md](../docs/python-authoring.md).
