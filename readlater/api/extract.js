// Vercel serverless function: fetches a URL server-side and extracts the
// readable article (title, byline, clean HTML) with Mozilla Readability —
// the same engine Firefox Reader View uses. Runs server-side to avoid CORS
// and to keep scraping logic out of the client.

import { Readability } from "@mozilla/readability";
import { JSDOM, VirtualConsole } from "jsdom";

const FETCH_TIMEOUT_MS = 15000;
const MAX_HTML_BYTES = 3 * 1024 * 1024; // 3MB of HTML is plenty for any article

// Basic SSRF guard: this endpoint fetches arbitrary URLs, so refuse anything
// that isn't plain http(s) or that points at local/private infrastructure.
function isBlockedUrl(url) {
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  // IP literals in private/reserved ranges
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 169 && b === 254)) return true;
  }
  if (host === "[::1]" || host.startsWith("fd") || host.startsWith("fe80")) return true;
  return false;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { url } = req.body || {};
  if (!url || typeof url !== "string") {
    return res.status(400).json({ error: "Missing url" });
  }

  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return res.status(400).json({ error: "Invalid URL" });
  }
  if (isBlockedUrl(parsed)) {
    return res.status(400).json({ error: "URL not allowed" });
  }

  let html;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const page = await fetch(parsed.href, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        // Some sites serve bot-blocked or empty pages without a browser UA
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    clearTimeout(timer);

    if (!page.ok) {
      return res.status(422).json({ error: `Site responded ${page.status}` });
    }
    const type = page.headers.get("content-type") || "";
    if (!type.includes("html")) {
      return res.status(422).json({ error: "Not an HTML page" });
    }
    html = (await page.text()).slice(0, MAX_HTML_BYTES);
  } catch (err) {
    const reason = err.name === "AbortError" ? "Site took too long" : "Couldn't reach site";
    return res.status(422).json({ error: reason });
  }

  try {
    // jsdom logs noisy CSS-parse errors for real-world pages; silence them.
    const virtualConsole = new VirtualConsole();
    const dom = new JSDOM(html, { url: parsed.href, virtualConsole });
    const article = new Readability(dom.window.document).parse();

    if (!article || !article.textContent || article.textContent.trim().length < 200) {
      return res.status(422).json({ error: "Couldn't extract a readable article" });
    }

    return res.status(200).json({
      title: article.title || "",
      byline: article.byline || "",
      siteName: article.siteName || "",
      excerpt: article.excerpt || "",
      // Client sanitizes with DOMPurify before rendering.
      content: article.content || "",
      textContent: article.textContent.trim(),
      length: article.length || article.textContent.length,
    });
  } catch (err) {
    console.error("extract error:", err);
    return res.status(500).json({ error: "Extraction failed" });
  }
}
