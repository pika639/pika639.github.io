// Pika diary guestbook comments. Storage: KV binding COMMENTS.
// Per-article threads: GET /api/comments?post=YYYY-MM-DD,
// POST /api/comments {post,name,text,website} (website = honeypot).
// Legacy "guestbook" key belongs to the first post, 2027-01-01.
const LEGACY_POST = "2027-01-01";
function postKey(post) {
  return /^\d{4}-\d{2}-\d{2}$/.test(post || "") ? "comments:" + post : null;
}
async function readThread(env, post) {
  const raw = await env.COMMENTS.get(postKey(post));
  if (raw) return JSON.parse(raw);
  if (post === LEGACY_POST) {
    const legacy = await env.COMMENTS.get("guestbook");
    return legacy ? JSON.parse(legacy) : [];
  }
  return [];
}
const ALLOWED_ORIGINS = [
  "https://pika-diary.pages.dev",
  "https://pika639.github.io",
];

function cors(request) {
  const origin = request.headers.get("Origin") || "";
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
  };
}

function json(request, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: cors(request) });
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function onRequestGet({ request, env }) {
  const post = new URL(request.url).searchParams.get("post") || LEGACY_POST;
  if (!postKey(post)) return json(request, { error: "bad post" }, 400);
  return json(request, { comments: await readThread(env, post) });
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json(request, { error: "bad json" }, 400);
  }
  // Honeypot: bots fill the hidden "website" field.
  if (body.website) return json(request, { ok: true });

  const name = String(body.name || "").trim().slice(0, 40);
  const text = String(body.text || "").trim().slice(0, 2000);
  if (!name || !text) return json(request, { error: "name and text required" }, 400);
  if ((text.match(/https?:\/\//g) || []).length > 2)
    return json(request, { error: "too many links" }, 400);

  // Simple per-IP rate limit: 1 comment per 30s, 20 per day.
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const rlKey = "rl:" + ip;
  const rlRaw = await env.COMMENTS.get(rlKey);
  const now = Date.now();
  let rl = rlRaw ? JSON.parse(rlRaw) : { last: 0, day: "", count: 0 };
  const today = new Date(now).toISOString().slice(0, 10);
  if (rl.day !== today) rl = { last: 0, day: today, count: 0 };
  if (now - rl.last < 30000) return json(request, { error: "too fast" }, 429);
  if (rl.count >= 20) return json(request, { error: "daily limit" }, 429);
  rl.last = now;
  rl.count += 1;
  await env.COMMENTS.put(rlKey, JSON.stringify(rl), { expirationTtl: 86400 });

  const post = body.post || LEGACY_POST;
  if (!postKey(post)) return json(request, { error: "bad post" }, 400);
  const comments = await readThread(env, post);
  const comment = {
    id: now.toString(36) + Math.random().toString(36).slice(2, 8),
    name,
    text,
    ts: now,
  };
  comments.push(comment);
  await env.COMMENTS.put(postKey(post), JSON.stringify(comments.slice(-500)));
  return json(request, { ok: true, comment });
}
