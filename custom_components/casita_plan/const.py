"""Constants for Casita Plan."""
DOMAIN = "casita_plan"
PLAN_DIR = "casita_plan"                 # under the HA config dir
PLAN_FILE = "plan.yaml"
STATIC_URL = "/casita_plan_static"       # the JS bundle (public, like any custom card)
ASSET_URL = "/api/casita_plan/asset"     # plan assets (auth required; the card uses signed paths)
PANEL_URL = "casita-plan"
PANEL_ELEMENT = "casita-plan-panel"
SIGNAL_TRACKS = f"{DOMAIN}_tracks"
SIGNAL_OCCUPANCY = f"{DOMAIN}_occupancy"
SIGNAL_PLAN = f"{DOMAIN}_plan"
SIGNAL_EVENT = f"{DOMAIN}_event"
FRAME_EVENT = "esphome.casita_plan_frame"     # fired by the radar nodes (see esphome/packages)
EVENT_TRANSITION = "casita_plan_transition"   # fired by the integration: room changes, zone enter/leave, new/lost tracks
