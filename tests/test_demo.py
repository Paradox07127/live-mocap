"""demo.py between a page and a service with a made-up body: what it passes on and whom it refuses."""
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import struct
import sys
import threading
import unittest
from unittest import mock
import urllib.error
import urllib.request

from websockets.exceptions import InvalidStatus
from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'mocap/tests')]
import demo  # noqa: E402
from mocap import server  # noqa: E402
from mock_service import MockBackend  # noqa: E402

FRAME = struct.pack('<5d', 0.04, 0, 0, 1, 1) + b'jpeg'


class DemoTests(unittest.TestCase):
    def serve(self, handler):
        srv = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        self.addCleanup(srv.server_close)
        threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True).start()
        self.addCleanup(srv.shutdown)
        return srv.server_address[1]

    def setUp(self):
        self.enterContext(mock.patch.object(server, '_decode', bytes))
        service = demo.Service(Path('no-runtime'), self.serve(server.make_handler(MockBackend(), None)))
        self.port = self.serve(partial(demo.Handler, service=service))
        self.page = f'http://127.0.0.1:{self.port}'

    def request(self, path, body=None, **headers):
        try:
            with urllib.request.urlopen(urllib.request.Request(self.page + path, body, headers), timeout=10) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def stream(self, origin):
        return connect(f'ws://127.0.0.1:{self.port}/api/stream', origin=origin, compression=None, proxy=None, close_timeout=2)

    def test_the_page_reaches_the_service_through_it(self):
        self.assertIn(b'<title>live-mocap', self.request('/')[1])
        self.assertEqual(json.loads(self.request('/api/status')[1])['state'], 'ready')
        status, motion = self.request('/api/analyze?ext=mp4', b'video' * 50000, Origin=self.page)
        self.assertEqual((status, motion[:2]), (200, b'PK'))
        with self.stream(self.page) as stream:
            stream.send('{"face": true, "joints2d": true}')
            stream.send(FRAME)
            self.assertEqual(len(json.loads(stream.recv(timeout=5))['joints2d']), 70)

    def test_other_web_pages_are_refused(self):
        for headers in ({'Origin': 'https://example.com'}, {'Origin': 'null'}, {'Host': f'rebound.example:{self.port}'}):
            with self.subTest(headers):
                self.assertEqual(self.request('/api/status', **headers)[0], 403)
                self.assertEqual(self.request('/api/analyze', b'video', **headers)[0], 403)
        with self.assertRaises(InvalidStatus) as refused:
            self.stream('https://example.com')
        self.assertEqual(refused.exception.response.status_code, 403)

    def test_without_an_installation_it_says_so(self):
        with mock.patch.object(demo.subprocess, 'Popen') as started:
            service = demo.Service(Path('no-runtime'), 1)  # nothing listens on port 1
        self.assertEqual((service.status(), started.called), ({'state': 'not_installed'}, False))


if __name__ == '__main__':
    unittest.main()
