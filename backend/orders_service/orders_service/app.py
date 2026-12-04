"""A tiny HTTP server; the tests do not start it."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from orders_service.orders import receipt


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"receipt": receipt([("4.50", 2)])}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", int(os.environ.get("ORDERS_PORT", "8001"))), Handler).serve_forever()
