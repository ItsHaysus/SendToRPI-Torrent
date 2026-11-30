#!/usr/bin/env python3
import http.cookiejar
import json
import logging
import os
import re
import sys
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlencode, urlparse
from urllib.request import HTTPCookieProcessor, Request, build_opener
from urllib.error import HTTPError, URLError

CONFIG_PATH = os.environ.get("RECEIVER_CONFIG", "/etc/send-to-rpi/config.json")
LOG = logging.getLogger("send-to-rpi")
BTIH = re.compile(r"urn:btih:(?:[0-9a-f]{40}|[a-z2-7]{32})", re.IGNORECASE | re.ASCII)
TORRENTS_PATH = "/api/torrents"


def load_config(path):
    with open(path, "r", encoding="utf-8") as handle:
        config = json.load(handle)
    required = (
        "shared_secret",
        "qbittorrent_url",
        "qbittorrent_username",
        "qbittorrent_password"
    )
    missing = [key for key in required if not config.get(key)]
    if missing:
        raise RuntimeError("Missing configuration: " + ", ".join(missing))
    return config


def normalize_uri(uri):
    if not isinstance(uri, str):
        return ""
    uri = uri.strip()
    if uri.lower().startswith("magnet:?") and not any(ord(char) < 32 for char in uri):
        uri = re.sub(r"([?&]tr=[a-z][a-z0-9+.-]*)\\(?=://)", r"\1", uri, flags=re.IGNORECASE)
        try:
            return quote(uri, safe=":/?&=%+@!$'()*;,")
        except UnicodeEncodeError:
            return ""
    return uri


def valid_uri(uri):
    uri = normalize_uri(uri)
    if not uri or any(char.isspace() or ord(char) < 32 for char in uri):
        return False
    try:
        parsed = urlparse(uri)
        port = parsed.port
    except ValueError:
        return False
    if parsed.scheme.lower() == "magnet":
        parameters = parse_qs(parsed.query)
        return not parsed.netloc and not parsed.path and any(
            BTIH.fullmatch(value) for value in parameters.get("xt", [])
        )
    if parsed.scheme.lower() not in ("http", "https"):
        return False
    if not parsed.hostname or port == 0:
        return False
    return parsed.path.lower().endswith(".torrent")


class QBittorrentClient:
    def __init__(self, url, username, password):
        self.url = url.rstrip("/")
        self.username = username
        self.password = password
        self.opener = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def add(self, uri):
        login = Request(
            self.url + "/api/v2/auth/login",
            data=urlencode({
                "username": self.username,
                "password": self.password
            }).encode("utf-8"),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST"
        )
        with self.opener.open(login, timeout=10) as response:
            login_result = response.read().decode("utf-8").strip()
        if login_result != "Ok.":
            raise RuntimeError("qBittorrent Web UI authentication failed")

        add = Request(
            self.url + "/api/v2/torrents/add",
            data=urlencode({"urls": uri}).encode("utf-8"),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST"
        )
        with self.opener.open(add, timeout=10) as response:
            add_result = response.read().decode("utf-8").strip()
        if add_result != "Ok.":
            raise RuntimeError("qBittorrent rejected the torrent")


class ReceiverServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, config):
        super().__init__(address, ReceiverHandler)
        self.config = config
        self.qbittorrent = QBittorrentClient(
            config["qbittorrent_url"],
            config["qbittorrent_username"],
            config["qbittorrent_password"]
        )


class ReceiverHandler(BaseHTTPRequestHandler):
    server_version = "SendToRPI/1.0"

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if self.path != TORRENTS_PATH:
            self.send_json(404, {"error": "Not found"})
            return

        self.send_response(204)
        # Safari preflights JSON requests carrying an explicit bearer token.
        # This API does not use browser cookies or other ambient credentials.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.end_headers()

    def do_POST(self):
        if urlparse(self.path).path != TORRENTS_PATH:
            self.send_json(404, {"error": "Not found"})
            return

        authorization = self.headers.get("Authorization", "")
        expected = "Bearer " + str(self.server.config["shared_secret"])
        if authorization != expected:
            self.send_json(401, {"error": "Invalid or missing shared secret"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"error": "Invalid Content-Length"})
            return
        if length <= 0 or length > 64 * 1024:
            self.send_json(400, {"error": "Request body must contain one torrent URI"})
            return

        try:
            body = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {"error": "Request body must be valid JSON"})
            return
        if not isinstance(body, dict) or set(body) != {"uri"}:
            self.send_json(400, {"error": "Request body must contain a single uri string"})
            return

        uri = body["uri"]
        if not valid_uri(uri):
            self.send_json(400, {"error": "URI must be a valid magnet link or HTTP(S) .torrent URL"})
            return

        request_id = str(uuid.uuid4())
        try:
            self.server.qbittorrent.add(normalize_uri(uri))
        except (HTTPError, URLError, TimeoutError, RuntimeError, json.JSONDecodeError) as error:
            LOG.error("qBittorrent failed for request %s: %s", request_id, error)
            self.send_json(502, {"error": "qBittorrent unavailable or rejected the request"})
            return
        except Exception:
            LOG.exception("Unexpected qBittorrent failure for request %s", request_id)
            self.send_json(502, {"error": "qBittorrent unavailable"})
            return

        self.send_json(202, {"id": request_id, "status": "queued"})

    def log_message(self, fmt, *args):
        LOG.info("%s - %s", self.address_string(), fmt % args)


def main():
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s"
    )
    try:
        config = load_config(CONFIG_PATH)
    except (OSError, json.JSONDecodeError, RuntimeError) as error:
        LOG.error("Receiver configuration error: %s", error)
        return 1

    host = config.get("bind_host", "0.0.0.0")
    port = int(config.get("bind_port", 8787))
    server = ReceiverServer((host, port), config)
    LOG.info("Receiver listening on %s:%d", host, port)
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
