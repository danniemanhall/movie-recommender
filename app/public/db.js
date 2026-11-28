// Stand-in for the Claude page's database, backed by the app's own /api.
// It offers the small part of that interface the page uses: collection(...).limit(...).onSnapshot,
// and doc(path).set / .delete / .onSnapshot. Other devices' changes arrive by polling.
(function () {
  const POLL_MS = 30000;
  const store = { ratings: {}, watchlist: {}, hidden: {}, settings: {} };
  const listeners = [];
  let loaded = false, timer = null, failed = false;

  const snapDoc = (id, data) => ({ id, exists: data !== undefined, data: () => data, metadata: { fromCache: false, hasPendingWrites: false } });
  function emit() {
    for (const l of listeners) {
      if (l.kind === "coll") {
        const docs = Object.keys(store[l.coll] || {}).slice(0, l.limit).map(id => snapDoc(id, store[l.coll][id]));
        l.next({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } });
      } else {
        l.next(snapDoc(l.id, (store[l.coll] || {})[l.id]));
      }
    }
  }
  async function refresh() {
    try {
      const r = await fetch("/api/all", { cache: "no-store", credentials: "same-origin", redirect: "manual" });
      if (!r.ok) throw new Error("status " + r.status);
      const all = await r.json();
      for (const c of Object.keys(store)) {
        store[c] = {};
        for (const d of all[c] || []) store[c][d.id] = d.data;
      }
      loaded = true; failed = false;
      emit();
    } catch (e) {
      if (!loaded && !failed) { failed = true; for (const l of listeners) l.error && l.error({ code: "unavailable", message: "Could not reach the app." }); }
    }
  }
  function start() {
    if (timer) return;
    refresh();
    timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, POLL_MS);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  }
  function split(path) {
    const [coll, id] = path.split("/");
    if (!(coll in store) || !id) throw new TypeError("Unknown path " + path);
    return [coll, id];
  }
  async function write(method, coll, id, body) {
    const r = await fetch("/api/doc/" + coll + "/" + encodeURIComponent(id), {
      method, credentials: "same-origin", redirect: "manual",
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw { code: r.status === 400 ? "invalid_argument" : "unavailable", message: "Save failed (" + r.status + ")." };
    if (method === "DELETE") delete store[coll][id]; else store[coll][id] = body;
  }
  function doc(path) {
    const [coll, id] = split(path);
    return {
      id, path,
      set: body => write("PUT", coll, id, body),
      delete: () => write("DELETE", coll, id),
      onSnapshot(next, error) {
        const l = { kind: "doc", coll, id, next, error }; listeners.push(l);
        if (loaded) next(snapDoc(id, store[coll][id])); else start();
        return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
      },
    };
  }
  function collection(coll) {
    if (!(coll in store)) throw new TypeError("Unknown collection " + coll);
    const q = { limit: 1000 };
    const api = {
      limit(n) { q.limit = n; return api; },
      doc: id => doc(coll + "/" + id),
      onSnapshot(next, error) {
        const l = { kind: "coll", coll, limit: q.limit, next, error }; listeners.push(l);
        if (loaded) emit(); else start();
        return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
      },
    };
    return api;
  }
  window.APP_DB = { doc, collection };
})();
