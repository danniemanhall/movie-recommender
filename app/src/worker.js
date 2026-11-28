// Movie Night Picker: serves the app and keeps the household's ratings, watchlist and limits in D1.
// Every request must carry a valid Cloudflare Access token, so only the people on the sign-in list get in.
// The app's files (page, listings, posters, icons) live in the same D1 database, in the `files` table,
// so the weekly refresh can update them with an ordinary API call.

const COLLECTIONS = new Set(["ratings", "watchlist", "hidden", "settings"]);
const ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const MAX_BODY = 64 * 1024;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // The install manifest and icons hold nothing private, and phones fetch them without the sign-in cookie.
    const open = url.pathname === "/manifest.webmanifest" || url.pathname.startsWith("/icons/");
    const who = open || await verifyAccess(request, env);
    if (!who) return new Response("Sign in through Cloudflare Access to open Movie Night.", { status: 403 });

    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env, url);
      } catch (e) {
        return json({ error: "Something went wrong on the server." }, 500);
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed.", { status: 405 });
    return serveFile(env, url.pathname === "/" ? "/index.html" : url.pathname);
  },
};

async function serveFile(env, path) {
  const row = await env.DB.prepare("SELECT type, body, b64 FROM files WHERE path = ?1").bind(path).first();
  if (!row) return new Response("Not found.", { status: 404 });
  const body = row.b64 ? b64bytes(row.body) : row.body;
  const longLived = path.startsWith("/posters/") || path.startsWith("/icons/");
  return new Response(body, { headers: {
    "content-type": row.type,
    "cache-control": longLived ? "private, max-age=604800" : "no-cache",
    "x-content-type-options": "nosniff",
  } });
}

async function api(request, env, url) {
  if (url.pathname === "/api/all" && request.method === "GET") {
    const { results } = await env.DB.prepare("SELECT coll, id, body FROM docs").all();
    const out = { ratings: [], watchlist: [], hidden: [], settings: [] };
    for (const r of results) if (out[r.coll]) out[r.coll].push({ id: r.id, data: JSON.parse(r.body) });
    return json(out);
  }
  const m = url.pathname.match(/^\/api\/doc\/([a-z]+)\/([^/]+)$/);
  if (!m || !COLLECTIONS.has(m[1])) return json({ error: "Not found." }, 404);
  const coll = m[1], id = decodeURIComponent(m[2]);
  if (!ID.test(id)) return json({ error: "That id is not allowed." }, 400);

  if (request.method === "PUT") {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: "That entry is too large." }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: "The entry must be JSON." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "The entry must be a JSON object." }, 400);
    await env.DB.prepare(
      "INSERT INTO docs (coll, id, body, updated) VALUES (?1, ?2, ?3, ?4) " +
      "ON CONFLICT (coll, id) DO UPDATE SET body = excluded.body, updated = excluded.updated"
    ).bind(coll, id, JSON.stringify(body), Date.now()).run();
    return json({ ok: true });
  }
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM docs WHERE coll = ?1 AND id = ?2").bind(coll, id).run();
    return json({ ok: true });
  }
  return json({ error: "Method not allowed." }, 405);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

// ---------- Cloudflare Access token check ----------
let certCache = { at: 0, keys: [] };

async function verifyAccess(request, env) {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !env.TEAM_DOMAIN || !env.POLICY_AUD) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(b64text(parts[0]));
    payload = JSON.parse(b64text(parts[1]));
  } catch { return null; }
  if (header.alg !== "RS256") return null;
  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now || (payload.nbf && payload.nbf > now + 60)) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.POLICY_AUD)) return null;
  if (payload.iss !== `https://${env.TEAM_DOMAIN}`) return null;

  const keys = await certs(env, header.kid);
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64bytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  return ok ? (payload.email || "signed-in") : null;
}

async function certs(env, kid) {
  const fresh = Date.now() - certCache.at < 3600_000;
  if (fresh && certCache.keys.some(k => k.kid === kid)) return certCache.keys;
  const r = await fetch(`https://${env.TEAM_DOMAIN}/cdn-cgi/access/certs`);
  if (!r.ok) return certCache.keys;
  const data = await r.json();
  certCache = { at: Date.now(), keys: data.keys || [] };
  return certCache.keys;
}

function b64bytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
function b64text(s) { return new TextDecoder().decode(b64bytes(s)); }
