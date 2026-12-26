"""Smoke-test production Caddy routing locally or against a built Docker image.

Local: CADDY_BINARY=/path/to/caddy python web/tests/production_server.py
CI: python web/tests/production_server.py --image studio-suite-web:test
Uses an isolated fake upstream; no real identities, providers or database.
"""

import argparse
import contextlib
import http.client
import json
import os
import re
import socket
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# request_body max_size 11MB in web/Caddyfile.
BODY_LIMIT = 11_000_000


class Upstream(BaseHTTPRequestHandler):
    def body_chunks(self):
        """Yield the request body; raise if it ends before its declared end."""
        def exactly(size):
            while size:
                data = self.rfile.read(min(size, 65536))
                if not data:
                    raise ConnectionError("Request body was cut short")
                size -= len(data)
                yield data

        if self.headers.get("Transfer-Encoding") != "chunked":
            yield from exactly(int(self.headers.get("Content-Length", 0)))
            return
        while size := int(self.rfile.readline(), 16):
            yield from exactly(size)
            self.rfile.readline()
        self.rfile.readline()

    def do_GET(self):
        status = 503 if self.path == "/api/unavailable" else 200
        body = json.dumps({
            "path": self.path,
            "cookie": self.headers.get("Cookie"),
            "origin": self.headers.get("Origin"),
            "csrf": self.headers.get("X-CSRF-Token"),
            "forwarded": self.headers.get("X-Forwarded-For"),
        }).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Set-Cookie", "probe=value; HttpOnly; Secure; SameSite=Lax; Path=/")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        # Record the arrival before reading, so a partly forwarded body shows too.
        arrival = {"path": self.path, "bytes": 0, "complete": False,
                   "finished": threading.Event()}
        self.server.arrivals.append(arrival)
        try:
            for chunk in self.body_chunks():
                arrival["bytes"] += len(chunk)
            arrival["complete"] = True
        except (OSError, ValueError):
            return
        finally:
            arrival["finished"].set()
        self.do_GET()

    def log_message(self, *args):
        pass


def send_body(sock, body, chunked):
    try:
        for part in [body] if isinstance(body, bytes) else body:
            sock.sendall(b"%x\r\n%s\r\n" % (len(part), part) if chunked else part)
        if chunked:
            sock.sendall(b"0\r\n\r\n")
    except OSError:
        pass  # The server answered and closed before taking the whole body.


def request(port, path, method="GET", headers=None, source="127.0.0.1", body=None):
    """Send one request. A list of byte strings as the body is sent chunked."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10, source_address=(source, 0))
    sender = sock = None
    try:
        if body is None:
            conn.request(method, path, headers=headers or {})
        else:
            chunked = not isinstance(body, bytes)
            conn.putrequest(method, path)
            for name, value in (headers or {}).items():
                conn.putheader(name, value)
            if chunked:
                conn.putheader("Transfer-Encoding", "chunked")
            else:
                conn.putheader("Content-Length", str(len(body)))
            conn.endheaders()
            # Send while reading: an early answer would be lost if the reply
            # were only read after a send that the server has stopped taking.
            sock = conn.sock
            sender = threading.Thread(target=send_body, args=(sock, body, chunked))
            sender.start()
        response = conn.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        if sender:
            with contextlib.suppress(OSError):
                sock.shutdown(socket.SHUT_RDWR)
            sender.join()
        conn.close()


def assert_protected(headers, path):
    assert headers.get("Strict-Transport-Security") == "max-age=31536000", path
    assert headers.get("X-Frame-Options") == "DENY", path
    csp = headers.get("Content-Security-Policy", "")
    directives = dict(part.strip().split(" ", 1) for part in csp.split(";") if part.strip())
    assert directives.get("frame-ancestors") == "'none'", path
    assert directives.get("script-src") == "'self'", path


def check_body_limit(port, arrivals):
    def arrived(path):
        found = [item for item in arrivals if item["path"] == path]
        for item in found:
            assert item["finished"].wait(10), path
        return [(item["bytes"], item["complete"]) for item in found]

    # A 10 MiB document plus its multipart wrapping must still get through.
    for size in [10_600_000, BODY_LIMIT]:
        path = f"/api/upload-{size}"
        assert request(port, path, "POST", body=b"0" * size)[0] == 200, size
        assert arrived(path) == [(size, True)], size
    # A declared length over the limit is refused before the API hears of it.
    for size in [BODY_LIMIT + 1, 12 * 1024 * 1024]:
        path = f"/api/too-large-{size}"
        status, headers, _ = request(port, path, "POST", body=b"0" * size)
        assert status == 413, (size, status)
        assert_protected(headers, path)
        assert arrived(path) == [], arrived(path)
    # A chunked body declares no length, so it is cut off as it streams: the
    # API may see the start of it, but never a complete request.
    path = "/api/too-large-chunked"
    status, _, _ = request(port, path, "POST", body=[b"0" * (1024 * 1024)] * 12)
    assert status == 413, status
    seen = arrived(path)
    assert all(size <= BODY_LIMIT and not complete for size, complete in seen), seen
    print(f"Chunked body over the limit: 413, upstream saw (bytes, complete) {seen}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--image")
    args = parser.parse_args()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
    upstream.arrivals = []
    threading.Thread(target=upstream.serve_forever, daemon=True).start()
    # 127.0.0.2 stands in for a trusted edge; 127.0.0.1 is an untrusted visitor.
    # Linux routes all of 127/8 to loopback; macOS needs: sudo ifconfig lo0 alias 127.0.0.2
    env = {**os.environ, "PORT": str(port),
           "TRUSTED_PROXY_RANGES": "10.0.0.0/8 127.0.0.2/32",
           "API_UPSTREAM": f"http://127.0.0.1:{upstream.server_port}"}
    name = f"studio-production-smoke-{os.getpid()}"
    try:
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "Caddyfile"
            config.write_text((ROOT / "web/Caddyfile").read_text().replace(
                "root * /srv", f"root * {ROOT / 'web/build'}"))
            if args.image:
                command = ["docker", "run", "--rm", "--name", name, "--network", "host",
                           "-e", "PORT", "-e", "API_UPSTREAM",
                           "-e", "TRUSTED_PROXY_RANGES", args.image]
            else:
                command = [os.environ.get("CADDY_BINARY", "caddy"), "run",
                           "--config", str(config), "--adapter", "caddyfile"]
            with tempfile.TemporaryFile(mode="w+") as log:
                process = subprocess.Popen(command, env=env, stdout=log, stderr=log)
                try:
                    for _ in range(100):
                        try:
                            if request(port, "/healthz")[0] == 200:
                                break
                        except OSError:
                            pass
                        if process.poll() is not None:
                            raise RuntimeError("Production server exited during startup")
                        time.sleep(0.1)
                    else:
                        raise RuntimeError("Production server did not become healthy")
                    for path in ["/", "/studio/home", "/studio/enquiries/example"]:
                        status, headers, body = request(port, path)
                        assert status == 200 and b'<div id="root">' in body, path
                        assert headers.get("Cache-Control") == "no-cache"
                        assert_protected(headers, path)
                    assert request(port, "/assets/missing.js")[0] == 404
                    # Staff sign in to the app, which is served under /app.
                    status, headers, body = request(port, "/studio")
                    assert (status, headers.get("Location")) == (302, "/app/dashboard")
                    for path in ["/app", "/app/", "/app/dashboard", "/app/kids/register"]:
                        status, headers, body = request(port, path)
                        assert status == 200 and b"/app/_expo/static/js/web/" in body, path
                        assert headers.get("Cache-Control") == "no-cache"
                        assert_protected(headers, path)
                    script = re.search(rb'src="(/app/_expo/[^"]+)"', body).group(1).decode()
                    status, headers, body = request(port, script)
                    assert status == 200 and "javascript" in headers["Content-Type"], script
                    assert request(port, "/app/_expo/missing.js")[0] == 404
                    assert request(port, "/app/assets/missing.png")[0] == 404
                    assert request(port, "/brand/lens-dark.png")[0] == 200
                    status, headers, body = request(port, "/api/auth/session?probe=1", "POST", {
                        "Cookie": "probe=value", "Origin": "https://studio.example.com",
                        "X-CSRF-Token": "test-csrf",
                    })
                    assert status == 200
                    assert json.loads(body) == {
                        "path": "/api/auth/session?probe=1", "cookie": "probe=value",
                        "origin": "https://studio.example.com", "csrf": "test-csrf",
                        "forwarded": "127.0.0.1",
                    }
                    assert "HttpOnly; Secure; SameSite=Lax" in headers["Set-Cookie"]
                    assert headers["Cache-Control"] == "no-store"
                    assert_protected(headers, "/api/auth/session")
                    assert request(port, "/api/unavailable")[0] == 503
                    for source, expected in [("127.0.0.1", "127.0.0.1"),
                                             ("127.0.0.2", "6.6.6.6, 127.0.0.2")]:
                        body = request(port, "/api/client-address", headers={
                            "X-Forwarded-For": "6.6.6.6"}, source=source)[2]
                        assert json.loads(body)["forwarded"] == expected, source
                    check_body_limit(port, upstream.arrivals)
                    print("Production routing smoke test passed")
                except Exception:
                    log.seek(0)
                    print(log.read())
                    raise
                finally:
                    if args.image:
                        subprocess.run(["docker", "stop", name], capture_output=True, check=False)
                    else:
                        process.terminate()
                    process.wait(timeout=15)
    finally:
        upstream.shutdown()
        upstream.server_close()


if __name__ == "__main__":
    main()
