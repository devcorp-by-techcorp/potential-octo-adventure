"""Serve Railway health checks and private traffic on one dual-stack socket."""

import ipaddress
import os
import socket

import uvicorn


def create_listener(port: int) -> socket.socket:
    """Accept IPv4 and IPv6 explicitly; asyncio's host='::' is IPv6-only."""
    return socket.create_server(
        ("::", port), family=socket.AF_INET6, dualstack_ipv6=True
    )


def trusted_proxies() -> list[str]:
    """Read FORWARDED_ALLOW_IPS, refusing anything that would widen or silently drop trust.

    The dual-stack socket reports an IPv4 peer as ::ffff:a.b.c.d, which Uvicorn does not
    match against IPv4 entries, so each one is also trusted in its IPv4-mapped form.
    """
    configured = os.environ.get("FORWARDED_ALLOW_IPS", "")
    trusted = []
    for entry in filter(None, (part.strip() for part in configured.split(","))):
        try:
            network = ipaddress.ip_network(entry)
        except ValueError:
            raise RuntimeError(
                f"FORWARDED_ALLOW_IPS: {entry!r} is not an IP address or network"
            ) from None
        mapped_ipv4 = ipaddress.ip_network("::ffff:0:0/96")
        if network.prefixlen == 0 or (network.version == 6 and mapped_ipv4.subnet_of(network)):
            raise RuntimeError(f"FORWARDED_ALLOW_IPS: {entry!r} would trust every sender")
        trusted.append(str(network))
        if network.version == 4:
            trusted.append(f"::ffff:{network.network_address}/{96 + network.prefixlen}")
    return trusted or ["127.0.0.1", "::1"]


def build_config(port: int) -> uvicorn.Config:
    return uvicorn.Config(
        "server:app", host="::", port=port, forwarded_allow_ips=trusted_proxies()
    )


def main():
    port = int(os.environ.get("PORT", "8000"))
    config = build_config(port)
    with create_listener(port) as listener:
        uvicorn.Server(config).run(sockets=[listener])


if __name__ == "__main__":
    main()
