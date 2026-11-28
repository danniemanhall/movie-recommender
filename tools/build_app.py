#!/usr/bin/env python3
"""Assemble app/public for the standalone app from the shared page, catalogue and posters.

Usage: python3 tools/build_app.py   (run from the repository root after build_catalogue.py)
"""
import json, os, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "app", "public")

HEAD = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#15131f">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Movie Night">
<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">
<link rel="icon" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}html{scroll-padding-top:env(safe-area-inset-top,0px)}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style>
<script src="/db.js"></script>
<script>if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));</script>
</head><body>
"""

page = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
open(os.path.join(PUB, "index.html"), "w", encoding="utf-8").write(HEAD + page + "\n</body></html>\n")

shutil.copy(os.path.join(ROOT, "catalogue.json"), os.path.join(PUB, "catalogue.json"))
src = os.path.join(ROOT, "posters")
dst = os.path.join(PUB, "posters")
if os.path.isdir(dst):
    shutil.rmtree(dst)
if os.path.isdir(src):
    shutil.copytree(src, dst)
else:
    print("warning: no posters folder; run build_catalogue.py first", file=sys.stderr)
n = len(json.load(open(os.path.join(PUB, "catalogue.json")))["items"])
print(f"app/public ready: {n} titles, posters {'copied' if os.path.isdir(dst) else 'missing'}")
