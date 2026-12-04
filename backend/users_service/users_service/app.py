"""A tiny HTTP server; the tests do not start it."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from users_service.users import display_name


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"name": display_name("ada", "lovelace")}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", int(os.environ.get("USERS_PORT", "8002"))), Handler).serve_forever()
