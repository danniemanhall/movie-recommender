#!/usr/bin/env python3
"""Export the household's ratings from the standalone app's D1 database, one JSON file per rating,
in the same shape build_catalogue.py reads.

Usage: python3 tools/export_ratings.py <out_dir>
Authentication: as publish_app.py (placeholder bearer token replaced by the network proxy).
"""
import json, os, sys, urllib.request

ACCOUNT = "7fac75e89c7cdb49fce66893f09def84"
DATABASE = "168ae4ee-a9c6-4866-a1cb-967c628c3707"
URL = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{DATABASE}/query"
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN") or "placeholder"

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
req = urllib.request.Request(URL, data=json.dumps({"sql": "SELECT id, body FROM docs WHERE coll = 'ratings'"}).encode(),
                             headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"}, method="POST")
with urllib.request.urlopen(req, timeout=60) as r:
    res = json.load(r)
if not res.get("success"):
    sys.exit(f"Export failed: {res.get('errors')}")
rows = res["result"][0]["results"]
for row in rows:
    with open(os.path.join(out, row["id"] + ".json"), "w") as f:
        json.dump({"id": row["id"], "data": json.loads(row["body"])}, f)
print(f"exported {len(rows)} ratings to {out}")
if len(rows) < 20:
    sys.exit("Fewer than 20 ratings came back, which looks wrong; stopping.")
