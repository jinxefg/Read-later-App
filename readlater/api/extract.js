// Vercel serverless function: fetches a URL server-side and extracts the
// readable article (title, byline, clean HTML) with Mozilla Readability —
// the same engine Firefox Reader View uses. Runs server-side to avoid CORS
// and to keep scraping logic out of the client.

import { Readability } from "@mozilla/readability";
import { JSDOM, VirtualConsole } from "jsdom";

const FETCH_TIMEOUT_MS = 15000;
const MAX_HTML_BYTES = 3 * 1024 * 1024; // 3MB of HTML is plenty for any article

function fetchWithTimeout(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  return fetch(url, { signal: controller.signal, redirect: "follow", headers })
    .finally(() => clearTimeout(timer));
}

const BROWSER_HEADERS = {
  // Some sites serve bot-blocked or empty pages without a browser UA
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml",
  "Accept-Language": "en-US,en;q=0.9",
};

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ── MSN ──────────────────────────────────────────────────────────────────────
// msn.com article pages are a JS shell (the HTML is literally <title>MSN</title>
// with no body text), so Readability gets nothing. But MSN exposes the article
// as JSON on a public endpoint keyed by the ar-XXXX id in the URL.
function msnArticleId(url) {
  if (!/(^|\.)msn\.com$/.test(url.hostname.toLowerCase())) return null;
  const m = url.pathname.match(/\/ar-([A-Za-z0-9]+)(?:$|[/?#])/);
  return m ? m[1] : null;
}

async function extractMsn(parsed, id) {
  const locale = (parsed.pathname.match(/^\/([a-z]{2}-[a-z]{2})\//i) || [])[1] || "en-us";
  const api = `https://assets.msn.com/content/view/v2/Detail/${locale.toLowerCase()}/${id}`;
  const res = await fetchWithTimeout(api, { "Accept": "application/json" });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || typeof data.body !== "string" || !data.body) return null;

  // The body references images as placeholders; resolve them from
  // imageResources (or MSN's stable image CDN pattern as a fallback).
  const images = new Map();
  for (const img of data.imageResources || []) {
    if (img && img.cmsId && img.url) images.set(img.cmsId, img);
  }
  const content = data.body.replace(
    /<img[^>]*data-document-id="([^"]+)"[^>]*>/g,
    (_, cmsId) => {
      const img = images.get(cmsId);
      const idm = cmsId.match(/image\/([A-Za-z0-9]+)/);
      const src = (img && img.url) ||
        (idm ? `https://img-s-msn-com.akamaized.net/tenant/amp/entityid/${idm[1]}.img` : "");
      if (!src) return "";
      const cap = img && img.caption ? `<figcaption>${escapeHtml(img.caption)}</figcaption>` : "";
      return `<figure><img src="${escapeHtml(src)}" />${cap}</figure>`;
    }
  );

  const textContent = JSDOM.fragment(`<div>${content}</div>`).textContent.replace(/\s+/g, " ").trim();
  return {
    title: data.title || "",
    byline: (data.authors || []).map((a) => a && a.name).filter(Boolean).join(", "),
    siteName: (data.provider && data.provider.name) || "MSN",
    excerpt: data.abstract || "",
    content,
    textContent,
    length: textContent.length,
  };
}

// ── Metadata fallback ────────────────────────────────────────────────────────
// When Readability can't find an article body (JS-rendered page, paywall,
// video page), the head metadata is usually still real. Returning the true
// title + description beats failing the whole extraction with a 422.
function metaFallback(document, parsed) {
  const meta = (sel) => {
    const el = document.querySelector(sel);
    const v = el && el.getAttribute("content");
    return v ? v.trim() : "";
  };
  const title =
    meta('meta[property="og:title"]') ||
    meta('meta[name="twitter:title"]') ||
    (document.title || "").trim();
  if (!title || title.length < 3) return null;
  return {
    title,
    byline: meta('meta[name="author"]'),
    siteName: meta('meta[property="og:site_name"]') || parsed.hostname.replace(/^www\./, ""),
    excerpt: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
    content: "",
    textContent: "",
    length: 0,
    partial: true,
  };
}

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

  // MSN articles never work via HTML scraping (JS shell) — use their JSON API.
  // If it fails, fall through to the normal fetch path anyway.
  const msnId = msnArticleId(parsed);
  if (msnId) {
    try {
      const article = await extractMsn(parsed, msnId);
      if (article) return res.status(200).json(article);
    } catch (err) {
      console.error("msn extract error:", err);
    }
  }

  let html;
  try {
    const page = await fetchWithTimeout(parsed.href, BROWSER_HEADERS);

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
    // Readability mutates the DOM, so grab head metadata first for the fallback.
    const fallback = metaFallback(dom.window.document, parsed);
    const article = new Readability(dom.window.document).parse();

    if (!article || !article.textContent || article.textContent.trim().length < 200) {
      if (fallback) return res.status(200).json(fallback);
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
