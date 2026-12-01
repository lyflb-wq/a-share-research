export default {
  async fetch(request, env) {
    const allowedOrigin = "https://lyflb-wq.github.io";
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") {
      if (origin !== allowedOrigin) return new Response(null, { status: 403 });
      return new Response(null, { headers: cors });
    }
    if (origin !== allowedOrigin) return json({ error: "origin_not_allowed" }, 403, cors);
    if (new URL(request.url).pathname !== "/dispatch") return json({ error: "not_found" }, 404, cors);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);

    const auth = request.headers.get("Authorization") || "";
    const supplied = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!env.BUTTON_SECRET || supplied.length !== env.BUTTON_SECRET.length || supplied !== env.BUTTON_SECRET) {
      return json({ error: "unauthorized" }, 401, cors);
    }

    // Avoid duplicate dispatches while a scan is already running.
    const runsResponse = await fetch("https://api.github.com/repos/lyflb-wq/a-share-research/actions/workflows/scan.yml/runs? per_page=10".replace("? ", "?"), {
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${env.GH_DISPATCH_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "a-share-research-dispatch"
      }
    });
    if (!runsResponse.ok) return json({ error: "github_status_check_failed", detail: await runsResponse.text() }, 502, cors);
    const runs = await runsResponse.json();
    const active = (runs.workflow_runs || []).find(r => ["queued", "in_progress", "waiting", "requested"].includes(r.status));
    if (active) return json({ ok: true, already_running: true, run_id: active.id, html_url: active.html_url }, 200, cors);

    const dispatch = await fetch("https://api.github.com/repos/lyflb-wq/a-share-research/actions/workflows/scan.yml/dispatches", {
      method: "POST",
      headers: {
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${env.GH_DISPATCH_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "a-share-research-dispatch",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "main" })
    });
    if (dispatch.status !== 204) return json({ error: "dispatch_failed", detail: await dispatch.text() }, 502, cors);
    return json({ ok: true, message: "workflow_dispatched" }, 200, cors);
  }
};

function json(value, status, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }
  });
}
