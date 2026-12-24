#!/usr/bin/env python3
"""The motion capture page: serves web/, starts the service in mocap/ and passes the page's requests on to it.

usage: python3 demo.py [--port 48941] [--service-port 48942] [--runtime runtime] [--no-open]
Uses the standard library alone. A service that already answers on the service port is used as it is; else it is started from
the packages and models that mocap/setup_mac.py or mocap/setup_windows.py put in the runtime folder. Without them the page
plays its recorded example. Everything listens on 127.0.0.1 only.
"""
import argparse
from collections import deque
from functools import partial
import http.client
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import threading
from urllib.parse import urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parent
WINDOWS = sys.platform == 'win32'
ANALYZE_TIMEOUT_S = 130  # above the service's own 110
CHUNK = 1 << 16


class Service:
    """The mocap service on 127.0.0.1:port, started here unless one answers there already."""

    def __init__(self, runtime, port):
        self.port, self.process, self.log = port, None, deque(maxlen=20)
        python = runtime / ('venv/Scripts/python.exe' if WINDOWS else 'venv/bin/python3')
        self.installed = python.is_file() and (runtime / 'weights/face_landmarker.task').is_file()  # the last file the setup fetches
        if self.health() is not None or not self.installed:
            return
        command = [python, '-I', '-X', 'utf8', ROOT / 'mocap/server.py', '--port', str(port),
                   '--weights-dir', runtime / 'weights', '--instanthmr-dir', runtime / 'InstantHMR']
        env = dict(os.environ)
        if WINDOWS:  # as run_windows.bat: onnxruntime finds CUDA among torch's libraries
            env['PATH'] = str(runtime / 'venv/Lib/site-packages/torch/lib') + os.pathsep + env['PATH']
            command += ['--device', 'cuda']
        else:
            command += ['--parent-pid', str(os.getpid())]
        self.process = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding='utf-8', errors='replace')
        threading.Thread(target=self._read_log, daemon=True).start()

    def _read_log(self):
        for line in self.process.stdout:
            self.log.append(line)
            print(line, end='', flush=True)

    def health(self):
        """What /v1/health answers; None when nothing does."""
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            connection.request('GET', '/v1/health')
            return json.loads(connection.getresponse().read())
        except (OSError, http.client.HTTPException, ValueError):
            return None
        finally:
            connection.close()

    def status(self):
        health = self.health()
        if health is not None:
            return {'state': 'ready' if health.get('ok') else 'not_installed', **health}
        if self.process is not None:
            try:
                self.process.wait(1)  # one that is ending has closed its port a moment before
            except subprocess.TimeoutExpired:
                return {'state': 'starting'}
            return {'state': 'failed', 'log': ''.join(self.log)}
        return {'state': 'failed', 'log': ''} if self.installed else {'state': 'not_installed'}

    def close(self):
        if self.process is not None:
            self.process.terminate()
            self.process.wait(10)


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, *args, service, **kwargs):
        self.service = service
        super().__init__(*args, directory=ROOT / 'web', **kwargs)

    def log_message(self, format, *args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def _json(self, status, doc):
        body = json.dumps(doc).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        if status >= 400:  # what is left of the request's body would be read as the next request
            self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(body)

    def _from_this_page(self):
        """False for a request that another web page made, also one that gave its own name this address."""
        port = self.server.server_address[1]
        ours = {f'127.0.0.1:{port}', f'localhost:{port}'}
        origin = self.headers.get('Origin')
        if self.headers.get('Host') in ours and (origin is None or origin.removeprefix('http://') in ours):
            return True
        self._json(403, {'error': 'forbidden'})
        return False

    def do_GET(self):
        path = urlsplit(self.path).path
        if not self._from_this_page():
            return
        if path == '/api/status':
            self._json(200, self.service.status())
        elif path == '/api/stream':
            self._tunnel()
        else:
            super().do_GET()

    def do_HEAD(self):
        if self._from_this_page():
            super().do_HEAD()

    def do_POST(self):
        url = urlsplit(self.path)
        if not self._from_this_page():
            return
        if url.path != '/api/analyze':
            self._json(404, {'error': 'not_found'})
            return
        connection = http.client.HTTPConnection('127.0.0.1', self.service.port, timeout=ANALYZE_TIMEOUT_S)
        try:
            length = int(self.headers.get('Content-Length', 0))
            connection.putrequest('POST', f'/v1/analyze?{url.query}')
            connection.putheader('Content-Length', str(length))
            connection.endheaders()
            while length > 0 and (chunk := self.rfile.read(min(length, CHUNK))):
                connection.send(chunk)
                length -= len(chunk)
            answer = connection.getresponse()
            body = answer.read()
        except (OSError, http.client.HTTPException):
            self._json(502, {'error': 'unreachable'})
            return
        finally:
            connection.close()
        self.send_response(answer.status)
        self.send_header('Content-Type', answer.headers['Content-Type'])
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _tunnel(self):
        """Passes the page's WebSocket through to the service's /v1/stream, byte by byte."""
        self.close_connection = True
        try:
            service = socket.create_connection(('127.0.0.1', self.service.port), timeout=3)
        except OSError:
            self._json(502, {'error': 'unreachable'})
            return
        service.settimeout(None)
        # Without Origin: the service refuses web pages, and this one was checked above.
        headers = ''.join(f'{k}: {v}\r\n' for k, v in self.headers.items() if k.lower() not in ('host', 'origin'))
        service.sendall(f'GET /v1/stream HTTP/1.1\r\nHost: 127.0.0.1:{self.service.port}\r\n{headers}\r\n'.encode('latin-1'))
        page = self.connection
        for sock in (service, page):
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, True)

        def copy(source, target):
            try:
                while data := source.recv(CHUNK):
                    target.sendall(data)
            except OSError:
                pass  # one side is gone; the other is told below
            for sock in (source, target):
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass  # already closed

        up = threading.Thread(target=copy, args=(page, service), daemon=True)
        up.start()
        copy(service, page)
        up.join()
        service.close()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--port', type=int, default=48941)
    p.add_argument('--service-port', type=int, default=48942)
    p.add_argument('--runtime', type=Path, default=ROOT / 'runtime', help='the folder the setup script was given')
    p.add_argument('--no-open', action='store_true', help='do not open the page in the browser')
    args = p.parse_args()
    service = Service(args.runtime.resolve(), args.service_port)
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(Handler, service=service))
        url = f'http://127.0.0.1:{args.port}'
        print(f'open {url}  (Ctrl+C stops it)', flush=True)
        if not args.no_open:
            webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        service.close()


if __name__ == '__main__':
    main()
