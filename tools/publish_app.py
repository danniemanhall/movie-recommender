#!/usr/bin/env python3
"""Upload app/public (page, listings, posters, icons) into the standalone app's D1 database.

Usage: python3 tools/publish_app.py   (after build_app.py)
Authentication: the request carries a placeholder bearer token, which the environment's network proxy
replaces with the saved Cloudflare API token. Set CLOUDFLARE_API_TOKEN to send a real token instead.
"""
import base64, json, mimetypes, os, sys, time, urllib.request

ACCOUNT = "7fac75e89c7cdb49fce66893f09def84"
DATABASE = "168ae4ee-a9c6-4866-a1cb-967c628c3707"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "app", "public")
URL = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{DATABASE}/query"
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN") or "placeholder"
TYPES = {".webmanifest": "application/manifest+json", ".js": "text/javascript; charset=utf-8",
         ".html": "text/html; charset=utf-8", ".json": "application/json"}

def query(sql, params=()):
    req = urllib.request.Request(URL, data=json.dumps({"sql": sql, "params": list(params)}).encode(),
                                 headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"}, method="POST")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                out = json.load(r)
            if not out.get("success"):
                raise RuntimeError(out.get("errors"))
            return out["result"][0].get("results", [])
        except Exception as e:
            if attempt == 3:
                sys.exit(f"Upload failed: {e}")
            time.sleep(2 * (attempt + 1))

query(open(os.path.join(ROOT, "app", "schema.sql")).read())
paths, now = [], int(time.time() * 1000)
for dirpath, _, names in os.walk(PUB):
    for n in sorted(names):
        full = os.path.join(dirpath, n)
        path = "/" + os.path.relpath(full, PUB).replace(os.sep, "/")
        ext = os.path.splitext(n)[1]
        ctype = TYPES.get(ext) or mimetypes.guess_type(n)[0] or "application/octet-stream"
        data = open(full, "rb").read()
        binary = not (ctype.startswith("text/") or ctype.startswith("application/json") or ctype.endswith("+json"))
        body = base64.b64encode(data).decode() if binary else data.decode("utf-8")
        query("INSERT OR REPLACE INTO files (path, type, body, b64, updated) VALUES (?1, ?2, ?3, ?4, ?5)",
              (path, ctype, body, 1 if binary else 0, now))
        paths.append(path)
stale = [r["path"] for r in query("SELECT path FROM files") if r["path"] not in set(paths)]
for p in stale:
    query("DELETE FROM files WHERE path = ?1", (p,))
print(f"published {len(paths)} files to the app, removed {len(stale)} old ones")
