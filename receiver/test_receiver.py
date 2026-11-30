import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs
from urllib.request import Request, urlopen

from receiver import QBittorrentClient, ReceiverServer, normalize_uri, valid_uri


class FakeQBittorrent(BaseHTTPRequestHandler):
    def reply(self, body, headers=None):
        body = body.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(body)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        data = parse_qs(self.rfile.read(length).decode())
        if self.path == "/api/v2/auth/login":
            if data.get("username") == ["test-user"] and data.get("password") == ["test-password"]:
                self.reply("Ok.", {"Set-Cookie": "SID=test-session; Path=/"})
            else:
                self.reply("Fails.")
            return
        if self.path != "/api/v2/torrents/add" or "SID=test-session" not in self.headers.get("Cookie", ""):
            self.send_error(403)
            return
        if "reject.torrent" in data.get("urls", [""])[0]:
            self.reply("Fails.")
        else:
            self.reply("Ok.")

    def log_message(self, fmt, *args):
        pass


class ReceiverTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fake = HTTPServer(("127.0.0.1", 0), FakeQBittorrent)
        cls.thread = threading.Thread(target=cls.fake.serve_forever, daemon=True)
        cls.thread.start()
        cls.config = {
            "shared_secret": "test-secret",
            "qbittorrent_url": f"http://127.0.0.1:{cls.fake.server_port}",
            "qbittorrent_username": "test-user",
            "qbittorrent_password": "test-password"
        }
        cls.server = ReceiverServer(("127.0.0.1", 0), cls.config)
        cls.thread_receiver = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread_receiver.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}/api/torrents"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.fake.shutdown()
        cls.server.server_close()
        cls.fake.server_close()

    def request(self, uri=None, secret="test-secret", raw=None):
        import urllib.request
        from urllib.error import HTTPError

        body = raw if raw is not None else json.dumps({"uri": uri}).encode()
        if isinstance(body, str):
            body = body.encode()
        req = urllib.request.Request(
            self.base,
            data=body,
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + secret
            },
            method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=3) as response:
                return response.status, json.loads(response.read())
        except HTTPError as error:
            try:
                return error.code, json.loads(error.read())
            finally:
                error.close()

    def test_valid_magnet(self):
        status, payload = self.request("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567")
        self.assertEqual(status, 202)
        self.assertEqual(payload["status"], "queued")

    def test_valid_torrent_url(self):
        status, payload = self.request("https://example.org/files/test.torrent")
        self.assertEqual(status, 202)

    def test_pasted_magnet_with_unescaped_display_name(self):
        magnet = (
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567"
            r"&dn=Sample [Open] #1&tr=udp\://tracker.example.org:6969/announce"
        )
        self.assertEqual(
            normalize_uri(magnet),
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567"
            "&dn=Sample%20%5BOpen%5D%20%231&tr=udp://tracker.example.org:6969/announce",
        )
        status, _ = self.request(magnet)
        self.assertEqual(status, 202)

    def test_safari_preflight_and_authenticated_response(self):
        origin = "safari-web-extension://example"
        preflight = Request(self.base, method="OPTIONS", headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        })
        with urlopen(preflight, timeout=3) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")
            self.assertEqual(response.headers["Access-Control-Allow-Methods"], "POST")
            self.assertEqual(response.headers["Access-Control-Allow-Headers"], "Authorization, Content-Type")
            self.assertEqual(response.read(), b"")

        submission = Request(
            self.base,
            data=b'{"uri":"https://example.org/test.torrent"}',
            headers={
                "Origin": origin,
                "Content-Type": "application/json",
                "Authorization": "Bearer test-secret",
            },
        )
        with urlopen(submission, timeout=3) as response:
            self.assertEqual(response.status, 202)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")

    def test_rejects_bad_auth(self):
        status, payload = self.request("magnet:?xt=urn:btih:1234", "wrong")
        self.assertEqual(status, 401)
        self.assertIn("error", payload)

    def test_rejects_invalid_uri(self):
        status, payload = self.request("ftp://example.org/file.torrent")
        self.assertEqual(status, 400)

    def test_rejects_malformed_torrent_uris(self):
        for uri in (
            "magnet:?xt=urn:btih:",
            "magnet:?xt=urn:btih:1234",
            "https://[broken/file.torrent",
            "https://example.org:invalid/file.torrent",
            "https://:8080/file.torrent",
        ):
            with self.subTest(uri=uri):
                status, payload = self.request(uri)
                self.assertEqual(status, 400)
                self.assertIn("error", payload)

    def test_reports_downloader_rejection(self):
        status, payload = self.request("https://example.org/reject.torrent")
        self.assertEqual(status, 502)
        self.assertIn("error", payload)
        self.assertIn("qBittorrent", payload["error"])

    def test_rejects_bad_qbittorrent_credentials(self):
        original = self.server.qbittorrent
        self.server.qbittorrent = QBittorrentClient(
            self.config["qbittorrent_url"],
            "wrong-user",
            "wrong-password"
        )
        try:
            status, payload = self.request("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567")
        finally:
            self.server.qbittorrent = original
        self.assertEqual(status, 502)
        self.assertIn("error", payload)

    def test_rejects_missing_uri(self):
        status, payload = self.request(raw=json.dumps({}))
        self.assertEqual(status, 400)

    def test_validation_helper(self):
        self.assertTrue(valid_uri("magnet:?xt=urn:btih:" + "ABCD2345" * 4))
        self.assertTrue(valid_uri("http://example.org/file.torrent"))
        self.assertFalse(valid_uri(""))
        self.assertFalse(valid_uri("magnet:?dn=test"))
        self.assertFalse(valid_uri("https://example.org/not-a-torrent"))
        self.assertFalse(valid_uri("file:///tmp/test.torrent"))


if __name__ == "__main__":
    unittest.main()
