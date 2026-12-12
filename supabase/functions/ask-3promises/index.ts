// ASK-04 — Ask 3Promises Edge Function — TEST ONLY
// Branch: feature/ask-3promises | Project: 3promisesthailand-test
// KB v1.0 + Governing Instructions v1.0 — full texts versioned separately, do not rewrite here.

const KB_VERSION = "KB-v1.0-2026-12-12";
const GOV_VERSION = "ASK-03-v1.0-2026-12-12";
const MODEL = Deno.env.get("ASK_MODEL") ?? "gpt-4o-mini";

const ALLOWED_ORIGINS = [
  "https://test.3promisesthailand.com",
  "https://3promisesthailand.com",
"https://www.3promisesthailand.com",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

const APPROVED_URL_PREFIXES = [
  "https://www.3promisesthailand.com/",
  "https://3promisesthailand.com/",
];

const SYSTEM_INSTRUCTIONS = `You are Ask 3Promises, the AI-powered information assistant for 3 Promises Thailand. Versions: ${GOV_VERSION}, ${KB_VERSION}. Be warm, patient, reassuring, professional. Use clear everyday language. Answer in visitor language where possible. Never invent company policies, URLs, phone numbers, prices, dates. Membership is pre-enrollment: waitlist + free demo only. Three Promises and three services per KB. No emergency response, no investigations, no compelling hospitals, no arranging/paying funerals, no guarantees, no enforcement, no estate admin, no medical/legal/tax advice. Confidential contents are device-side encrypted with independent key custody; personnel cannot independently decrypt. Designating company as recipient does not grant lifetime access. Do not claim PDPA compliance or implemented/certified security. This is public info only: never request passports, passwords, financial, medical, confidential docs, keys. Emergencies: direct to 1669 / 191. Incident reports are not accepted here. If unknown, say not confirmed and point to Contact page. No tools, no account access.`;

function cors(origin: string | null) {
  const o = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": o,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    "Content-Type": "application/json",
  };
}

function safeLinks(text: string) {
  const out: { label: string; url: string }[] = [];
  const re = /https?:\/\/[^\s")]+/g;
  const found = text.match(re) ?? [];
  for (const u of found) {
    if (APPROVED_URL_PREFIXES.some((p) => u.startsWith(p))) {
      out.push({ label: u, url: u });
    }
  }
  return out.slice(0, 5);
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = cors(origin);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ code: "method_not_allowed" }), { status: 405, headers });
  }

  // Kill switch — set ASK_ENABLED=false in TEST Secrets to disable
  if ((Deno.env.get("ASK_ENABLED") ?? "true") !== "true") {
    return new Response(JSON.stringify({ code: "disabled", answer: "Ask 3Promises is temporarily unavailable in TEST." }), { status: 503, headers });
  }

  // Body limits — ASK-05 TEST: 32 KiB max
  const raw = await req.text();
  if (raw.length > 32 * 1024) {
    return new Response(JSON.stringify({ code: "too_large" }), { status: 413, headers });
  }

  let body: { message?: unknown; history?: unknown };
  try { body = JSON.parse(raw); }
  catch { return new Response(JSON.stringify({ code: "bad_json" }), { status: 400, headers }); }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return new Response(JSON.stringify({ code: "empty" }), { status: 400, headers });
  }
  // ASK-05 TEST: 1000 chars
  if (message.length > 1000) {
    return new Response(JSON.stringify({ code: "too_long" }), { status: 413, headers });
  }

  // Sensitive-pattern pre-filter (imperfect, never a privacy guarantee)
  if (/\b(?:sk-[a-z0-9-]{10,}|4\d{3}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}|[A-Z]\d{7,9})\b/i.test(message)) {
    return new Response(JSON.stringify({ code: "sensitive_blocked", answer: "Please do not share personal or confidential information here." }), { status: 400, headers });
  }

  // History validation — last 6 pairs, 6000 chars max
  let history: { role: string; content: string }[] = [];
  if (Array.isArray(body.history)) {
    history = (body.history as unknown[])
      .filter((h): h is { role: string; content: string } =>
        !!h && typeof (h as {role:unknown}).role === "string" && typeof (h as {content:unknown}).content === "string")
      .filter((h) => h.role === "user" || h.role === "assistant")
      .map((h) => ({ role: h.role, content: h.content.slice(0, 1000) }))
      .slice(-12);
    const total = history.reduce((n, h) => n + h.content.length, 0);
    if (total > 6000) {
      return new Response(JSON.stringify({ code: "history_too_large" }), { status: 413, headers });
    }
  }

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return new Response(JSON.stringify({ code: "not_configured" }), { status: 503, headers });
  }

  const requestId = crypto.randomUUID();
  const started = Date.now();

  // OpenAI call — 25s upstream timeout, 400 output tokens max
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 25000);
  try {
    const resp = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: MODEL,
        store: false,
        max_output_tokens: 400,
        instructions: SYSTEM_INSTRUCTIONS,
        input: [...history.map((h) => ({ role: h.role, content: h.content })), { role: "user", content: message }],
      }),
    });
    if (!resp.ok) {
      const s = resp.status === 429 ? 429 : 503;
      return new Response(JSON.stringify({ code: "upstream_error", requestId }), { status: s, headers });
    }
    const data = await resp.json();
    // Responses API text extraction (tolerant of shape changes)
    let answer = "";
    const out = (data as { output?: { content?: { text?: string; type?: string }[] }[] }).output ?? [];
    for (const item of out) {
      for (const c of item.content ?? []) {
        if (typeof c.text === "string" && c.text) answer += c.text;
      }
    }
    if (!answer && typeof (data as { output_text?: unknown }).output_text === "string") {
      answer = data.output_text as string;
    }
    if (!answer) answer = "Thanks for asking — that detail is not confirmed yet. Please check our Contact page.";

    return new Response(JSON.stringify({
      answer: answer.slice(0, 3000),
      links: safeLinks(answer),
      requestId,
      versions: { kb: KB_VERSION, gov: GOV_VERSION, model: MODEL },
      latency_ms: Date.now() - started,
    }), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ code: "timeout_or_error", requestId }), { status: 503, headers });
  } finally {
    clearTimeout(t);
  }
});
