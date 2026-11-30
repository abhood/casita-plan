import importlib.util

# tests/integration needs a real Home Assistant (Linux, Python 3.14, pytest-homeassistant-custom-component)
collect_ignore = [] if importlib.util.find_spec("pytest_homeassistant_custom_component") else ["integration"]
