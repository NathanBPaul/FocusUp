import { studyText } from "../src/core/study-text.js";
import { classify } from "./classifier.js";

function reply(status, decision = "unavailable") {
  return Response.json({ decision }, { status, headers: { "Cache-Control": "no-store" } });
}

async function fingerprint(policy, text) {
  const data = new TextEncoder().encode(JSON.stringify([policy, text.title, text.description]));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

async function resolve(env, ctx, rows, text, key) {
  const now = Math.floor(Date.now() / 1000);
  const saved = await env.DB.prepare(
    "SELECT decision FROM decisions WHERE fingerprint = ? AND expires > ?"
  ).bind(key, now).first();
  if (["allow", "block", "uncertain"].includes(saved?.decision)) return saved.decision;

  const decision = await classify(env.AI, text, rows);
  const expires = now + (decision === "uncertain" ? 3600 : 7 * 86400);
  ctx.waitUntil(env.DB.prepare(
    "INSERT OR REPLACE INTO decisions (fingerprint, decision, expires) VALUES (?, ?, ?)"
  ).bind(key, decision, expires).run().catch(() => console.warn("Study cache write failed")));
  return decision;
}

export function createService(rows, policy) {
  const pending = new Map();
  return {
    async fetch(request, env, ctx) {
      if (new URL(request.url).pathname !== "/v1/study") return reply(404);
      if (request.method !== "POST") return reply(405);
      if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply(415);
      const size = Number(request.headers.get("content-length"));
      if (!Number.isInteger(size) || size < 1 || size > 8192 || request.headers.has("content-encoding")) return reply(413);
      const origin = request.headers.get("origin");
      if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return reply(403);
      try {
        const { success } = await env.LIMITER.limit({ key: request.headers.get("cf-connecting-ip") || "unknown" });
        if (!success) return reply(429);
        const value = await request.json().catch(() => null);
        if (!value || Object.keys(value).some(k => k !== "title" && k !== "description")) return reply(400);
        const text = studyText(value);
        if (!text) return reply(400);
        const key = await fingerprint(policy, text);
        // Simultaneous requests on this isolate share work. D1 also serves subsequent visits elsewhere.
        if (!pending.has(key)) {
          const task = resolve(env, ctx, rows, text, key).finally(() => pending.delete(key));
          pending.set(key, task);
        }
        return reply(200, await pending.get(key));
      } catch {
        return reply(503);
      }
    },
    async scheduled(event, env) {
      await env.DB.prepare("DELETE FROM decisions WHERE expires <= ?")
        .bind(Math.floor(event.scheduledTime / 1000)).run();
    },
  };
}
