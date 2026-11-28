"""A CTW3 poll requires a complete state reply, even if optional reads fail."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest

from custom_components.petkit_ble.ble_client import PetkitBleClient
from custom_components.petkit_ble.const import ALIAS_CTW3, ALIAS_W5, CMD_GET_STATE


@pytest.fixture
def poll_client() -> PetkitBleClient:
    """Keep polling/parsing real while replacing external BLE operations."""
    client = PetkitBleClient(MagicMock())
    client._client = MagicMock(read_gatt_char=AsyncMock(return_value=b""))
    client._connect = AsyncMock()
    client._authenticate = AsyncMock()
    client.disconnect = AsyncMock()
    return client


@pytest.mark.asyncio
@pytest.mark.parametrize("payload", [None, b"", bytes(25)], ids=["missing", "empty", "truncated"])
async def test_ctw3_poll_rejects_missing_or_short_state(poll_client: PetkitBleClient, payload: bytes | None) -> None:
    """An unread state must raise instead of returning available zero readings."""
    poll_client._send_and_wait = AsyncMock(
        side_effect=lambda cmd, *args, **kwargs: payload if cmd == CMD_GET_STATE else None
    )

    with pytest.raises(RuntimeError, match="CMD 210"):
        await poll_client.async_poll(ALIAS_CTW3)

    poll_client.disconnect.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("alias", "fixture_name", "expected_filter"),
    [(ALIAS_CTW3, "sample_ctw3_state_payload", 80), (ALIAS_W5, "sample_generic_state_payload", 60)],
)
async def test_valid_state_succeeds_when_optional_reads_time_out(
    poll_client: PetkitBleClient, request: pytest.FixtureRequest, alias: str, fixture_name: str, expected_filter: int
) -> None:
    """Accept the 26-byte CTW3 boundary and the shorter generic format."""
    payload = request.getfixturevalue(fixture_name)
    poll_client._send_and_wait = AsyncMock(
        side_effect=lambda cmd, *args, **kwargs: payload if cmd == CMD_GET_STATE else None
    )

    data = await poll_client.async_poll(alias)

    assert data.raw_state == payload
    assert data.power_status == 1
    assert data.filter_percent == expected_filter
    assert data.config_loaded is False
    poll_client.disconnect.assert_awaited_once()
