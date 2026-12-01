"""Actual Home Assistant tests, isolated from the plain tests/ stub environment."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture(autouse=True)
def custom_integrations(enable_custom_integrations):
    """Allow this checkout's integration in the real HA test environment."""
    yield
