#!/bin/sh
# Serves the gamebook on http://localhost:8742 (local machine only).
cd "$(dirname "$0")" || exit 1
PORT="${1:-8742}"

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. If the gamebook is already running, open http://localhost:$PORT"
  echo "Otherwise pick another port: $0 8743"
  exit 1
fi

echo "limateor gamebook: http://localhost:$PORT"
# Static server that tells the browser not to cache, so a refresh always shows the latest page.
python3 - "$PORT" <<'PY'
import sys, http.server
class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
print(f"Serving HTTP on 127.0.0.1 port {sys.argv[1]} ...", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), NoCache).serve_forever()
PY
