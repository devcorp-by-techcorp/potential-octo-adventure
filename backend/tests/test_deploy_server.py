"""Real socket coverage for Railway health checks, private traffic and proxy trust."""

import asyncio
import contextlib
import ipaddress
import socket
import threading
import time

import httpx
import pytest
import uvicorn

from deploy_server import build_config, create_listener


async def echo_client(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": scope["client"][0].encode()})


@contextlib.contextmanager
def served():
    """Run build_config() for real, with an app that reports request.client.host."""
    config = build_config(0)
    config.app, config.lifespan = echo_client, "off"
    server = uvicorn.Server(config)
    # Production is dual-stack; fall back to IPv4 where the machine has no IPv6.
    listener = (create_listener(0) if socket.has_dualstack_ipv6()
                else socket.create_server(("127.0.0.1", 0)))
    with listener:
        url = f"http://127.0.0.1:{listener.getsockname()[1]}"
        thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]})
        thread.start()
        try:
            deadline = time.monotonic() + 5
            while not server.started:
                assert thread.is_alive() and time.monotonic() < deadline, "server did not start"
                time.sleep(0.01)
            yield lambda forwarded: unmapped(httpx.get(
                url, headers={"X-Forwarded-For": forwarded}, trust_env=False, timeout=5).text)
        finally:
            server.should_exit = True
            thread.join(timeout=5)


def unmapped(host):
    address = ipaddress.ip_address(host)
    return str(getattr(address, "ipv4_mapped", None) or address)


def resolved(peer, forwarded="203.0.113.9"):
    """The client the app sees for a connection from `peer`, wrapped as Uvicorn wraps it."""
    seen = []

    async def app(scope, receive, send):
        seen.append(scope["client"][0])

    config = build_config(0)
    config.app = app
    config.load()
    scope = {"type": "http", "client": (peer, 40000), "scheme": "http",
             "headers": [(b"x-forwarded-for", forwarded.encode())]}
    asyncio.run(config.loaded_app(scope, None, None))
    return seen[0]


def test_trusted_proxy_reveals_the_visitor_and_ignores_forged_entries(monkeypatch):
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "127.0.0.0/8")
    with served() as seen:
        assert seen("6.6.6.6, 203.0.113.9, 127.0.0.1") == "203.0.113.9"


def test_untrusted_sender_cannot_set_its_address(monkeypatch):
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "10.0.0.0/8")
    with served() as seen:
        assert seen("203.0.113.9") == "127.0.0.1"


@pytest.mark.parametrize("trusted", ["10.0.0.0/8", "10.0.0.5", " 192.0.2.1, 10.0.0.0/8, "])
def test_trust_covers_ipv4_peers_on_the_dual_stack_socket(monkeypatch, trusted):
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", trusted)
    assert resolved("10.0.0.5") == "203.0.113.9"
    assert resolved("::ffff:10.0.0.5") == "203.0.113.9"
    assert resolved("::ffff:198.51.100.7") == "::ffff:198.51.100.7"


def test_ipv6_proxy_networks_are_trusted(monkeypatch):
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "2001:db8:1::/48")
    assert resolved("2001:db8:1::5") == "203.0.113.9"
    assert resolved("2001:db8:2::5") == "2001:db8:2::5"


@pytest.mark.parametrize("value", [None, "", "  "])
def test_only_loopback_is_trusted_by_default(monkeypatch, value):
    if value is None:
        monkeypatch.delenv("FORWARDED_ALLOW_IPS", raising=False)
    else:
        monkeypatch.setenv("FORWARDED_ALLOW_IPS", value)
    assert build_config(0).forwarded_allow_ips == ["127.0.0.1", "::1"]
    assert resolved("127.0.0.1") == resolved("::1") == "203.0.113.9"
    assert resolved("10.0.0.5") == "10.0.0.5"


@pytest.mark.parametrize("value", [
    "*", "10.0.0.0/8,*", "0.0.0.0/0", "::/0", "10.0.0.0/0", "::ffff:0.0.0.0/96",
    "proxy.internal", "10.0.0.5/8", "10.0.0.0/33", "10.0.0.0/8 192.0.2.1", "127.0.0.1:80",
])
def test_unsafe_or_malformed_trust_is_refused(monkeypatch, value):
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", value)
    with pytest.raises(RuntimeError, match="FORWARDED_ALLOW_IPS"):
        build_config(8000)


@pytest.mark.skipif(not socket.has_dualstack_ipv6(), reason="IPv6 unavailable")
@pytest.mark.parametrize("host", ["127.0.0.1", "::1"])
def test_listener_accepts_both_address_families(host):
    with create_listener(0) as listener:
        listener.settimeout(2)
        port = listener.getsockname()[1]
        with socket.create_connection((host, port), timeout=2) as client:
            connection, _ = listener.accept()
            with connection:
                client.sendall(b"network probe")
                assert connection.recv(32) == b"network probe"
