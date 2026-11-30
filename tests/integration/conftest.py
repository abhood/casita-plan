"""Integration tests against a real Home Assistant core (pytest-homeassistant-custom-component).

Home Assistant only runs on Linux / macOS; CI runs these (see .github/workflows/ci.yml)."""
import pytest

pytest_plugins = ["pytest_homeassistant_custom_component"]


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield
