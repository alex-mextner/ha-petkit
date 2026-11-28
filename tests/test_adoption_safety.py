"""Adopting a credential requires state proof and never leaks it in debug logs."""

from __future__ import annotations

import logging
from unittest.mock import AsyncMock, MagicMock

import pytest

from custom_components.petkit_ble.ble_client import PetkitBleClient
from custom_components.petkit_ble.const import (
    CMD_AUTH_VERIFY,
    CMD_DEVICE_INIT,
    CMD_GET_DEVICE_INFO,
    CMD_GET_STATE,
    FRAME_TYPE_SEND,
)

SECRET = bytes.fromhex("0123456789abcdef")


@pytest.fixture
def adoption_client(monkeypatch: pytest.MonkeyPatch) -> PetkitBleClient:
    """Replace only the external transport and the protocol pacing delay."""
    monkeypatch.setattr("custom_components.petkit_ble.ble_client.AUTH_STEP_DELAY", 0)
    client = PetkitBleClient(MagicMock())
    client._connect = AsyncMock()
    client.disconnect = AsyncMock()
    return client


@pytest.mark.asyncio
@pytest.mark.parametrize("state", [None, b"", bytes(11)], ids=["missing", "empty", "truncated"])
async def test_ack_without_valid_state_cannot_adopt(adoption_client: PetkitBleClient, state: bytes | None) -> None:
    """A wrong credential that receives a success ACK must not be accepted."""
    replies = {CMD_GET_DEVICE_INFO: bytes.fromhex("0100000000000000"), CMD_AUTH_VERIFY: b"\x01", CMD_GET_STATE: state}
    adoption_client._send_and_wait = AsyncMock(side_effect=lambda cmd, *args: replies[cmd])
    with pytest.raises(RuntimeError, match="CMD 210"):
        await adoption_client.async_verify_secret(SECRET)
    adoption_client.disconnect.assert_awaited_once()


@pytest.mark.asyncio
async def test_valid_state_allows_read_only_adoption(
    adoption_client: PetkitBleClient, sample_generic_state_payload: bytes
) -> None:
    """Identity, verification, and a state read are the only permitted commands."""
    replies = {
        CMD_GET_DEVICE_INFO: bytes.fromhex("0100000000000000"),
        CMD_AUTH_VERIFY: b"\x01",
        CMD_GET_STATE: sample_generic_state_payload,
    }
    adoption_client._send_and_wait = AsyncMock(side_effect=lambda cmd, *args: replies[cmd])
    assert await adoption_client.async_verify_secret(SECRET) is True
    assert [call.args[0] for call in adoption_client._send_and_wait.call_args_list] == [213, 86, 210]
    adoption_client.disconnect.assert_awaited_once()


@pytest.mark.asyncio
async def test_explicit_rejection_never_reads_state(adoption_client: PetkitBleClient) -> None:
    replies = {CMD_GET_DEVICE_INFO: bytes.fromhex("0100000000000000"), CMD_AUTH_VERIFY: b"\x00"}
    adoption_client._send_and_wait = AsyncMock(side_effect=lambda cmd, *args: replies[cmd])
    assert await adoption_client.async_verify_secret(SECRET) is False
    assert [call.args[0] for call in adoption_client._send_and_wait.call_args_list] == [213, 86]
    adoption_client.disconnect.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("command", [CMD_AUTH_VERIFY, CMD_DEVICE_INIT])
async def test_sensitive_frames_are_redacted(command: int, caplog: pytest.LogCaptureFixture) -> None:
    """Outgoing, incoming, and malformed credential frames stay out of logs."""
    client = PetkitBleClient(MagicMock())
    client._client = MagicMock(write_gatt_char=AsyncMock())
    client._rx_queue.put_nowait(b"\xff" + SECRET)
    client._rx_queue.put_nowait(bytes([0xFA, 0xFC, 0xFD, command, 2, 0, 8, 0]) + SECRET + b"\xfb")
    with caplog.at_level(logging.DEBUG, logger="custom_components.petkit_ble.ble_client"):
        response = await client._send_and_wait(command, FRAME_TYPE_SEND, list(SECRET))
    assert response == SECRET
    assert SECRET.hex() not in caplog.text
    assert "redacted" in caplog.text.lower()


@pytest.mark.asyncio
async def test_noncredential_telemetry_remains_in_debug_log(caplog: pytest.LogCaptureFixture) -> None:
    client = PetkitBleClient(MagicMock())
    client._client = MagicMock(write_gatt_char=AsyncMock())
    client._rx_queue.put_nowait(bytes.fromhex("fafcfdd2020002000102fb"))
    with caplog.at_level(logging.DEBUG, logger="custom_components.petkit_ble.ble_client"):
        assert await client._send_and_wait(CMD_GET_STATE, FRAME_TYPE_SEND, []) == b"\x01\x02"
    assert "fafcfdd2020002000102fb" in caplog.text


@pytest.mark.asyncio
@pytest.mark.parametrize("size", [12, 25])
async def test_ctw3_adoption_requires_complete_model_state(adoption_client: PetkitBleClient, size: int) -> None:
    """A generic-length ACK response cannot establish valid Max 2 state."""
    from custom_components.petkit_ble.const import ALIAS_CTW3

    replies = {
        CMD_GET_DEVICE_INFO: bytes.fromhex("0100000000000000"),
        CMD_AUTH_VERIFY: b"\x01",
        CMD_GET_STATE: bytes(size),
    }
    adoption_client._send_and_wait = AsyncMock(side_effect=lambda cmd, *args: replies[cmd])
    with pytest.raises(RuntimeError, match="CMD 210"):
        await adoption_client.async_verify_secret(SECRET, ALIAS_CTW3)
    adoption_client.disconnect.assert_awaited_once()


@pytest.mark.asyncio
async def test_ctw3_adoption_accepts_valid_state(
    adoption_client: PetkitBleClient, sample_ctw3_state_payload: bytes
) -> None:
    from custom_components.petkit_ble.const import ALIAS_CTW3

    replies = {
        CMD_GET_DEVICE_INFO: bytes.fromhex("0100000000000000"),
        CMD_AUTH_VERIFY: b"\x01",
        CMD_GET_STATE: sample_ctw3_state_payload,
    }
    adoption_client._send_and_wait = AsyncMock(side_effect=lambda cmd, *args: replies[cmd])
    assert await adoption_client.async_verify_secret(SECRET, ALIAS_CTW3) is True
    assert [call.args[0] for call in adoption_client._send_and_wait.call_args_list] == [213, 86, 210]
    adoption_client.disconnect.assert_awaited_once()


@pytest.mark.asyncio
async def test_failed_auth_exception_redacts_response(adoption_client: PetkitBleClient) -> None:
    """A malformed auth response must not leak a credential via polling errors."""
    replies = {
        CMD_GET_DEVICE_INFO: bytes.fromhex("0100000000000000"),
        CMD_AUTH_VERIFY: b"\x00" + SECRET,
    }
    adoption_client._send_and_wait = AsyncMock(side_effect=lambda cmd, *args: replies[cmd])
    with pytest.raises(RuntimeError, match="Authentication failed") as error:
        await adoption_client._authenticate("CTW3", SECRET)
    assert SECRET.hex() not in str(error.value)
