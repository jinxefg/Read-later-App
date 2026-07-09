// Vercel serverless function (Node.js runtime).
// Keeps the Anthropic API key server-side — the browser never sees it.
// The ANTHROPIC_API_KEY environment variable (Vercel Settings → Environment
// Variables, or a local .env with `vercel dev`) is OPTIONAL: without it —
// or if the AI call fails for any reason — enrichment is skipped and a plain
// fallback (derived title, "Other", no summary) is returned, so saves always
// work. Check the Vercel function logs if AI results stop appearing.

const VALID_CATEGORIES = ["Tech", "Science", "Business", "Politics", "Culture", "Health", "Other"];

// Best-effort title when no AI is available: hostname for a bare URL,
// otherwise the first non-empty line of the content.
function fallbackTitle(content) {
  const line = content.trim().split("\n").map((l) => l.trim()).find(Boolean) || "";
  if (/^https?:\/\/\S+$/i.test(line)) {
    try { return new URL(line).hostname.replace(/^www\./, ""); } catch { /* fall through */ }
  }
  return line.replace(/\s+/g, " ").slice(0, 80) || "Untitled";
}

// A save must never fail because AI enrichment did — the frontend keeps the
// extracted article title/excerpt when this plain response comes back.
function fallbackResponse(res, content) {
  return res.status(200).json({
    title: fallbackTitle(content),
    category: "Other",
    summary: "",
    ai: false,
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { content, source } = req.body || {};
  if (!content || typeof content !== "string" || !content.trim()) {
    return res.status(400).json({ error: "Missing content" });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    // No key configured — degrade cleanly instead of failing the save.
    return fallbackResponse(res, content);
  }

  const prompt =
    `You are processing a saved article/clip for a read-later app.\n\nContent:\n"""\n${content.slice(0, 8000)}\n"""\nSource: ${source || "unknown"}\n\nReturn ONLY valid JSON, no markdown:\n{"title":"concise title max 80 chars","category":"Tech|Science|Business|Politics|Culture|Health|Other","summary":"2-3 sentence summary of key points"}`;

  try {
    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 1000,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!anthropicRes.ok) {
      // Key present but the call failed (bad key, no billing, outage) —
      // log it for debugging, but never fail the save over enrichment.
      const errText = await anthropicRes.text().catch(() => "");
      console.error("Anthropic API error:", anthropicRes.status, errText);
      return fallbackResponse(res, content);
    }

    const data = await anthropicRes.json();
    const raw = (data.content || []).map((b) => b.text || "").join("") || "{}";
    const cleaned = raw.replace(/```json|```/g, "").trim();

    let meta;
    try {
      meta = JSON.parse(cleaned);
    } catch {
      console.error("Failed to parse model output as JSON:", cleaned);
      return fallbackResponse(res, content);
    }

    const title = typeof meta.title === "string" && meta.title.trim()
      ? meta.title.slice(0, 80)
      : "Untitled";
    const category = VALID_CATEGORIES.includes(meta.category) ? meta.category : "Other";
    const summary = typeof meta.summary === "string" ? meta.summary : "";

    return res.status(200).json({ title, category, summary, ai: true });
  } catch (err) {
    console.error("processWithAI error:", err);
    return fallbackResponse(res, content);
  }
}
