import { useState, useEffect, useRef, useMemo } from "react";
import DOMPurify from "dompurify";
import {
  loadItems, saveItems, loadCategories, saveCategories,
  loadQuotes, saveQuotes, loadSites, saveSites, loadLinks, saveLinks,
  loadSiteCats, saveSiteCats, loadLegacySiteTags, loadKV, saveKV,
} from "./storage";
import { supabase, syncConfigured } from "./supabase";
import { createSyncEngine } from "./sync";

// Plum light theme (locked 2026-12-09): warm cream paper, aubergine accent,
// near-black ink with a violet cast. Replaces the botanical green palette.
// Type is split — Space Grotesk for all chrome/headlines, Hanken Grotesk for
// article reading text (see HEAD / BODY below). Category colors stay their
// own user-owned system (muted earth tones still read ~4:1 on the cream page),
// and highlights get their OWN palette (HL_COLORS) so a colored passage never
// reads as the app's plum chrome talking.
const P = {
  bg: "#F4EFE8",        // warm cream page
  surface: "#ECE3EA",   // deeper paper — summary well, code blocks
  card: "#FBF7F1",      // cards float a shade lighter than the page
  border: "#E6DEE2",    // plum hairline
  accent: "#6E4E82",    // aubergine
  accentDim: "#593E6B", // pressed aubergine
  accentSoft: "#EBE1F0", // pale plum wash — active chip backgrounds
  text: "#221E24",      // ink — near-black, violet cast
  muted: "#8E8690",     // plum-grey sub
  mutedLight: "#6E6675", // darker sub, for "more legible" cases
  pill: "#ECE6EE",      // chip resting background
  danger: "#B0566E",    // muted rose-clay (sits with the highlight rose)
};

// Highlight palette (Allysa's call, 2026-12-09): a small set of MUTED tones,
// each tuned to read as "ours" on the cream page — not loud marker colors.
// `wash` tints behind body text (light enough to read through); `bar` is the
// solid margin/pill mark. The color is stored on each highlight and travels
// from the reader marks into both highlight lists, where the hue is wayfinding.
const HL_COLORS = {
  amber: { bar: "#C0912E", wash: "rgba(192,145,46,.26)" },
  sage:  { bar: "#7E9560", wash: "rgba(126,149,96,.30)" },
  sky:   { bar: "#5E8AAE", wash: "rgba(94,138,174,.26)" },
  rose:  { bar: "#B96A84", wash: "rgba(185,106,132,.24)" },
};
const HL_ORDER = ["amber", "sage", "sky", "rose"];
const DEFAULT_HL = "amber";
const hlTone = (name) => (name && HL_COLORS[name] ? name : DEFAULT_HL);

// Categories are user-editable (add/rename/delete) and persisted alongside
// items. "Other" is the fixed fallback — items whose category gets deleted
// land there — so it can't be renamed or removed.
const FALLBACK_CAT = "Other";
const DEFAULT_CATEGORIES = [
  { name: "Tech", color: "#5F7D55" }, { name: "Science", color: "#47786A" },
  { name: "Business", color: "#7A6B33" }, { name: "Politics", color: "#AE5F51" },
  { name: "Culture", color: "#A66B70" }, { name: "Health", color: "#4F8A57" },
  { name: FALLBACK_CAT, color: "#6B6F60" },
];
// Colors handed to new categories, first unused wins.
// moss · eucalyptus · dried gold · clay rose · blossom · fern ·
// rain blue · olive · bark · amber · meadow · dried herb
const CAT_PALETTE = [
  "#5F7D55", "#47786A", "#7A6B33", "#AE5F51", "#A66B70", "#4F8A57",
  "#5A7A8C", "#6E7F3C", "#9B6B44", "#9C6F38", "#587F42", "#736D41",
];
// Persisted categories may still carry colors from the three earlier
// palettes (vivid, lavender, warm) — remap them to their botanical
// equivalents once, on load. User-picked custom colors pass through.
const BOTANICAL_COLOR_MAP = {
  // vivid era          // lavender era       // warm era
  "#9B6DFF": "#5F7D55", "#A895DC": "#5F7D55", "#D08B6E": "#5F7D55",
  "#34C78A": "#47786A", "#85C9AB": "#47786A", "#9CBB98": "#47786A",
  "#F5A623": "#7A6B33", "#DDB77E": "#7A6B33", "#D6B37C": "#7A6B33",
  "#E05A5A": "#AE5F51", "#D2908B": "#AE5F51", "#C98277": "#AE5F51",
  "#FF7EB3": "#A66B70", "#E3A8C3": "#A66B70", "#D3A5A5": "#A66B70",
  "#52CCCC": "#4F8A57", "#8CC5C5": "#4F8A57", "#8FBCAD": "#4F8A57",
  "#6B6478": "#6B6F60", "#8A8496": "#6B6F60", "#9A9186": "#6B6F60",
  "#5A8DE0": "#5A7A8C", "#8FA8D8": "#5A7A8C", "#8FA9B8": "#5A7A8C",
  "#B8CC52": "#6E7F3C", "#BDC98B": "#6E7F3C", "#A9B78A": "#6E7F3C",
  "#E08A5A": "#9B6B44", "#D9A183": "#9B6B44", "#C9A288": "#9B6B44",
  "#C77DFF": "#9C6F38", "#C3A2DE": "#9C6F38", "#B58B67": "#9C6F38",
  "#4AC7A0": "#587F42", "#8BC5AF": "#587F42", "#9FB3A3": "#587F42",
  "#E0C04A": "#736D41", "#D5C285": "#736D41", "#D6C48F": "#736D41",
};
// Website categories: single-pick, exactly like article categories — every
// site has one, "Other" is the fixed fallback. Allysa's own set as defaults.
const OTHER_COLOR = "#6B6F60";
const DEFAULT_SITE_CATS = [
  { name: "Interesting", color: "#5F7D55" }, { name: "Useful", color: "#47786A" },
  { name: "Fun", color: "#7A6B33" }, { name: "Weird", color: "#A66B70" },
  { name: "Useless", color: "#5A7A8C" },
  { name: FALLBACK_CAT, color: OTHER_COLOR },
];

function botanicalCats(cats) {
  return cats.map((c) => ({ ...c, color: BOTANICAL_COLOR_MAP[(c.color || "").toUpperCase()] || c.color }));
}
function catColor(cats, name) {
  const c = cats.find((c) => c.name === name);
  return c ? c.color : P.muted;
}
function nextCatColor(cats) {
  const used = new Set(cats.map((c) => c.color));
  return CAT_PALETTE.find((c) => !used.has(c)) || CAT_PALETTE[cats.length % CAT_PALETTE.length];
}

function timeAgo(iso) {
  const d = Date.now() - new Date(iso).getTime();
  const m = Math.floor(d / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
function getDomain(url) {
  try { return new URL(url).hostname.replace("www.", ""); } catch { return url; }
}
function readTime(text) {
  return Math.max(1, Math.round(text.trim().split(/\s+/).length / 200));
}

// Article HTML → plain text for search. Tag-stripping by regex is fine here:
// the content is DOMPurify-sanitized on render, this only feeds matching.
function stripHtml(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|#0?39|nbsp);/g, " ");
}

// Every term must appear somewhere (AND search) — matches how people narrow.
function searchTerms(q) {
  return q.trim().toLowerCase().split(/\s+/).filter(Boolean);
}
function matchesTerms(text, terms) {
  return terms.every((t) => text.includes(t));
}

// "google.com" pasted without a scheme is still obviously a URL — add
// https:// so bookmarks work as tap targets.
function normalizeUrl(url) {
  const u = url.trim();
  if (!u) return "";

  const candidate = /^https?:\/\//i.test(u) ? u : `https://${u}`;
  try {
    const parsed = new URL(candidate);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== "http:" && protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

// Stable tile color for a bookmark, derived from its domain.
function domainColor(url) {
  const d = getDomain(url);
  let h = 0;
  for (const ch of d) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return CAT_PALETTE[h % CAT_PALETTE.length];
}

// Title when extraction has nothing better: hostname for a bare URL,
// otherwise the first non-empty line of the clipped text.
function localTitle(content) {
  const line = content.trim().split("\n").map((l) => l.trim()).find(Boolean) || "";
  const title = /^https?:\/\/\S+$/i.test(line)
    ? getDomain(line)
    : line.replace(/\s+/g, " ").slice(0, 80);
  return title || "Untitled";
}

// Fetches + extracts the readable article server-side (api/extract.js).
// Never throws. status "failed" means the server answered and extraction
// genuinely can't happen (paywall, JS-only site) — don't retry. "offline"
// means we couldn't reach the server at all: save the link now, extract
// later (retryPendingExtracts picks these up when the connection returns).
async function extractArticle(url) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { status: "offline", article: null };
  }
  try {
    const res = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) return { status: "failed", article: null };
    const article = await res.json();
    // A metadata-only result (JS-rendered site, paywall) still carries the
    // real title + description — worth keeping even without full text.
    return { status: "ok", article: (article.textContent || article.title) ? article : null };
  } catch {
    return { status: "offline", article: null };
  }
}

// Image URLs referenced by an article body — what the SW needs to prefetch
// so the piece reads whole offline. Regex over the raw HTML is fine here:
// this only feeds fetch targets, rendering still goes through DOMPurify.
function imageUrls(html, cap = 20) {
  const urls = [];
  const re = /<img[^>]+src=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) && urls.length < cap) {
    if (/^https?:\/\//i.test(m[1])) urls.push(m[1]);
  }
  return urls;
}

// Ask the service worker to pull an article's images into its offline cache.
// Fire-and-forget: no SW (dev, first visit, unsupported) → reading online
// still works, images just won't be there offline.
function warmArticleImages(html) {
  if (!html || !("serviceWorker" in navigator)) return;
  const urls = imageUrls(html);
  if (!urls.length) return;
  navigator.serviceWorker.ready
    .then((reg) => reg.active && reg.active.postMessage({ type: "CACHE_IMAGES", urls }))
    .catch(() => {});
}

// Live online/offline flag — drives the header pill, the save-sheet hint,
// and keeps sync from burning attempts (and error states) while offline.
function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return online;
}

// ── Highlights ────────────────────────────────────────────────────────────────
// A highlight is {id, text, start, createdAt, color, note}, stored on its
// article item — it rides the existing per-item sync exactly like reading
// progress. `color` is a key into HL_COLORS (default amber); `note` is the
// user's annotation ("" when none). Older highlights lack both and degrade
// gracefully: no color → amber, no note → no bubble. `start`
// is the character offset of the selection inside the reader body's
// concatenated text, so the same phrase appearing twice marks the right
// occurrence. On re-apply the offset is verified against `text`; if the
// article was re-extracted and shifted, the first occurrence is used, and a
// passage that vanished entirely just doesn't mark (it still lists fine).

// Every text node under root, with its offset into the concatenated text.
function bodyTextNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let text = "";
  while (walker.nextNode()) {
    nodes.push({ node: walker.currentNode, start: text.length });
    text += walker.currentNode.data;
  }
  return { nodes, text };
}

// Character offset of a DOM point inside root — a range from root's start to
// the point stringifies to exactly the text before it.
function globalOffset(root, container, offset) {
  const r = document.createRange();
  r.selectNodeContents(root);
  try { r.setEnd(container, offset); } catch { return null; }
  return r.toString().length;
}

// The current selection as {text, start}, if it's non-empty and entirely
// inside root — otherwise null (nothing to offer a Highlight button for).
function selectionInfo(root) {
  if (!root || typeof window.getSelection !== "function") return null;
  const s = window.getSelection();
  if (!s || s.rangeCount === 0 || s.isCollapsed) return null;
  const r = s.getRangeAt(0);
  if (!root.contains(r.commonAncestorContainer)) return null;
  const start = globalOffset(root, r.startContainer, r.startOffset);
  const end = globalOffset(root, r.endContainer, r.endOffset);
  if (start == null || end == null || end <= start) return null;
  const text = bodyTextNodes(root).text.slice(start, end);
  if (!text.trim()) return null;
  return { text, start };
}

// A mark's classes encode its tone (wash color) and whether it carries a note
// (a bottom rule in the tone's bar color). Recomputed whenever the highlight
// changes, so recolor / annotate shows live without re-wrapping the range.
function markClass(hl) {
  const tone = hlTone(hl.color);
  return `rl-hl rl-hl-${tone}` + (hl.note ? ` rl-note-${tone}` : "");
}

// Wrap a highlight's range in <mark data-hl> elements — one per text node it
// crosses (a single element can't span element boundaries). Segments are
// processed last-to-first so splitting a node never invalidates the offsets
// of the ones still to do. Wrapping doesn't change the text content, so
// other highlights' offsets stay stable.
function wrapHighlight(root, hl) {
  const { nodes, text } = bodyTextNodes(root);
  let start = hl.start;
  if (text.slice(start, start + hl.text.length) !== hl.text) {
    start = text.indexOf(hl.text);
    if (start < 0) return;
  }
  const end = start + hl.text.length;
  const segs = [];
  for (const { node, start: ns } of nodes) {
    const from = Math.max(start, ns);
    const to = Math.min(end, ns + node.data.length);
    if (from < to) segs.push({ node, from: from - ns, to: to - ns });
  }
  for (const { node, from, to } of segs.reverse()) {
    const target = from > 0 ? node.splitText(from) : node;
    if (to - from < target.data.length) target.splitText(to - from);
    const mark = document.createElement("mark");
    mark.className = markClass(hl);
    mark.setAttribute("data-hl", String(hl.id));
    target.parentNode.insertBefore(mark, target);
    mark.appendChild(target);
  }
}

function unwrapMark(m) {
  const parent = m.parentNode;
  while (m.firstChild) parent.insertBefore(m.firstChild, m);
  parent.removeChild(m);
  parent.normalize();
}

// Bring the DOM's marks in line with the item's highlights: unwrap deleted
// ones, wrap missing ones. Idempotent — safe to run on every change.
function syncHighlightMarks(root, highlights) {
  if (!root) return;
  const want = new Map((highlights || []).map((h) => [String(h.id), h]));
  const present = new Set();
  for (const m of Array.from(root.querySelectorAll("mark[data-hl]"))) {
    const id = m.getAttribute("data-hl");
    const h = want.get(id);
    if (h) { present.add(id); m.className = markClass(h); } // keep tone/note current
    else unwrapMark(m);
  }
  for (const [id, h] of want) {
    if (!present.has(id)) wrapHighlight(root, h);
  }
}

// ── Icons (stroke only, no fill) ──────────────────────────────────────────────
function Ico({ d, size = 20, color = P.muted, strokeWidth = 1.5 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {Array.isArray(d) ? d.map((p, i) => <path key={i} d={p} />) : <path d={d} />}
    </svg>
  );
}

const ICONS = {
  plus: "M12 5v14M5 12h14",
  arrow: "M19 12H5M12 19l-7-7 7-7",
  x: "M18 6L6 18M6 6l12 12",
  check: "M20 6L9 17l-5-5",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
  link: ["M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"],
  bookmark: ["M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"],
  eye: ["M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z", "M12 9a3 3 0 100 6 3 3 0 000-6z"],
  share: "M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13",
  grid: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M14 14h7v7h-7z", "M3 14h7v7H3z"],
  pencil: ["M17 3a2.83 2.83 0 014 4L7.5 20.5 2 22l1.5-5.5L17 3z"],
  copy: ["M9 9h11v11H9z", "M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"],
  archive: ["M21 8v11a2 2 0 01-2 2H5a2 2 0 01-2-2V8", "M1 3h22v5H1z", "M10 12h4"],
  restore: ["M21 8v11a2 2 0 01-2 2H5a2 2 0 01-2-2V8", "M1 3h22v5H1z", "M12 18v-6", "M9 15l3 3 3-3"],
  globe: ["M12 2a10 10 0 100 20 10 10 0 000-20z", "M2 12h20", "M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"],
  user: ["M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2", "M12 3a4 4 0 100 8 4 4 0 000-8z"],
  search: ["M11 4a7 7 0 100 14 7 7 0 000-14z", "M21 21l-4.35-4.35"],
  highlighter: ["M9 11l-6 6v3h9l3-3", "M22 12l-4.6 4.6a2 2 0 01-2.8 0l-5.2-5.2a2 2 0 010-2.8L14 4l8 8z"],
  note: ["M4 4h16v12H8l-4 4z", "M8 9h8", "M8 12h5"],
  chevronR: "M9 6l6 6-6 6",
  leaf: ["M11 20A7 7 0 019.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z", "M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"],
};

// Type system (locked 2026-12-09): Space Grotesk for all chrome, labels,
// headlines, and the user's own notes; Hanken Grotesk for article reading
// text (and saved quote/highlight passages) only. Loaded from Google Fonts in
// index.html; both fall back to the system stack offline or before the
// webfont lands. HEAD replaces the old botanical system-serif wordmark.
const HEAD = "'Space Grotesk', ui-sans-serif, system-ui, -apple-system, sans-serif";
const BODY = "'Hanken Grotesk', ui-sans-serif, system-ui, -apple-system, sans-serif";

// ── Spinner ───────────────────────────────────────────────────────────────────
function Spin() {
  return <span style={{
    display: "inline-block", width: 15, height: 15,
    border: "1.5px solid rgba(34,30,36,0.18)", borderTopColor: "currentColor",
    borderRadius: "50%", animation: "spin .7s linear infinite",
  }} />;
}

// ── Category picker ──────────────────────────────────────────────────────────
// Shared by the save sheet, the reader, and the list cards: one pill per
// category, tinted with its color. `onManage` (optional) adds an "Edit" pill
// that opens the category manager.
function CategoryPicker({ cats, value, onPick, onManage }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {cats.map(({ name, color }) => {
        const active = value === name;
        return (
          <button key={name} onClick={() => onPick(name)} style={{
            background: active ? color + "26" : P.pill,
            border: `1px solid ${active ? color : P.border}`,
            color: active ? color : P.mutedLight,
            borderRadius: 20, padding: "6px 13px", fontSize: 12, fontWeight: 600,
            cursor: "pointer", whiteSpace: "nowrap", letterSpacing: "-0.1px",
          }}>{name}</button>
        );
      })}
      {onManage && (
        <button onClick={onManage} title="Edit categories" style={{
          background: "transparent", border: `1px dashed ${P.border}`,
          color: P.muted, borderRadius: 20, padding: "6px 13px",
          fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
        }}>Edit ✎</button>
      )}
    </div>
  );
}

// ── Category manager ─────────────────────────────────────────────────────────
// Rename or delete existing categories, add new ones. "Other" is the fallback
// bucket and stays fixed; deleting a category moves its items there. Also
// doubles as the website-category manager — same rows, different labels.
function CategoryManager({
  cats, counts, onAdd, onRename, onDelete, onClose,
  title = "Categories", noun = "category", fixedName = FALLBACK_CAT,
  reserved = ["all"], countNoun = "saved",
  deleteHint = (n) => `Delete (${n} items move to ${FALLBACK_CAT})`,
  footer = `Deleting a category moves its articles to ${FALLBACK_CAT}. Renaming updates them.`,
}) {
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState(null); // name being renamed
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState("");

  const validate = (name, ignore) => {
    const n = name.trim().replace(/\s+/g, " ");
    if (!n) return { error: "Name can't be empty." };
    if (n.length > 24) return { error: "Keep it under 24 characters." };
    if (reserved.includes(n.toLowerCase()))
      return { error: `"${n}" is reserved for the filter bar.` };
    if (cats.some((c) => c.name !== ignore && c.name.toLowerCase() === n.toLowerCase()))
      return { error: `"${n}" already exists.` };
    return { name: n };
  };

  const add = () => {
    const v = validate(newName);
    if (v.error) { setErr(v.error); return; }
    onAdd(v.name);
    setNewName(""); setErr("");
  };

  const rename = () => {
    if (draft.trim() === editing) { setEditing(null); setErr(""); return; }
    const v = validate(draft, editing);
    if (v.error) { setErr(v.error); return; }
    onRename(editing, v.name);
    setEditing(null); setErr("");
  };

  const inp = {
    flex: 1, background: P.bg, border: `1px solid ${P.border}`, borderRadius: 8,
    padding: "8px 10px", color: P.text, fontSize: 14, fontFamily: "inherit",
    minWidth: 0, boxSizing: "border-box",
  };
  const iconBtn = { background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(38,45,33,0.42)", zIndex: 120,
      display: "flex", flexDirection: "column", justifyContent: "flex-end",
    }}>
      <div style={{
        background: P.surface, borderRadius: "22px 22px 0 0",
        padding: "22px 20px 44px", maxHeight: "80vh", overflowY: "auto",
      }}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 20px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <span style={{ color: P.text, fontWeight: 700, fontSize: 17, letterSpacing: "-0.3px" }}>{title}</span>
          <button onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} style={iconBtn}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        {cats.map(({ name, color }) => {
          const n = counts[name] || 0;
          const fixed = fixedName !== null && name === fixedName;
          return (
            <div key={name} style={{
              display: "flex", alignItems: "center", gap: 10, padding: "10px 2px",
              borderBottom: `1px solid ${P.border}`,
            }}>
              <span style={{ width: 10, height: 10, borderRadius: 5, background: color, flexShrink: 0 }} />
              {editing === name ? (
                <>
                  <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && rename()} style={inp} />
                  <button onClick={rename} style={iconBtn} title="Save name">
                    <Ico d={ICONS.check} color={P.accent} size={18} />
                  </button>
                  <button onClick={() => { setEditing(null); setErr(""); }} style={iconBtn} title="Cancel">
                    <Ico d={ICONS.x} color={P.muted} size={16} />
                  </button>
                </>
              ) : (
                <>
                  <span style={{ color: P.text, fontSize: 14, fontWeight: 600, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {name}
                    <span style={{ color: P.muted, fontWeight: 400, marginLeft: 8, fontSize: 12 }}>
                      {n > 0 ? `${n} ${countNoun}` : ""}
                    </span>
                  </span>
                  {fixed ? (
                    <span style={{ color: P.muted, fontSize: 11 }}>default</span>
                  ) : (
                    <>
                      <button onClick={() => { setEditing(name); setDraft(name); setErr(""); }} style={iconBtn} title="Rename">
                        <Ico d={ICONS.pencil} color={P.mutedLight} size={16} />
                      </button>
                      <button onClick={() => onDelete(name)} style={iconBtn}
                        title={n > 0 ? deleteHint(n) : "Delete"}>
                        <Ico d={ICONS.trash} color={P.danger} size={16} />
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          );
        })}

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <input value={newName} onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder={`New ${noun}…`} style={inp} />
          <button onClick={add} style={{
            background: P.accent, border: "none", color: P.bg, borderRadius: 8,
            padding: "8px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0,
          }}>Add</button>
        </div>

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "10px 0 0" }}>{err}</p>}
        <p style={{ color: P.muted, fontSize: 12, margin: "12px 0 0", lineHeight: 1.5 }}>
          {footer}
        </p>
      </div>
    </div>
  );
}

// ── Add Modal ────────────────────────────────────────────────────────────────
function AddModal({ cats, onManage, onClose, onSave, prefillUrl = "" }) {
  const [tab, setTab] = useState("url");
  const [url, setUrl] = useState(prefillUrl);
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [category, setCategory] = useState(FALLBACK_CAT);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const online = useOnline();

  const save = async () => {
    const content = tab === "url" ? url : text;
    if (!content.trim()) { setErr("Nothing to save."); return; }
    setLoading(true); setErr("");
    try {
      const src = tab === "url" ? url : (source || "Clipped text");

      // URL saves: pull the article server-side with Readability — that's
      // where the title, byline, full text, and excerpt come from. No AI
      // anywhere in this path. Extraction failing is fine — we still save
      // the link, just without full text. Offline (or the server merely
      // unreachable) isn't failure: the link saves now with pendingExtract
      // set, and the text downloads itself when the connection returns.
      const r = tab === "url"
        ? await extractArticle(url.trim())
        : { status: "ok", article: null };
      const article = r.article;

      onSave({
        id: (Date.now() + Math.random()).toString(36),
        raw: tab === "url" ? "" : content,
        url: tab === "url" ? url.trim() : "",
        source: src,
        title: (article && article.title) || localTitle(content),
        byline: (article && article.byline) || "",
        siteName: (article && article.siteName) || "",
        content: (article && article.content) || "",
        // The picked category may have been renamed/deleted via the manager
        // while this sheet was open — fall back rather than save a ghost.
        category: cats.some(c => c.name === category) ? category : FALLBACK_CAT,
        summary: (article && article.excerpt) || "",
        savedAt: new Date().toISOString(),
        read: false,
        readTime: readTime((article && article.textContent) || content),
        extracted: !!(article && article.content),
        pendingExtract: tab === "url" && r.status === "offline",
      });
    } catch {
      setErr("Couldn't process — try again.");
    }
    setLoading(false);
  };

  const inp = {
    width: "100%", background: P.bg, border: `1px solid ${P.border}`,
    borderRadius: 10, padding: "12px 14px", color: P.text, fontSize: 15,
    resize: "none", boxSizing: "border-box", fontFamily: "inherit",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(38,45,33,0.42)", zIndex: 100,
      display: "flex", flexDirection: "column", justifyContent: "flex-end"
    }}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: "22px 20px 44px" }}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 20px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <span style={{ color: P.text, fontWeight: 700, fontSize: 17, letterSpacing: "-0.3px" }}>Save for later</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 6, marginBottom: 18, background: P.bg, borderRadius: 10, padding: 3 }}>
          {["url", "text"].map(t => (
            <button key={t} onClick={() => setTab(t)} style={{
              flex: 1, padding: "8px 0", borderRadius: 8, border: "none", cursor: "pointer",
              background: tab === t ? P.accent : "transparent",
              color: tab === t ? P.bg : P.muted, fontWeight: 600, fontSize: 13,
            }}>{t === "url" ? "URL" : "Text clip"}</button>
          ))}
        </div>

        {tab === "url"
          ? <>
              <textarea value={url} onChange={e => setUrl(e.target.value)}
                placeholder="https://…" rows={2} style={inp} />
              {!online && (
                <p style={{ color: P.mutedLight, fontSize: 12, margin: "8px 0 0", lineHeight: 1.5 }}>
                  You're offline — the link saves now, the article text downloads
                  itself when you're back online.
                </p>
              )}
            </>
          : <>
              <textarea value={text} onChange={e => setText(e.target.value)}
                placeholder="Paste the text you want to save…" rows={5} style={inp} />
              <input value={source} onChange={e => setSource(e.target.value)}
                placeholder="Source (optional)" style={{ ...inp, marginTop: 8, resize: undefined }} />
            </>
        }

        <p style={{
          color: P.muted, fontSize: 11, fontWeight: 700, letterSpacing: "0.07em",
          textTransform: "uppercase", margin: "16px 0 8px",
        }}>Category</p>
        <CategoryPicker cats={cats} value={category} onPick={setCategory} onManage={onManage} />

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "8px 0 0" }}>{err}</p>}

        <button onClick={save} disabled={loading} style={{
          marginTop: 14, width: "100%", padding: "14px 0", borderRadius: 13, border: "none",
          background: loading ? P.border : P.accent,
          color: loading ? P.text : P.bg, fontWeight: 700, fontSize: 15, cursor: loading ? "default" : "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
          letterSpacing: "-0.2px",
        }}>
          {loading ? <><Spin /> {tab === "url" ? "Extracting…" : "Saving…"}</> : "Save"}
        </button>
      </div>
    </div>
  );
}

// ── Quote sheet ──────────────────────────────────────────────────────────────
// Quotes are plain text + who said it — no URL, no category. They live in
// their own store, apart from the reading list. Pass `quote` to edit an
// existing one in place (keeps its id + savedAt).
function QuoteModal({ quote, onClose, onSave }) {
  const [text, setText] = useState(quote ? quote.text : "");
  const [by, setBy] = useState(quote ? quote.by : "");
  const [err, setErr] = useState("");

  const save = () => {
    if (!text.trim()) { setErr("Nothing to save."); return; }
    onSave({
      ...(quote || {
        id: (Date.now() + Math.random()).toString(36),
        savedAt: new Date().toISOString(),
      }),
      text: text.trim(),
      by: by.trim(),
    });
  };

  const inp = {
    width: "100%", background: P.bg, border: `1px solid ${P.border}`,
    borderRadius: 10, padding: "12px 14px", color: P.text, fontSize: 15,
    resize: "none", boxSizing: "border-box", fontFamily: "inherit",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(38,45,33,0.42)", zIndex: 100,
      display: "flex", flexDirection: "column", justifyContent: "flex-end"
    }}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: "22px 20px 44px" }}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 20px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <span style={{ color: P.text, fontWeight: 700, fontSize: 17, letterSpacing: "-0.3px" }}>
            {quote ? "Edit quote" : "Save a quote"}
          </span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        <textarea value={text} onChange={e => setText(e.target.value)}
          placeholder="Paste or type the quote…" rows={5} style={inp} />
        <input value={by} onChange={e => setBy(e.target.value)}
          placeholder="Who it's by (optional)" style={{ ...inp, marginTop: 8, resize: undefined }} />

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "8px 0 0" }}>{err}</p>}

        <button onClick={save} style={{
          marginTop: 14, width: "100%", padding: "14px 0", borderRadius: 13, border: "none",
          background: P.accent, color: P.bg, fontWeight: 700, fontSize: 15, cursor: "pointer",
          letterSpacing: "-0.2px",
        }}>{quote ? "Save changes" : "Save quote"}</button>
      </div>
    </div>
  );
}

// ── Quote card ───────────────────────────────────────────────────────────────
function QuoteCard({ quote, onEdit, onDelete }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const line = quote.by ? `“${quote.text}” — ${quote.by}` : `“${quote.text}”`;
    try {
      await navigator.clipboard.writeText(line);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable — ignore */ }
  };

  return (
    <div style={{
      background: P.card, borderRadius: 14, padding: "16px 18px", marginBottom: 10,
      border: `1px solid ${P.border}`,
    }}>
      <span aria-hidden="true" style={{
        display: "block", color: P.accent, fontSize: 26, lineHeight: "16px",
        fontFamily: BODY, fontWeight: 700, opacity: 0.7, marginBottom: 2,
      }}>“</span>
      <p style={{
        color: P.text, fontSize: 16, lineHeight: 1.65, margin: "0 0 10px",
        fontFamily: BODY, whiteSpace: "pre-wrap",
      }}>
        {quote.text}
      </p>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{
          color: P.mutedLight, fontSize: 13, fontWeight: 600, flex: 1,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>
          {quote.by ? `— ${quote.by}` : ""}
        </span>
        <span style={{ color: P.muted, fontSize: 12, flexShrink: 0 }}>{timeAgo(quote.savedAt)}</span>
        <button onClick={copy} title="Copy quote" aria-label="Copy quote"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
          {copied
            ? <Ico d={ICONS.check} color={P.accent} size={16} />
            : <Ico d={ICONS.copy} color={P.mutedLight} size={16} />}
        </button>
        <button onClick={onEdit} title="Edit quote" aria-label="Edit quote"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
          <Ico d={ICONS.pencil} color={P.mutedLight} size={16} />
        </button>
        <button onClick={onDelete} title="Delete quote" aria-label="Delete quote"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
          <Ico d={ICONS.trash} color={P.danger} size={16} />
        </button>
      </div>
    </div>
  );
}

// ── Highlight colour swatches ──────────────────────────────────────────────────
// The four tuned tones as a pickable row. Used in the reader selection popover
// (create in a colour) and the tapped-mark menu (recolour). The chosen tone is
// ringed. Compact by default so it fits a popover.
function SwatchRow({ value, onPick, size = 26 }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      {HL_ORDER.map((tone) => {
        const on = value === tone;
        return (
          <button key={tone} onClick={() => onPick(tone)} title={tone} aria-label={`Highlight ${tone}`}
            style={{
              width: size, height: size, borderRadius: "50%", cursor: "pointer",
              background: HL_COLORS[tone].bar,
              border: on ? `2px solid ${P.bg}` : "2px solid transparent",
              boxShadow: on ? `0 0 0 2px ${HL_COLORS[tone].bar}` : "none",
              padding: 0, flexShrink: 0,
            }} />
        );
      })}
    </div>
  );
}

// ── Note editor ────────────────────────────────────────────────────────────────
// A tiny sheet for annotating a highlight. The note renders in Space Grotesk
// (chrome) everywhere so it always reads as the user's voice, not the article's.
function NoteModal({ note = "", quote = "", onClose, onSave }) {
  const [text, setText] = useState(note);
  return (
    <div onClick={onClose} style={{
      position: "fixed", inset: 0, zIndex: 90, background: "rgba(34,30,36,0.45)",
      display: "flex", alignItems: "flex-end", justifyContent: "center",
    }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: "100%", maxWidth: 520, background: P.bg,
        borderTopLeftRadius: 20, borderTopRightRadius: 20,
        padding: "18px 18px calc(env(safe-area-inset-bottom, 0px) + 18px)",
        boxShadow: "0 -8px 30px rgba(34,30,36,0.22)",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <span style={{ fontWeight: 700, fontSize: 15, color: P.text }}>Note</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>
        {quote && (
          <p style={{
            color: P.mutedLight, fontSize: 13.5, lineHeight: 1.5, margin: "0 0 12px",
            fontFamily: BODY, fontStyle: "italic",
            display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden",
          }}>“{quote}”</p>
        )}
        <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)}
          placeholder="Your thought on this passage…" rows={4} style={{
            width: "100%", background: P.card, border: `1px solid ${P.border}`,
            borderRadius: 12, padding: "11px 13px", color: P.text, fontSize: 15,
            lineHeight: 1.5, resize: "none", boxSizing: "border-box", fontFamily: "inherit",
          }} />
        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          {note && (
            <button onClick={() => { onSave(""); onClose(); }} style={{
              background: P.pill, border: `1px solid ${P.border}`, color: P.danger,
              borderRadius: 11, padding: "11px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer",
            }}>Remove</button>
          )}
          <button onClick={() => { onSave(text.trim()); onClose(); }} style={{
            flex: 1, background: P.accent, border: "none", color: "#FFF",
            borderRadius: 11, padding: "11px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer",
          }}>Save note</button>
        </div>
      </div>
    </div>
  );
}

// ── Highlight row ───────────────────────────────────────────────────────────────
// One highlighted passage in a list (per-article or global). The quote sits in
// Hanken (article body) behind the tone's wash with a solid bar at the left;
// the note (if any) and all chrome are Space Grotesk. Tapping the quote jumps
// to the passage. `showArticle` adds the article title (used in a flat list;
// the global screen groups by article instead, so it omits it).
function HighlightRow({ h, showArticle, onJump, onCopy, onDelete, onEditNote }) {
  const [copied, setCopied] = useState(false);
  const tone = HL_COLORS[hlTone(h.color)];
  const act = (fn) => (e) => { e.stopPropagation(); fn(); };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`“${h.text}” — ${h.itemTitle || ""}`.trim());
      setCopied(true); setTimeout(() => setCopied(false), 1500);
      if (onCopy) onCopy(h);
    } catch { /* clipboard unavailable — ignore */ }
  };
  return (
    <div style={{
      background: P.card, borderRadius: 14, padding: "14px 16px", marginBottom: 10,
      border: `1px solid ${P.border}`,
    }}>
      <p onClick={onJump} style={{
        color: P.text, fontSize: 15.5, lineHeight: 1.6, margin: 0,
        fontFamily: BODY, whiteSpace: "pre-wrap", cursor: onJump ? "pointer" : "default",
        borderLeft: `3px solid ${tone.bar}`, background: tone.wash,
        padding: "6px 12px", borderRadius: "0 6px 6px 0",
        display: "-webkit-box", WebkitLineClamp: 6, WebkitBoxOrient: "vertical", overflow: "hidden",
      }}>
        {h.text}
      </p>
      {h.note && (
        <div style={{ display: "flex", gap: 7, marginTop: 10, paddingLeft: 2 }}>
          <Ico d={ICONS.note} color={P.accent} size={14} />
          <p style={{ color: P.text, fontSize: 13.5, lineHeight: 1.45, margin: 0, flex: 1, whiteSpace: "pre-wrap" }}>{h.note}</p>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
        {showArticle && (
          <span style={{
            color: P.mutedLight, fontSize: 12.5, fontWeight: 600, flex: 1,
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>{h.itemTitle}</span>
        )}
        <span style={{ color: P.muted, fontSize: 12, flexShrink: 0, flex: showArticle ? "none" : 1 }}>{timeAgo(h.createdAt)}</span>
        {onEditNote && (
          <button onClick={act(() => onEditNote(h))} title={h.note ? "Edit note" : "Add note"} aria-label={h.note ? "Edit note" : "Add note"}
            style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
            <Ico d={ICONS.note} color={h.note ? P.accent : P.mutedLight} size={16} />
          </button>
        )}
        <button onClick={act(copy)} title="Copy highlight" aria-label="Copy highlight"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
          {copied ? <Ico d={ICONS.check} color={P.accent} size={16} /> : <Ico d={ICONS.copy} color={P.mutedLight} size={16} />}
        </button>
        {onDelete && (
          <button onClick={act(() => onDelete(h))} title="Delete highlight" aria-label="Delete highlight"
            style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
            <Ico d={ICONS.trash} color={P.danger} size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

// ── Highlights screen ─────────────────────────────────────────────────────────
// The per-article list AND the global "All highlights" rescue screen, one
// component. A full-screen overlay (like the reader). `grouped` buckets rows by
// article under a category-tinted header (global); otherwise it's a flat list
// (one article). `searchable` adds its own search box — independent of the main
// header search. `onViewAll` renders the "View all highlights →" link up to the
// global screen (per-article only). `onEditNote`/`onDelete` are optional per
// surface. Tapping a row's quote fires `onJump(h)`.
function HighlightsScreen({
  title, subtitle, highlights, cats, grouped = false, searchable = false,
  onClose, onJump, onCopy, onDelete, onEditNote, onViewAll,
}) {
  const [q, setQ] = useState("");
  const terms = searchable ? searchTerms(q) : [];
  const shown = terms.length
    ? highlights.filter((h) => matchesTerms(`${h.text} ${h.note || ""} ${h.itemTitle || ""}`.toLowerCase(), terms))
    : highlights;

  // Group into [{itemId, itemTitle, itemSource, itemCategory, rows}] preserving
  // the incoming order (newest-first) of first appearance.
  const groups = [];
  if (grouped) {
    const byId = new Map();
    for (const h of shown) {
      if (!byId.has(h.itemId)) {
        const g = { itemId: h.itemId, itemTitle: h.itemTitle, itemSource: h.itemSource, itemCategory: h.itemCategory, rows: [] };
        byId.set(h.itemId, g); groups.push(g);
      }
      byId.get(h.itemId).rows.push(h);
    }
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: P.bg, zIndex: 80, overflowY: "auto" }}>
      <div style={{
        position: "sticky", top: 0, background: P.bg + "EE", backdropFilter: "blur(10px)",
        borderBottom: `1px solid ${P.border}`, zIndex: 10,
        padding: "calc(env(safe-area-inset-top, 0px) + 14px) 18px 12px",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{
              margin: 0, fontSize: 19, fontWeight: 700, letterSpacing: "-0.3px", color: P.text,
              fontFamily: HEAD, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>{title}</h1>
            {subtitle && <p style={{ margin: "2px 0 0", color: P.muted, fontSize: 12 }}>{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close highlights"
            style={{ background: P.pill, border: "none", borderRadius: 9, padding: "7px 10px", cursor: "pointer", flexShrink: 0 }}>
            <Ico d={ICONS.x} color={P.muted} size={17} />
          </button>
        </div>
        {searchable && (
          <div style={{ marginTop: 10 }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search highlights and notes…"
              aria-label="Search highlights" style={{
                width: "100%", background: P.pill, border: `1px solid ${P.border}`, borderRadius: 10,
                padding: "8px 12px", color: P.text, fontSize: 14, boxSizing: "border-box", fontFamily: "inherit",
              }} />
          </div>
        )}
        {onViewAll && (
          <button onClick={onViewAll} style={{
            marginTop: 10, background: "none", border: "none", cursor: "pointer", padding: 0,
            display: "flex", alignItems: "center", gap: 4, color: P.accent, fontSize: 13, fontWeight: 700,
          }}>
            View all highlights <Ico d={ICONS.chevronR} color={P.accent} size={14} />
          </button>
        )}
      </div>

      <div style={{ padding: "14px 14px 100px", maxWidth: 640, margin: "0 auto" }}>
        {shown.length === 0 ? (
          <div style={{ textAlign: "center", padding: "70px 24px" }}>
            <div style={{ marginBottom: 14, opacity: 0.4 }}><Ico d={ICONS.highlighter} color={P.muted} size={40} /></div>
            <p style={{ color: P.text, fontWeight: 700, fontSize: 16, margin: "0 0 8px" }}>
              {terms.length ? "No matches" : "No highlights yet"}
            </p>
            <p style={{ color: P.muted, fontSize: 14, margin: 0, lineHeight: 1.6 }}>
              {terms.length ? "Try different words." : "Select a passage while reading and pick a colour — it lands here."}
            </p>
          </div>
        ) : grouped ? (
          groups.map((g) => {
            const cc = catColor(cats, g.itemCategory);
            return (
              <div key={g.itemId} style={{ marginBottom: 22 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 2px 10px", flexWrap: "wrap" }}>
                  {g.itemCategory && (
                    <span style={{
                      background: cc + "1A", color: cc, borderRadius: 4, padding: "2px 7px",
                      fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase",
                    }}>{g.itemCategory}</span>
                  )}
                  <span style={{ color: P.text, fontSize: 14, fontWeight: 700, letterSpacing: "-0.2px" }}>{g.itemTitle}</span>
                  {g.itemSource && <span style={{ color: P.muted, fontSize: 12 }}>{getDomain(g.itemSource)}</span>}
                </div>
                {g.rows.map((h) => (
                  <HighlightRow key={`${h.itemId}:${h.id}`} h={h} showArticle={false}
                    onJump={onJump ? () => onJump(h) : null}
                    onCopy={onCopy} onDelete={onDelete} onEditNote={onEditNote} />
                ))}
              </div>
            );
          })
        ) : (
          shown.map((h) => (
            <HighlightRow key={`${h.itemId}:${h.id}`} h={h} showArticle={false}
              onJump={onJump ? () => onJump(h) : null}
              onCopy={onCopy} onDelete={onDelete} onEditNote={onEditNote} />
          ))
        )}
      </div>
    </div>
  );
}

// ── Archive options ──────────────────────────────────────────────────────────
// Two-tier archive: "revisit" for pieces worth coming back to, "history" for
// done-with-it reads kept only as a record. Shared by cards and the reader.
const ARCHIVE_KINDS = [
  { kind: "revisit", label: "Revisit", hint: "might come back to it" },
  { kind: "history", label: "History", hint: "done with it, keep the record" },
];

function ArchiveOptions({ onPick }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {ARCHIVE_KINDS.map(({ kind, label, hint }) => (
        <button key={kind} onClick={() => onPick(kind)} style={{
          background: P.pill, border: `1px solid ${P.border}`, color: P.mutedLight,
          borderRadius: 20, padding: "6px 13px", fontSize: 12, fontWeight: 600,
          cursor: "pointer", whiteSpace: "nowrap", letterSpacing: "-0.1px",
          display: "flex", alignItems: "center", gap: 5,
        }}>
          <Ico d={ICONS.archive} color={P.mutedLight} size={13} />
          {label}
          <span style={{ color: P.muted, fontWeight: 400 }}>· {hint}</span>
        </button>
      ))}
    </div>
  );
}

// ── Bookmark sheet (websites + links) ────────────────────────────────────────
// Websites and links are plain bookmarks: a URL, a name, an optional note.
// No categories, no extraction — but if the name is left blank on a new save,
// the extract endpoint fills in the page's real title (fallback: the domain).
// Pass `item` to edit in place (keeps id + savedAt; no fetch on edit).
// Pass `cats` (websites) to add a single-pick category row, article-style.
function BookmarkModal({ kind, item, onClose, onSave, cats, onManage }) {
  const noun = kind === "site" ? "website" : "link";
  const [url, setUrl] = useState(item ? item.url : "");
  const [title, setTitle] = useState(item ? item.title : "");
  const [note, setNote] = useState(item ? item.note || "" : "");
  const [category, setCategory] = useState(item ? item.category || FALLBACK_CAT : FALLBACK_CAT);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    const u = normalizeUrl(url);
    if (!u) { setErr("Nothing to save."); return; }
    try { new URL(u); } catch { setErr("That doesn't look like a URL."); return; }
    setLoading(true); setErr("");
    let name = title.trim();
    if (!name && !item) {
      const { article } = await extractArticle(u);
      name = (article && article.title) || "";
    }
    onSave({
      ...(item || {
        id: (Date.now() + Math.random()).toString(36),
        savedAt: new Date().toISOString(),
      }),
      url: u,
      title: name || getDomain(u),
      note: note.trim(),
      // The picked category may have been renamed/deleted via the manager
      // while this sheet was open — fall back rather than save a ghost.
      ...(cats ? { category: cats.some((c) => c.name === category) ? category : FALLBACK_CAT } : {}),
    });
    setLoading(false);
  };

  const inp = {
    width: "100%", background: P.bg, border: `1px solid ${P.border}`,
    borderRadius: 10, padding: "12px 14px", color: P.text, fontSize: 15,
    resize: "none", boxSizing: "border-box", fontFamily: "inherit",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(38,45,33,0.42)", zIndex: 100,
      display: "flex", flexDirection: "column", justifyContent: "flex-end"
    }}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: "22px 20px 44px" }}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 20px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <span style={{ color: P.text, fontWeight: 700, fontSize: 17, letterSpacing: "-0.3px" }}>
            {item ? `Edit ${noun}` : `Save a ${noun}`}
          </span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        <textarea value={url} onChange={e => setUrl(e.target.value)}
          placeholder="https://…" rows={2} style={inp} />
        <input value={title} onChange={e => setTitle(e.target.value)}
          placeholder={item ? "Name" : "Name (optional — auto-filled from the page)"}
          style={{ ...inp, marginTop: 8, resize: undefined }} />
        <input value={note} onChange={e => setNote(e.target.value)}
          placeholder="Note (optional)" style={{ ...inp, marginTop: 8, resize: undefined }} />

        {cats && (
          <>
            <p style={{
              color: P.muted, fontSize: 11, fontWeight: 700, letterSpacing: "0.07em",
              textTransform: "uppercase", margin: "16px 0 8px",
            }}>Category</p>
            <CategoryPicker cats={cats} value={category} onPick={setCategory} onManage={onManage} />
          </>
        )}

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "8px 0 0" }}>{err}</p>}

        <button onClick={save} disabled={loading} style={{
          marginTop: 14, width: "100%", padding: "14px 0", borderRadius: 13, border: "none",
          background: loading ? P.border : P.accent,
          color: loading ? P.text : P.bg, fontWeight: 700, fontSize: 15,
          cursor: loading ? "default" : "pointer", letterSpacing: "-0.2px",
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
        }}>
          {loading ? <><Spin /> Saving…</> : item ? "Save changes" : `Save ${noun}`}
        </button>
      </div>
    </div>
  );
}

// ── Bookmark card (websites + links) ─────────────────────────────────────────
// The whole card is a link — tapping it opens the site. Edit/copy/delete are
// explicit buttons that don't navigate. Pass `cats` (websites) to show the
// item's category pill — tappable, recategorize straight from the card,
// exactly like article cards.
function BookmarkCard({ item, onEdit, onDelete, cats, onSetCategory }) {
  const [copied, setCopied] = useState(false);
  const [picking, setPicking] = useState(false);
  const color = domainColor(item.url);
  const domain = getDomain(item.url);
  const cc = cats ? catColor(cats, item.category) : null;

  const act = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard unavailable — ignore */ }
  };

  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" style={{
      display: "flex", gap: 12, alignItems: "flex-start", textDecoration: "none",
      background: P.card, borderRadius: 14, padding: "14px 16px", marginBottom: 10,
      border: `1px solid ${P.border}`,
    }}>
      <span aria-hidden="true" style={{
        width: 38, height: 38, borderRadius: 10, background: color + "26",
        color, display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 17, fontWeight: 800, flexShrink: 0, textTransform: "uppercase",
        border: `1px solid ${color}44`, marginTop: 2,
      }}>
        {(item.title || domain).trim().charAt(0)}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        {cats && (
          <span style={{ display: "flex", marginBottom: 5 }}>
            <button title="Change category" onClick={act(() => setPicking(v => !v))}
              style={{
                background: cc + "1A", color: cc, borderRadius: 4, padding: "2px 7px",
                fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase",
                whiteSpace: "nowrap", border: `1px solid ${picking ? cc : "transparent"}`,
                cursor: "pointer", display: "flex", alignItems: "center", gap: 3,
              }}>
              {item.category}
              <span style={{ fontSize: 8, opacity: 0.7 }}>{picking ? "▲" : "▼"}</span>
            </button>
          </span>
        )}
        {picking && cats && (
          <span onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
            style={{ display: "block", margin: "2px 0 8px" }}>
            <CategoryPicker cats={cats} value={item.category}
              onPick={(c) => { onSetCategory(c); setPicking(false); }} />
          </span>
        )}
        <span style={{
          display: "block", color: P.text, fontWeight: 700, fontSize: 15,
          lineHeight: 1.3, letterSpacing: "-0.2px", overflow: "hidden",
          textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>{item.title}</span>
        <span style={{
          display: "block", color: P.muted, fontSize: 12, marginTop: 2,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>{domain} · {timeAgo(item.savedAt)}</span>
        {item.note && (
          <span style={{ display: "block", color: P.mutedLight, fontSize: 13, lineHeight: 1.5, marginTop: 5 }}>
            {item.note}
          </span>
        )}
      </span>
      <span style={{ display: "flex", gap: 2, flexShrink: 0, marginTop: 4 }}>
        <button onClick={act(copy)} title="Copy URL" aria-label="Copy URL"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
          {copied
            ? <Ico d={ICONS.check} color={P.accent} size={15} />
            : <Ico d={ICONS.copy} color={P.mutedLight} size={15} />}
        </button>
        <button onClick={act(onEdit)} title="Edit" aria-label="Edit"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
          <Ico d={ICONS.pencil} color={P.mutedLight} size={15} />
        </button>
        <button onClick={act(onDelete)} title="Delete" aria-label="Delete"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
          <Ico d={ICONS.trash} color={P.danger} size={15} />
        </button>
      </span>
    </a>
  );
}

// ── Reader ────────────────────────────────────────────────────────────────────
function Reader({ item, cats, onClose, onToggleRead, onDelete, onSetCategory, onManage, onArchive, onRestore, onProgress, onAddHighlight, onRemoveHighlight, onSetHighlight, onViewAllHighlights, scrollToHl }) {
  const cc = catColor(cats, item.category);
  const [copied, setCopied] = useState(false);
  const [pickingCat, setPickingCat] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [sel, setSel] = useState(null); // live selection inside the body
  const [hlMenu, setHlMenu] = useState(null); // id of a tapped highlight
  const [hlCopied, setHlCopied] = useState(false);
  const [showHls, setShowHls] = useState(false); // per-article highlights panel
  const [noteFor, setNoteFor] = useState(null); // highlight id being annotated

  // Reading progress: track the scroll fraction while reading, commit it when
  // the reader closes or the app goes to the background (phone lock, app
  // switch) — not on every scroll tick, which would thrash storage + sync.
  const scrollRef = useRef(null);
  const progRef = useRef(item.progress || 0);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    if (max > 0) progRef.current = Math.min(1, Math.max(0, el.scrollTop / max));
  };

  // The rendered body (article HTML or raw clip) — highlights and the
  // broken-image collapse both work on this subtree.
  const bodyRef = useRef(null);

  // Keep the DOM's <mark>s in step with the item's highlights — on open and
  // after every add/remove. Runs before the scroll restore below, so a
  // scroll-to-highlight target already exists when it looks for it.
  useEffect(() => {
    syncHighlightMarks(bodyRef.current, item.highlights);
  }, [item.highlights]);

  // Drop back exactly where she left off. A fraction of the scrollable height
  // (not a pixel offset) so it survives different screens and font metrics.
  // Opened from the Highlights tab, the tapped passage wins over progress.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const id = requestAnimationFrame(() => {
      if (scrollToHl) {
        const m = el.querySelector(`mark[data-hl="${scrollToHl}"]`);
        if (m && m.scrollIntoView) { m.scrollIntoView({ block: "center" }); return; }
      }
      if (!item.progress) return;
      const max = el.scrollHeight - el.clientHeight;
      if (max > 0) el.scrollTop = item.progress * max;
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Selecting text in the body offers the Highlight button; tapping an
  // existing mark opens its little copy/remove menu. Clearing is delayed a
  // beat: on iOS the tap on the button collapses the selection just before
  // the click lands, and the button must still be there to receive it.
  useEffect(() => {
    let t;
    const onSel = () => {
      const info = selectionInfo(bodyRef.current);
      clearTimeout(t);
      if (info) setSel(info);
      else t = setTimeout(() => setSel(null), 250);
    };
    document.addEventListener("selectionchange", onSel);
    return () => { clearTimeout(t); document.removeEventListener("selectionchange", onSel); };
  }, []);

  useEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    const onTap = (e) => {
      const m = e.target && e.target.closest && e.target.closest("mark[data-hl]");
      if (m) { setHlMenu(m.getAttribute("data-hl")); setHlCopied(false); }
    };
    root.addEventListener("click", onTap);
    return () => root.removeEventListener("click", onTap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Create a highlight in the chosen tone (default amber if none picked).
  const addHl = (color = DEFAULT_HL) => {
    if (!sel) return;
    onAddHighlight({
      id: (Date.now() + Math.random()).toString(36),
      text: sel.text,
      start: sel.start,
      createdAt: new Date().toISOString(),
      color,
      note: "",
    });
    const s = typeof window.getSelection === "function" && window.getSelection();
    if (s && s.removeAllRanges) s.removeAllRanges();
    setSel(null);
  };

  // Scroll the open reader to a highlight's mark (used by the per-article panel).
  const scrollToMark = (hlId) => {
    const el = scrollRef.current;
    const m = el && el.querySelector(`mark[data-hl="${hlId}"]`);
    if (m && m.scrollIntoView) m.scrollIntoView({ block: "center" });
  };

  // This article's highlights, enriched for the shared row/screen, newest first.
  const myHls = (item.highlights || [])
    .map((h) => ({ ...h, itemId: item.id, itemTitle: item.title, itemSource: item.source, itemCategory: item.category }))
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const noteHl = noteFor ? (item.highlights || []).find((x) => String(x.id) === String(noteFor)) : null;

  const copyHl = async (h) => {
    try {
      await navigator.clipboard.writeText(`“${h.text}” — ${item.title}`);
      setHlCopied(true);
      setTimeout(() => setHlCopied(false), 1500);
    } catch { /* clipboard unavailable — ignore */ }
  };

  useEffect(() => {
    const commit = () => onProgress(progRef.current);
    const onVis = () => { if (document.visibilityState === "hidden") commit(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); commit(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Broken images (offline, never cached) collapse instead of littering the
  // article with broken-image glyphs.
  useEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    const hide = (ev) => { ev.target.style.display = "none"; };
    const imgs = Array.from(root.querySelectorAll("img"));
    for (const img of imgs) {
      if (img.complete && img.naturalWidth === 0 && img.src) img.style.display = "none";
      img.addEventListener("error", hide);
    }
    return () => imgs.forEach((img) => img.removeEventListener("error", hide));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleShare = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: item.title, url: item.url || undefined, text: item.summary }); }
      catch { /* user cancelled share sheet — ignore */ }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(item.url || item.title);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div ref={scrollRef} onScroll={onScroll}
      style={{ position: "fixed", inset: 0, background: P.bg, zIndex: 50, overflowY: "auto" }}>
      <div style={{
        position: "sticky", top: 0, background: P.bg + "EE",
        backdropFilter: "blur(10px)", borderBottom: `1px solid ${P.border}`,
        padding: "calc(env(safe-area-inset-top, 0px) + 14px) 20px 14px", zIndex: 10
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", display: "flex", gap: 6, alignItems: "center" }}>
            <Ico d={ICONS.arrow} color={P.mutedLight} size={20} />
          </button>
          <div style={{ display: "flex", gap: 16 }}>
            {(item.highlights || []).length > 0 && (
              <button onClick={() => setShowHls(true)} title="This article's highlights" aria-label="This article's highlights"
                style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                <Ico d={ICONS.highlighter} color={P.accent} size={20} />
                <span style={{ color: P.accent, fontSize: 12, fontWeight: 700 }}>{(item.highlights || []).length}</span>
              </button>
            )}
            <button onClick={onToggleRead} title="Mark read/unread" style={{ background: "none", border: "none", cursor: "pointer" }}>
              <Ico d={ICONS.check} color={item.read ? P.accent : P.muted} size={20} />
            </button>
            {item.archive ? (
              <button onClick={onRestore} title="Restore to reading list" aria-label="Restore to reading list"
                style={{ background: "none", border: "none", cursor: "pointer" }}>
                <Ico d={ICONS.restore} color={P.accent} size={20} />
              </button>
            ) : (
              <button onClick={() => setArchiving(v => !v)} title="Archive" aria-label="Archive"
                style={{ background: "none", border: "none", cursor: "pointer" }}>
                <Ico d={ICONS.archive} color={archiving ? P.accent : P.muted} size={20} />
              </button>
            )}
            <button onClick={onDelete} title="Delete" style={{ background: "none", border: "none", cursor: "pointer" }}>
              <Ico d={ICONS.trash} color={P.danger} size={20} />
            </button>
          </div>
        </div>
        {archiving && !item.archive && (
          <div style={{ marginTop: 12 }}>
            <ArchiveOptions onPick={onArchive} />
          </div>
        )}
      </div>

      <div style={{ padding: "26px 20px 64px", maxWidth: 640, margin: "0 auto" }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
          <button onClick={() => setPickingCat(v => !v)} title="Change category" style={{
            background: cc + "1A", color: cc, borderRadius: 4, padding: "3px 8px",
            fontSize: 11, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase",
            border: `1px solid ${pickingCat ? cc : "transparent"}`, cursor: "pointer",
            display: "flex", alignItems: "center", gap: 4,
          }}>
            {item.category}
            <span style={{ fontSize: 9, opacity: 0.7 }}>{pickingCat ? "▲" : "▼"}</span>
          </button>
          {item.source && <span style={{ color: P.muted, fontSize: 13 }}>{getDomain(item.source)}</span>}
        </div>

        {pickingCat && (
          <div style={{ marginBottom: 16 }}>
            <CategoryPicker cats={cats} value={item.category}
              onPick={(c) => { onSetCategory(c); setPickingCat(false); }} onManage={onManage} />
          </div>
        )}

        <h1 style={{ color: P.text, fontSize: 24, fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.2px", margin: "0 0 12px", fontFamily: HEAD }}>
          {item.title}
        </h1>

        <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 20, color: P.muted, fontSize: 13, flexWrap: "wrap" }}>
          {item.byline && <><span style={{ color: P.mutedLight }}>{item.byline}</span><span style={{ color: P.border }}>·</span></>}
          <span>{timeAgo(item.savedAt)}</span>
          <span style={{ color: P.border }}>·</span>
          <span>{item.readTime} min read</span>
        </div>

        {item.summary && (
          <div style={{ background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12, padding: "14px 16px", marginBottom: 22 }}>
            <p style={{ color: P.mutedLight, fontSize: 14, lineHeight: 1.6, margin: 0 }}>{item.summary}</p>
          </div>
        )}

        {item.content ? (
          <div ref={bodyRef}>
            <div
              className="rl-article"
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(item.content, { FORBID_TAGS: ["style"] }),
              }}
            />
          </div>
        ) : item.raw ? (
          <div ref={bodyRef}>
            <p style={{ color: P.text, fontFamily: BODY, fontSize: 16, lineHeight: 1.7, margin: "0 0 26px", whiteSpace: "pre-wrap" }}>
              {item.raw}
            </p>
          </div>
        ) : item.pendingExtract ? (
          <p style={{ color: P.muted, fontSize: 14, lineHeight: 1.6, margin: "0 0 26px" }}>
            Saved while offline — the article text downloads itself the next
            time you're connected.
          </p>
        ) : item.url ? (
          <p style={{ color: P.muted, fontSize: 14, lineHeight: 1.6, margin: "0 0 26px" }}>
            Full text couldn't be extracted from this page (it may be paywalled
            or rendered with JavaScript). Use “Open original” below.
          </p>
        ) : null}

        <div style={{ display: "flex", gap: 10 }}>
          {item.url && (
            <a href={item.url} target="_blank" rel="noopener noreferrer" style={{
              display: "flex", alignItems: "center", gap: 6, textDecoration: "none",
              background: P.pill, border: `1px solid ${P.border}`, borderRadius: 10,
              padding: "9px 14px", color: P.mutedLight, fontSize: 13, fontWeight: 600,
            }}>
              <Ico d={ICONS.link} color={P.mutedLight} size={15} /> Open original
            </a>
          )}
          <button onClick={handleShare} style={{
            display: "flex", alignItems: "center", gap: 6,
            background: P.pill, border: `1px solid ${P.border}`, borderRadius: 10,
            padding: "9px 14px", color: P.mutedLight, fontSize: 13, fontWeight: 600, cursor: "pointer",
          }}>
            <Ico d={ICONS.share} color={P.mutedLight} size={15} /> {copied ? "Copied!" : "Share"}
          </button>
        </div>
      </div>

      {/* Selection made → pick a colour to keep it (or copy). pointerdown is
          prevented so the tap doesn't dismiss the selection before the click
          lands. Picking a swatch creates the highlight in that tone. */}
      {sel && (
        <div style={{
          position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 60,
          display: "flex", justifyContent: "center", pointerEvents: "none",
          padding: "0 16px calc(env(safe-area-inset-bottom, 0px) + 26px)",
        }}>
          <div onPointerDown={(e) => e.preventDefault()} style={{
            pointerEvents: "auto", display: "flex", alignItems: "center", gap: 14,
            background: P.text, borderRadius: 24, padding: "10px 16px",
            boxShadow: "0 6px 22px rgba(34,30,36,0.3)",
          }}>
            <div style={{ display: "flex", gap: 10 }}>
              {HL_ORDER.map((tone) => (
                <button key={tone} onClick={() => addHl(tone)} title={`Highlight ${tone}`} aria-label={`Highlight ${tone}`}
                  style={{
                    width: 28, height: 28, borderRadius: "50%", cursor: "pointer",
                    background: HL_COLORS[tone].bar, border: "2px solid rgba(255,255,255,0.25)", padding: 0,
                  }} />
              ))}
            </div>
            <span style={{ width: 1, height: 22, background: "rgba(255,255,255,0.18)" }} />
            <button onClick={async () => { await copyHl({ text: sel.text }); }} aria-label="Copy selection"
              style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
              {hlCopied ? <Ico d={ICONS.check} color="#CBB4E0" size={18} /> : <Ico d={ICONS.copy} color="#EDE7F2" size={18} />}
            </button>
          </div>
        </div>
      )}

      {/* Tapped an existing highlight → recolour, note, copy, or remove it. */}
      {!sel && hlMenu && (() => {
        const h = (item.highlights || []).find((x) => String(x.id) === hlMenu);
        if (!h) return null;
        return (
          <div style={{
            position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 60,
            display: "flex", justifyContent: "center",
            padding: "0 16px calc(env(safe-area-inset-bottom, 0px) + 26px)",
          }}>
            <div style={{
              display: "flex", flexDirection: "column", gap: 10, flex: 1, maxWidth: 440,
              background: P.card, border: `1px solid ${P.border}`, borderRadius: 16,
              padding: "12px 14px", boxShadow: "0 6px 22px rgba(34,30,36,0.25)",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{
                  color: P.text, fontSize: 13, flex: 1, minWidth: 0, fontFamily: BODY,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                }}>“{h.text}”</span>
                <button onClick={() => setHlMenu(null)} aria-label="Close highlight menu"
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
                  <Ico d={ICONS.x} color={P.muted} size={15} />
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <SwatchRow value={hlTone(h.color)} onPick={(c) => onSetHighlight(h.id, { color: c })} />
                <span style={{ flex: 1 }} />
                <button onClick={() => setNoteFor(h.id)} title={h.note ? "Edit note" : "Add note"} aria-label={h.note ? "Edit note" : "Add note"}
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
                  <Ico d={ICONS.note} color={h.note ? P.accent : P.mutedLight} size={18} />
                </button>
                <button onClick={() => copyHl(h)} title="Copy highlight" aria-label="Copy highlight"
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
                  {hlCopied ? <Ico d={ICONS.check} color={P.accent} size={18} /> : <Ico d={ICONS.copy} color={P.mutedLight} size={18} />}
                </button>
                <button onClick={() => { onRemoveHighlight(h.id); setHlMenu(null); }}
                  title="Remove highlight" aria-label="Remove highlight"
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
                  <Ico d={ICONS.trash} color={P.danger} size={18} />
                </button>
              </div>
              {h.note && (
                <p style={{ color: P.text, fontSize: 13, lineHeight: 1.45, margin: 0, paddingTop: 2 }}>{h.note}</p>
              )}
            </div>
          </div>
        );
      })()}

      {/* Per-article highlights panel (the highlighter icon up top). */}
      {showHls && (
        <HighlightsScreen
          title="Highlights"
          subtitle={`${myHls.length} in this article`}
          highlights={myHls}
          cats={cats}
          onClose={() => setShowHls(false)}
          onJump={(h) => { setShowHls(false); scrollToMark(h.id); }}
          onEditNote={(h) => setNoteFor(h.id)}
          onDelete={(h) => onRemoveHighlight(h.id)}
          onViewAll={onViewAllHighlights ? () => { setShowHls(false); onViewAllHighlights(); } : null}
        />
      )}

      {/* Annotate / edit a highlight's note. */}
      {noteHl && (
        <NoteModal note={noteHl.note || ""} quote={noteHl.text}
          onClose={() => setNoteFor(null)}
          onSave={(text) => onSetHighlight(noteHl.id, { note: text })} />
      )}
    </div>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
// The category pill is tappable: recategorize straight from the list without
// opening the reader.
function Card({ item, cats, onClick, onSetCategory, onArchive, onRestore }) {
  const cc = catColor(cats, item.category);
  const [picking, setPicking] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const archLabel = item.archive && (ARCHIVE_KINDS.find(k => k.kind === item.archive) || {}).label;
  // In-progress marker: only meaningful mid-read — finished articles flip to
  // read (which has its own badge) and barely-started ones stay clean.
  const pct = !item.read && item.progress > 0.02 && item.progress < 0.98
    ? Math.round(item.progress * 100) : 0;
  return (
    <div onClick={onClick} style={{
      background: P.card, borderRadius: 14, padding: "15px 16px", marginBottom: 10,
      cursor: "pointer", border: `1px solid ${P.border}`, opacity: item.read ? 0.55 : 1,
      transition: "opacity 0.15s",
    }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 7, flexWrap: "wrap" }}>
        <button title="Change category"
          onClick={(e) => { e.stopPropagation(); setPicking(v => !v); }}
          style={{
            background: cc + "1A", color: cc, borderRadius: 4, padding: "2px 7px",
            fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase",
            whiteSpace: "nowrap", border: `1px solid ${picking ? cc : "transparent"}`,
            cursor: "pointer", display: "flex", alignItems: "center", gap: 3,
          }}>
          {item.category}
          <span style={{ fontSize: 8, opacity: 0.7 }}>{picking ? "▲" : "▼"}</span>
        </button>
        {item.source &&
          <span style={{ color: P.muted, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 140 }}>
            {getDomain(item.source)}
          </span>
        }
        {archLabel && (
          <span style={{
            color: P.mutedLight, fontSize: 10, fontWeight: 700, letterSpacing: "0.07em",
            textTransform: "uppercase", marginLeft: "auto", display: "flex",
            alignItems: "center", gap: 4,
          }}>
            <Ico d={ICONS.archive} color={P.mutedLight} size={11} /> {archLabel}
          </span>
        )}
        {!archLabel && item.read && <span style={{ color: P.accent, fontSize: 11, marginLeft: "auto", opacity: 0.8 }}>read</span>}
      </div>

      {picking && (
        <div onClick={(e) => e.stopPropagation()} style={{ marginBottom: 10 }}>
          <CategoryPicker cats={cats} value={item.category}
            onPick={(c) => { onSetCategory(c); setPicking(false); }} />
        </div>
      )}

      {archiving && !item.archive && (
        <div onClick={(e) => e.stopPropagation()} style={{ marginBottom: 10 }}>
          <ArchiveOptions onPick={(kind) => { onArchive(kind); setArchiving(false); }} />
        </div>
      )}

      <p style={{
        color: P.text, fontWeight: 700, fontSize: 15, margin: "0 0 5px",
        lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2,
        WebkitBoxOrient: "vertical", overflow: "hidden", letterSpacing: "-0.2px"
      }}>
        {item.title}
      </p>

      {item.summary &&
        <p style={{
          color: P.muted, fontSize: 13, margin: "0 0 10px", lineHeight: 1.5,
          display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden"
        }}>
          {item.summary}
        </p>
      }

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ color: P.muted, fontSize: 12 }}>{timeAgo(item.savedAt)}</span>
        <span style={{ color: P.border }}>·</span>
        <span style={{ color: P.muted, fontSize: 12 }}>{item.readTime} min read</span>
        {item.pendingExtract && (
          <>
            <span style={{ color: P.border }}>·</span>
            <span style={{ color: P.mutedLight, fontSize: 12 }}>text pending</span>
          </>
        )}
        {pct > 0 && (
          <>
            <span style={{ color: P.border }}>·</span>
            <span style={{ color: P.accent, fontSize: 12, fontWeight: 600 }}>{pct}%</span>
          </>
        )}
        {item.archive ? (
          <button title="Restore to reading list" aria-label="Restore to reading list"
            onClick={(e) => { e.stopPropagation(); onRestore(); }}
            style={{
              background: "none", border: "none", cursor: "pointer", padding: 2,
              marginLeft: "auto", display: "flex", alignItems: "center", gap: 5,
              color: P.accent, fontSize: 12, fontWeight: 600,
            }}>
            <Ico d={ICONS.restore} color={P.accent} size={14} /> Restore
          </button>
        ) : (
          <button title="Archive" aria-label="Archive"
            onClick={(e) => { e.stopPropagation(); setArchiving(v => !v); }}
            style={{
              background: "none", border: "none", cursor: "pointer", padding: 2,
              marginLeft: "auto", display: "flex", alignItems: "center",
            }}>
            <Ico d={ICONS.archive} color={archiving ? P.accent : P.muted} size={14} />
          </button>
        )}
      </div>

      {pct > 0 && (
        <div style={{ height: 3, background: P.border, borderRadius: 2, marginTop: 10, overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: P.accent, borderRadius: 2 }} />
        </div>
      )}
    </div>
  );
}

function Empty({ view, filtered, archive, searching }) {
  const icon = searching
    ? <Ico d={ICONS.search} color={P.muted} size={40} />
    : view === "quotes"
    ? <span style={{ color: P.muted, fontSize: 44, fontFamily: BODY, fontWeight: 700 }}>“”</span>
    : <Ico d={archive ? ICONS.archive
        : view === "sites" ? ICONS.globe
        : view === "links" ? ICONS.link : ICONS.bookmark}
        color={P.muted} size={40} />;
  const [title, hint] =
    searching ? ["No matches", "Try different words — search covers titles and full article text."] :
    archive ? (filtered
      ? ["Nothing here", "Try the other archive filter."]
      : ["Archive is empty", "Archive a read article from its card or the reader."]) :
    filtered ? ["Nothing here", "Try a different filter."] :
    view === "quotes" ? ["No quotes yet", "Tap + to save a line you love."] :
    view === "sites" ? ["No websites yet", "Tap + to bookmark a site worth keeping."] :
    view === "links" ? ["No links yet", "Tap + to save a link."] :
    ["Nothing saved yet", "Tap + to save a URL or clip some text."];
  return (
    <div style={{ textAlign: "center", padding: "70px 24px" }}>
      <div style={{ fontSize: 36, marginBottom: 14, opacity: 0.4 }}>{icon}</div>
      <p style={{ color: P.text, fontWeight: 700, fontSize: 16, margin: "0 0 8px" }}>{title}</p>
      <p style={{ color: P.muted, fontSize: 14, margin: 0, lineHeight: 1.6 }}>{hint}</p>
    </div>
  );
}

// ── Auth screen ──────────────────────────────────────────────────────────────
// Two ways in: magic-link email (link + 6-digit code — the code works even
// when the link's redirect is blocked, e.g. Vercel deployment protection
// eats the hash) or email + password. Passwords are set from the Account
// sheet on a signed-in device, then skip email — and its send limits —
// entirely on every device after.

// Supabase auth failures leak API grammar ("invalid login credentials")
// that reads like a stack trace on a phone screen — translate the ones a
// person can act on.
function friendlyAuthError(message) {
  const text = String(message || "").toLowerCase();
  if (text.includes("rate limit"))
    return "The email service hit its hourly send limit — wait for it to reset, or sign in with your password instead (no email needed).";
  if (text.includes("invalid login credentials"))
    return "That email and password didn't match. Passwords are set from the Account sheet on a device that's already signed in.";
  if (text.includes("password should be at least"))
    return "Passwords need at least 6 characters.";
  if (text.includes("failed to fetch") || text.includes("network"))
    return "Couldn't reach the server — check your connection and try again.";
  return message;
}

function AuthScreen({ onSkip }) {
  const [email, setEmail] = useState("");
  const [stage, setStage] = useState("email"); // "email" | "code" | "password"
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sentAgain, setSentAgain] = useState(false);

  const send = async (again) => {
    const em = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(em)) { setErr("That doesn't look like an email address."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithOtp({
      email: em,
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) { setErr(friendlyAuthError(error.message)); return; }
    setStage("code");
    setSentAgain(!!again);
  };

  const verify = async () => {
    const token = code.trim();
    if (!token) { setErr("Type the code from the email."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    setBusy(false);
    // Success flips the app over via onAuthStateChange — nothing to do here.
    if (error) setErr(/expired|invalid/i.test(error.message) ? "That code didn't work — check it or resend." : friendlyAuthError(error.message));
  };

  const signInWithPassword = async () => {
    const em = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(em)) { setErr("That doesn't look like an email address."); return; }
    if (!password) { setErr("Type your password."); return; }
    setBusy(true); setErr("");
    const { data, error } = await supabase.auth.signInWithPassword({ email: em, password });
    setBusy(false);
    if (error) { setErr(friendlyAuthError(error.message)); return; }
    // Success flips the app over via onAuthStateChange. Signing in with a
    // password proves one exists — backfill the has_password flag for
    // accounts that set theirs before the flag did (fire-and-forget).
    if (data && data.user && !(data.user.user_metadata && data.user.user_metadata.has_password)) {
      supabase.auth.updateUser({ data: { has_password: true } }).catch(() => {});
    }
  };

  const inp = {
    width: "100%", background: P.surface, border: `1px solid ${P.border}`,
    borderRadius: 10, padding: "13px 14px", color: P.text, fontSize: 16,
    boxSizing: "border-box", fontFamily: "inherit",
  };
  const btn = (disabled) => ({
    marginTop: 10, width: "100%", padding: "14px 0", borderRadius: 13, border: "none",
    background: disabled ? P.border : P.accent, color: disabled ? P.text : P.bg,
    fontWeight: 700, fontSize: 15, cursor: disabled ? "default" : "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
    letterSpacing: "-0.2px",
  });
  const linkBtn = {
    background: "none", border: "none", color: P.mutedLight, fontSize: 13,
    cursor: "pointer", padding: 6, textDecoration: "underline",
    textDecorationColor: P.border, fontFamily: "inherit",
  };

  return (
    <div style={{
      background: P.bg, minHeight: "100vh", color: P.text,
      fontFamily: HEAD,
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      padding: "24px 20px",
    }}>
      <style>{`*{box-sizing:border-box}textarea,input{outline:none}input::placeholder{color:${P.muted}}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ width: "100%", maxWidth: 380 }}>
        <h1 style={{ margin: "0 0 6px", fontSize: 26, fontWeight: 700, letterSpacing: "-0.2px", fontFamily: HEAD }}>Read Later</h1>
        <p style={{ color: P.muted, fontSize: 14, lineHeight: 1.6, margin: "0 0 26px" }}>
          {stage === "email"
            ? "Sign in with your email and your saves follow you across devices."
            : stage === "password"
            ? "Sign in with the password you set from the Account sheet — no email needed."
            : <>Check <span style={{ color: P.mutedLight }}>{email.trim()}</span>{sentAgain ? " again" : ""} — tap the login link, or type the 6-digit code from the email here.</>}
        </p>

        {stage === "email" ? (
          <>
            <input type="email" autoComplete="email" inputMode="email" value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder="you@example.com" style={inp} />
            <button onClick={() => send()} disabled={busy} style={btn(busy)}>
              {busy ? <><Spin /> Sending…</> : "Email me a login link"}
            </button>
            <div style={{ textAlign: "center", marginTop: 12 }}>
              <button onClick={() => { setStage("password"); setErr(""); }} style={linkBtn}>
                Sign in with a password instead
              </button>
            </div>
          </>
        ) : stage === "password" ? (
          <>
            <input type="email" autoComplete="email" inputMode="email" value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com" style={inp} />
            <input type="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && signInWithPassword()}
              placeholder="Password" style={{ ...inp, marginTop: 8 }} />
            <button onClick={signInWithPassword} disabled={busy} style={btn(busy)}>
              {busy ? <><Spin /> Signing in…</> : "Sign in"}
            </button>
            <div style={{ textAlign: "center", marginTop: 12 }}>
              <button onClick={() => { setStage("email"); setPassword(""); setErr(""); }} style={linkBtn}>
                Email me a login link instead
              </button>
            </div>
          </>
        ) : (
          <>
            <input inputMode="numeric" autoComplete="one-time-code" value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && verify()}
              placeholder="6-digit code" style={{ ...inp, letterSpacing: "0.15em" }} />
            <button onClick={verify} disabled={busy} style={btn(busy)}>
              {busy ? <><Spin /> Checking…</> : "Sign in"}
            </button>
            <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
              <button onClick={() => send(true)} disabled={busy} style={linkBtn}>Resend email</button>
              <button onClick={() => { setStage("email"); setCode(""); setErr(""); }} style={linkBtn}>Different email</button>
            </div>
          </>
        )}

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "12px 0 0", lineHeight: 1.5 }}>{err}</p>}

        <div style={{ textAlign: "center", marginTop: 34 }}>
          <button onClick={onSkip} style={{ ...linkBtn, color: P.muted }}>
            Skip for now — keep everything on this device only
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Account sheet ────────────────────────────────────────────────────────────
function AccountSheet({ user, syncState, onSyncNow, onSignOut, onClose }) {
  const email = user.email;
  const status = syncState.status === "syncing" ? "Syncing…"
    : syncState.status === "error" ? `Sync failed: ${syncState.error}`
    : syncState.at ? `Synced ${timeAgo(syncState.at)} ago`
    : "Waiting for first sync";

  // Password sign-in: set once here, then every device signs in with
  // email + password — no emailed codes, no send limits. Supabase doesn't
  // say whether a user has a password, so we record it ourselves in
  // user_metadata — that's what lets the setup box collapse to a "set ✓"
  // line on every device instead of pitching setup forever.
  const [newPassword, setNewPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwErr, setPwErr] = useState("");
  const [pwDone, setPwDone] = useState(false);
  const [pwEditing, setPwEditing] = useState(false);
  const hasPassword = pwDone
    || !!(user.user_metadata && user.user_metadata.has_password);

  const setPasswordNow = async () => {
    if (newPassword.length < 6) { setPwErr("Passwords need at least 6 characters."); return; }
    setPwBusy(true); setPwErr(""); setPwDone(false);
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
      data: { has_password: true },
    });
    setPwBusy(false);
    if (error) { setPwErr(friendlyAuthError(error.message)); return; }
    setNewPassword("");
    setPwEditing(false);
    setPwDone(true);
  };

  // Save-from-Safari: the iOS Shortcut authenticates with a per-account
  // token (rl_save_token mints one on first ask). Shown only on demand —
  // it's a secret, no reason to render it every time the sheet opens.
  const [saveToken, setSaveToken] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenErr, setTokenErr] = useState("");
  const [tokenCopied, setTokenCopied] = useState(false);
  const showSaveToken = async () => {
    setTokenBusy(true); setTokenErr("");
    const { data, error } = await supabase.rpc("rl_save_token");
    setTokenBusy(false);
    if (error || !data) {
      setTokenErr("The save endpoint isn't set up yet — run the latest supabase/schema.sql in the Supabase SQL editor, then tap again.");
      return;
    }
    setSaveToken(data);
  };
  const copySaveToken = async () => {
    try {
      await navigator.clipboard.writeText(saveToken);
      setTokenCopied(true);
      setTimeout(() => setTokenCopied(false), 2000);
    } catch { /* clipboard blocked — the token is visible to copy by hand */ }
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(38,45,33,0.42)", zIndex: 120,
      display: "flex", flexDirection: "column", justifyContent: "flex-end",
    }}>
      <div style={{ background: P.surface, borderRadius: "22px 22px 0 0", padding: "22px 20px 44px" }}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 20px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <span style={{ color: P.text, fontWeight: 700, fontSize: 17, letterSpacing: "-0.3px" }}>Account</span>
          <button onClick={onClose} aria-label="Close account" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 18 }}>
          <span style={{
            width: 40, height: 40, borderRadius: 12, background: P.accentSoft,
            display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}>
            <Ico d={ICONS.user} color={P.accent} size={20} />
          </span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", color: P.text, fontWeight: 600, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {email}
            </span>
            <span style={{ display: "block", color: syncState.status === "error" ? P.danger : P.muted, fontSize: 13, marginTop: 2 }}>
              {status}
            </span>
          </span>
        </div>

        <button onClick={onSyncNow} disabled={syncState.status === "syncing"} style={{
          width: "100%", padding: "13px 0", borderRadius: 12, border: `1px solid ${P.border}`,
          background: P.pill, color: P.text, fontWeight: 600, fontSize: 14, cursor: "pointer",
        }}>Sync now</button>

        <div style={{ borderTop: `1px solid ${P.border}`, margin: "18px 0 14px" }} />
        <p style={{ color: P.text, fontWeight: 700, fontSize: 14, margin: "0 0 6px" }}>Password sign-in</p>
        {hasPassword && !pwEditing ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <p style={{ color: P.muted, fontSize: 12, margin: 0, lineHeight: 1.5 }}>
              {pwDone
                ? "Password set — sign in with it on any device, no email needed."
                : "Password is set — every device signs in with email + password."}
            </p>
            <button onClick={() => { setPwEditing(true); setPwErr(""); }} style={{
              background: "none", border: "none", color: P.mutedLight, fontSize: 12,
              cursor: "pointer", padding: 4, textDecoration: "underline",
              textDecorationColor: P.border, fontFamily: "inherit", whiteSpace: "nowrap",
            }}>Change password</button>
          </div>
        ) : (
          <>
            <p style={{ color: P.muted, fontSize: 12, margin: "0 0 10px", lineHeight: 1.5 }}>
              {hasPassword
                ? "Type a new password to replace the one you have."
                : "Set a password once and every device signs in with email + password — no emailed codes, no send limits."}
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <input type="password" autoComplete="new-password" value={newPassword}
                onChange={(e) => { setNewPassword(e.target.value); setPwDone(false); }}
                onKeyDown={(e) => e.key === "Enter" && setPasswordNow()}
                placeholder="New password"
                style={{
                  flex: 1, minWidth: 0, background: P.bg, border: `1px solid ${P.border}`,
                  borderRadius: 10, padding: "11px 12px", color: P.text, fontSize: 14,
                  boxSizing: "border-box", fontFamily: "inherit",
                }} />
              <button onClick={setPasswordNow} disabled={pwBusy} style={{
                padding: "0 16px", borderRadius: 10, border: `1px solid ${P.border}`,
                background: P.pill, color: P.text, fontWeight: 600, fontSize: 13,
                cursor: pwBusy ? "default" : "pointer", whiteSpace: "nowrap",
              }}>{pwBusy ? "Saving…" : hasPassword ? "Update password" : "Set password"}</button>
            </div>
            {hasPassword && (
              <button onClick={() => { setPwEditing(false); setNewPassword(""); setPwErr(""); }} style={{
                background: "none", border: "none", color: P.mutedLight, fontSize: 12,
                cursor: "pointer", padding: "6px 0 0", textDecoration: "underline",
                textDecorationColor: P.border, fontFamily: "inherit",
              }}>Keep current password</button>
            )}
          </>
        )}
        {pwErr && <p style={{ color: P.danger, fontSize: 12, margin: "8px 0 0", lineHeight: 1.5 }}>{pwErr}</p>}

        <div style={{ borderTop: `1px solid ${P.border}`, margin: "18px 0 14px" }} />
        <p style={{ color: P.text, fontWeight: 700, fontSize: 14, margin: "0 0 6px" }}>Save from Safari</p>
        <p style={{ color: P.muted, fontSize: 12, margin: "0 0 10px", lineHeight: 1.5 }}>
          A small iOS Shortcut puts “Save to Read Later” in the share sheet —
          no opening the app, no pasting. The recipe is in SHORTCUT.md in the
          repo; it needs your save token:
        </p>
        {saveToken ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <code style={{
              flex: 1, minWidth: 0, background: P.bg, border: `1px solid ${P.border}`,
              borderRadius: 10, padding: "11px 12px", color: P.text, fontSize: 12,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>{saveToken}</code>
            <button onClick={copySaveToken} style={{
              padding: "0 16px", alignSelf: "stretch", borderRadius: 10,
              border: `1px solid ${P.border}`, background: P.pill, color: P.text,
              fontWeight: 600, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap",
            }}>{tokenCopied ? "Copied ✓" : "Copy"}</button>
          </div>
        ) : (
          <button onClick={showSaveToken} disabled={tokenBusy} style={{
            width: "100%", padding: "11px 0", borderRadius: 10,
            border: `1px solid ${P.border}`, background: P.pill, color: P.text,
            fontWeight: 600, fontSize: 13, cursor: tokenBusy ? "default" : "pointer",
          }}>{tokenBusy ? "Fetching…" : "Show my save token"}</button>
        )}
        {saveToken && (
          <p style={{ color: P.muted, fontSize: 11, margin: "8px 0 0", lineHeight: 1.5 }}>
            Treat it like a password — anyone holding it can drop links onto
            your reading list (and nothing else).
          </p>
        )}
        {tokenErr && <p style={{ color: P.danger, fontSize: 12, margin: "8px 0 0", lineHeight: 1.5 }}>{tokenErr}</p>}

        <div style={{ borderTop: `1px solid ${P.border}`, margin: "14px 0 14px" }} />

        <button onClick={onSignOut} style={{
          marginTop: 8, width: "100%", padding: "13px 0", borderRadius: 12, border: `1px solid ${P.border}`,
          background: "transparent", color: P.danger, fontWeight: 600, fontSize: 14, cursor: "pointer",
        }}>Sign out</button>

        <p style={{ color: P.muted, fontSize: 12, margin: "14px 0 0", lineHeight: 1.5 }}>
          Signing out keeps your saves on this device — they just stop syncing
          until you sign back in.
        </p>
      </div>
    </div>
  );
}

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [items, setItems] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [sites, setSites] = useState([]);
  const [links, setLinks] = useState([]);
  const [cats, setCats] = useState(DEFAULT_CATEGORIES);
  const [siteCats, setSiteCats] = useState(DEFAULT_SITE_CATS);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState("articles"); // "articles" | "quotes" | "sites" | "links"
  const [cat, setCat] = useState("All");
  const [siteCat, setSiteCat] = useState("All"); // websites filter: "All" | category name
  const [showAdd, setShowAdd] = useState(false);
  const [prefillUrl, setPrefillUrl] = useState("");
  const [reading, setReading] = useState(null);
  const [hlTarget, setHlTarget] = useState(null); // highlight to scroll to when the reader opens
  const [showAllHl, setShowAllHl] = useState(false); // global "All highlights" screen
  const [readFilter, setReadFilter] = useState("all"); // "all" | "unread" | "read"
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [managingCats, setManagingCats] = useState(false);
  const [managingSiteCats, setManagingSiteCats] = useState(false);
  const [editingQuote, setEditingQuote] = useState(null); // quote being edited, or null
  const [editingSite, setEditingSite] = useState(null);
  const [editingLink, setEditingLink] = useState(null);
  const [archiveMode, setArchiveMode] = useState(false); // articles tab: browsing the archive
  const [archFilter, setArchFilter] = useState("All"); // "All" | "revisit" | "history"

  // Account + sync. With no Supabase keys configured all of this stays inert
  // and the app is exactly the local-only app it always was.
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(!syncConfigured);
  const [skippedLogin, setSkippedLogin] = useState(() => {
    try { return localStorage.getItem("rl_skip_login") === "1"; } catch { return false; }
  });
  const [showAccount, setShowAccount] = useState(false);
  const [syncState, setSyncState] = useState({ status: "idle", at: null, error: "" });
  const engineRef = useRef(null);
  const pushTimer = useRef(null);
  const lastFocusSync = useRef(0);
  const userId = session && session.user ? session.user.id : null;

  // Latest state, for sync calls that fire outside the render cycle.
  const stateRef = useRef(null);
  stateRef.current = { items, quotes, sites, links, cats, siteCats };

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // A real sign-in supersedes any earlier "skip" — signing out later
      // should land back on the login screen, not silently go local.
      if (s) {
        try { localStorage.removeItem("rl_skip_login"); } catch { /* ignore */ }
        setSkippedLogin(false);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    engineRef.current = userId
      ? createSyncEngine(supabase, userId, { load: loadKV, save: saveKV })
      : null;
  }, [userId]);

  // A quiet bottom pill for things that happen without a sheet open —
  // share-sheet saves arriving, mostly. One at a time, auto-dismisses.
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const showToast = (text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  };

  // Share-sheet saves (the iOS Shortcut → rl_save RPC) wait in rl_inbox —
  // drain them into real items on every sync. Claim-first: each row is
  // DELETED before any slow work, so overlapping drains (a second device,
  // iOS re-firing visibility on resume) can never save the same URL twice —
  // zero rows back from the delete means another drain owns it. Extraction
  // failing mid-drain isn't loss: the item still lands link-only, and a
  // dropped connection leaves it pendingExtract for the retry pass.
  const drainingRef = useRef(false);
  const drainShareInbox = async () => {
    if (!supabase || !userId || drainingRef.current) return;
    if (navigator.onLine === false) return;
    drainingRef.current = true;
    try {
      const { data: rows, error } = await supabase
        .from("rl_inbox")
        .select("id,url")
        .order("created_at", { ascending: true })
        .limit(25);
      // Table not installed yet (schema.sql paste pending) → quietly nothing.
      if (error || !rows || !rows.length) return;
      const drained = new Set();
      for (const row of rows) {
        const { data: claimed, error: claimErr } = await supabase
          .from("rl_inbox").delete().eq("id", row.id).select("id");
        if (claimErr || !claimed || !claimed.length) continue; // another device took it
        const url = normalizeUrl(row.url);
        if (!url || drained.has(url)) continue;
        drained.add(url);
        const known = (stateRef.current.items || []).find(
          (i) => i.url && normalizeUrl(i.url) === url
        );
        if (known) {
          showToast(`Already saved: ${known.title}`);
          continue;
        }
        const r = await extractArticle(url);
        const article = r.article;
        const item = {
          id: (Date.now() + Math.random()).toString(36),
          raw: "",
          url,
          source: url,
          title: (article && article.title) || localTitle(url),
          byline: (article && article.byline) || "",
          siteName: (article && article.siteName) || "",
          content: (article && article.content) || "",
          category: FALLBACK_CAT,
          summary: (article && article.excerpt) || "",
          savedAt: new Date().toISOString(),
          read: false,
          readTime: readTime((article && article.textContent) || url),
          extracted: !!(article && article.content),
          pendingExtract: r.status === "offline",
        };
        if (item.content) warmArticleImages(item.content);
        setItems((p) => [item, ...p]);
        showToast(`Saved: ${item.title}`);
      }
    } finally {
      drainingRef.current = false;
    }
  };

  const runFullSync = async () => {
    const engine = engineRef.current;
    if (!engine || !loaded || engine.busy) return;
    // Offline attempts can only fail — skip them quietly (the reconnect
    // effect below syncs the moment the connection returns) so the Account
    // sheet doesn't show a scary "sync failed" for airplane mode.
    if (navigator.onLine === false) return;
    setSyncState((s) => ({ ...s, status: "syncing", error: "" }));
    try {
      const res = await engine.fullSync(stateRef.current);
      if (res && res.changed) {
        const st = res.state;
        setItems(st.items); setQuotes(st.quotes); setSites(st.sites); setLinks(st.links);
        if (st.cats) setCats(st.cats);
        if (st.siteCats) setSiteCats(st.siteCats);
      }
      setSyncState({ status: "idle", at: new Date().toISOString(), error: "" });
    } catch (e) {
      setSyncState({ status: "error", at: null, error: (e && e.message) || "sync failed" });
    }
    // After pull+merge, so the duplicate check sees other devices' saves.
    // Fire-and-forget: drained items ride the debounced push like any edit.
    drainShareInbox();
  };

  // Full pull+merge+push on sign-in / app open. First login with an empty
  // account is the auto-import: everything local uploads.
  useEffect(() => {
    if (loaded && userId) runFullSync();
  }, [loaded, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Coming back to the tab/PWA → pick up what other devices pushed.
  useEffect(() => {
    if (!userId || !loaded) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastFocusSync.current < 60000) return;
      lastFocusSync.current = Date.now();
      runFullSync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [userId, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced push after local edits. If a full sync is mid-flight, retry
  // shortly rather than dropping the change on the floor.
  useEffect(() => {
    if (!loaded || !userId) return;
    const attempt = async () => {
      const engine = engineRef.current;
      if (!engine) return;
      if (navigator.onLine === false) return; // reconnect sync will carry it
      if (engine.busy) { pushTimer.current = setTimeout(attempt, 2000); return; }
      try {
        const res = await engine.pushChanges(stateRef.current);
        if (res && res.pushed) {
          setSyncState({ status: "idle", at: new Date().toISOString(), error: "" });
        }
      } catch (e) {
        setSyncState({ status: "error", at: null, error: (e && e.message) || "sync failed" });
      }
    };
    pushTimer.current = setTimeout(attempt, 1500);
    return () => clearTimeout(pushTimer.current);
  }, [items, quotes, sites, links, cats, siteCats, loaded, userId]);

  // Links saved offline carry pendingExtract — pull their article text as
  // soon as we can reach the server (app open, or the connection returning).
  // "offline" stops the pass (still unreachable, the next online event
  // retries); "failed" clears the flag — the server answered, retrying
  // won't extract a paywall.
  const extracting = useRef(false);
  const retryPendingExtracts = async () => {
    if (extracting.current || navigator.onLine === false) return;
    extracting.current = true;
    try {
      const pend = (stateRef.current.items || []).filter((i) => i.pendingExtract && i.url);
      for (const it of pend) {
        const r = await extractArticle(it.url);
        if (r.status === "offline") break;
        const a = r.article;
        if (a && a.content) warmArticleImages(a.content);
        setItems((p) => p.map((x) => x.id !== it.id ? x : {
          ...x,
          pendingExtract: false,
          ...(a ? {
            title: a.title || x.title,
            byline: a.byline || "",
            siteName: a.siteName || "",
            content: a.content || "",
            summary: a.excerpt || "",
            readTime: readTime(a.textContent || x.title),
            extracted: !!a.content,
          } : {}),
        }));
      }
    } finally {
      extracting.current = false;
    }
  };

  const online = useOnline();

  // Reconnect: finish offline saves, then sync. Also runs once after load —
  // the app may have been opened, used, and closed entirely offline last time.
  useEffect(() => {
    if (!loaded || !online) return;
    retryPendingExtracts();
  }, [loaded, online]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loaded || !online || !userId) return;
    runFullSync();
  }, [online]); // eslint-disable-line react-hooks/exhaustive-deps

  // Warm the SW image cache for everything still on the reading list, so
  // articles saved on other devices (or before this build) read whole
  // offline too. The SW skips URLs it already has — repeat runs are cheap.
  useEffect(() => {
    if (!loaded || !online) return;
    const id = setTimeout(() => {
      for (const i of stateRef.current.items) {
        if (!i.archive && i.content) warmArticleImages(i.content);
      }
    }, 4000); // let first paint + sync go first
    return () => clearTimeout(id);
  }, [loaded, online]); // eslint-disable-line react-hooks/exhaustive-deps

  const skipLogin = () => {
    try { localStorage.setItem("rl_skip_login", "1"); } catch { /* ignore */ }
    setSkippedLogin(true);
  };
  const signOut = async () => {
    setShowAccount(false);
    await supabase.auth.signOut();
  };

  // Items live in IndexedDB (see storage.js) — full article HTML would blow
  // through localStorage's ~5MB cap fast. Load once, then persist on change,
  // but never before the initial load has finished (it would wipe the store).
  useEffect(() => {
    Promise.all([loadItems(), loadCategories(), loadQuotes(), loadSites(), loadLinks(), loadSiteCats(), loadLegacySiteTags()])
      .then(([storedItems, storedCats, storedQuotes, storedSites, storedLinks, storedSiteCats, legacyTags]) => {
        setItems(storedItems);
        if (storedCats) setCats(botanicalCats(storedCats));
        setQuotes(storedQuotes);
        setLinks(storedLinks);
        // Website categories: the new store wins; else the legacy tag set
        // (keeps any renames/additions she made) becomes the category set.
        // Either way "Other" must exist — it's the fallback bucket.
        let sc = storedSiteCats || legacyTags;
        if (sc) {
          sc = botanicalCats(sc);
          if (!sc.some((c) => c.name === FALLBACK_CAT)) sc = [...sc, { name: FALLBACK_CAT, color: OTHER_COLOR }];
          setSiteCats(sc);
        } else {
          sc = DEFAULT_SITE_CATS;
        }
        // Sites migrate from multi-tag to single category: an existing
        // category wins, else the first still-existing legacy tag, else Other.
        const known = new Set(sc.map((c) => c.name));
        setSites(storedSites.map(({ tags, ...s }) => ({
          ...s,
          category: s.category && known.has(s.category)
            ? s.category
            : (tags || []).find((t) => known.has(t)) || FALLBACK_CAT,
        })));
        setLoaded(true);
      });
  }, []);

  useEffect(() => {
    if (loaded) saveItems(items);
  }, [items, loaded]);

  useEffect(() => {
    if (loaded) saveCategories(cats);
  }, [cats, loaded]);

  useEffect(() => {
    if (loaded) saveQuotes(quotes);
  }, [quotes, loaded]);

  useEffect(() => {
    if (loaded) saveSites(sites);
  }, [sites, loaded]);

  useEffect(() => {
    if (loaded) saveLinks(links);
  }, [links, loaded]);

  useEffect(() => {
    if (loaded) saveSiteCats(siteCats);
  }, [siteCats, loaded]);

  // Check URL params for share target (when installed as PWA)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedUrl = params.get("url") || params.get("text") || params.get("title");
    if (sharedUrl) {
      setPrefillUrl(sharedUrl);
      setView("articles"); // shared URLs are article saves, whatever tab was open
      setArchiveMode(false);
      setShowAdd(true);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const save = (item) => {
    setItems(p => [item, ...p]);
    setShowAdd(false); setPrefillUrl("");
    setArchiveMode(false); // a fresh save lands in the main list — show it
    if (item.content) warmArticleImages(item.content); // readable offline right away
  };
  const del = (id) => { setItems(p => p.filter(i => i.id !== id)); setReading(null); };
  const saveQuote = (q) => { setQuotes(p => [q, ...p]); setShowAdd(false); };
  const updateQuote = (q) => {
    setQuotes(p => p.map(x => x.id === q.id ? q : x));
    setEditingQuote(null);
  };
  const delQuote = (id) => { setQuotes(p => p.filter(q => q.id !== id)); };
  const saveSite = (s) => { setSites(p => [s, ...p]); setShowAdd(false); };
  const updateSite = (s) => { setSites(p => p.map(x => x.id === s.id ? s : x)); setEditingSite(null); };
  const delSite = (id) => { setSites(p => p.filter(s => s.id !== id)); };
  const setSiteCategory = (id, category) => {
    setSites(p => p.map(s => s.id === id ? { ...s, category } : s));
  };
  const saveLink = (l) => { setLinks(p => [l, ...p]); setShowAdd(false); };
  const updateLink = (l) => { setLinks(p => p.map(x => x.id === l.id ? l : x)); setEditingLink(null); };
  const delLink = (id) => { setLinks(p => p.filter(l => l.id !== id)); };
  const toggleRead = (id) => {
    setItems(p => p.map(i => i.id === id ? { ...i, read: !i.read } : i));
  };
  // Archiving implies the article was read; restoring keeps that read state.
  const archiveItem = (id, kind) => {
    setItems(p => p.map(i => i.id === id ? { ...i, archive: kind, read: true } : i));
    setReading(null);
  };
  const restoreItem = (id) => {
    setItems(p => p.map(i => i.id === id ? { ...i, archive: null } : i));
  };
  const setItemCategory = (id, category) => {
    setItems(p => p.map(i => i.id === id ? { ...i, category } : i));
  };
  // Reading progress lands here when the reader closes or backgrounds.
  // Reaching the end marks the article read — finishing IS reading it.
  // Returning the same array when nothing changed keeps storage + sync quiet.
  const setItemProgress = (id, fraction) => {
    setItems(p => {
      const i = p.find(x => x.id === id);
      if (!i) return p;
      const done = fraction >= 0.98;
      const progress = done ? 1 : fraction < 0.02 ? 0 : Math.round(fraction * 1000) / 1000;
      const read = i.read || done;
      if ((i.progress || 0) === progress && i.read === read) return p;
      return p.map(x => x.id === id ? { ...x, progress, read } : x);
    });
  };

  // Highlights live on their article item, so they persist and sync for free.
  const addHighlight = (id, hl) => {
    setItems(p => p.map(i => i.id === id ? { ...i, highlights: [...(i.highlights || []), hl] } : i));
  };
  const removeHighlight = (id, hlId) => {
    setItems(p => p.map(i => i.id === id ? { ...i, highlights: (i.highlights || []).filter(h => h.id !== hlId) } : i));
  };
  // Patch a highlight in place (color / note) — rides the same per-item sync.
  const updateHighlight = (id, hlId, patch) => {
    setItems(p => p.map(i => i.id === id
      ? { ...i, highlights: (i.highlights || []).map(h => h.id === hlId ? { ...h, ...patch } : h) }
      : i));
  };
  // Opening from the Highlights tab targets a passage; opening from a card
  // must clear any stale target or the reader would jump to it.
  const openReader = (id, target = null) => {
    setReading(id);
    setHlTarget(target);
  };

  const addCategory = (name) => {
    // Keep "Other" last — it's the fallback bucket, reads better at the end.
    setCats(p => {
      const rest = p.filter(c => c.name !== FALLBACK_CAT);
      const other = p.find(c => c.name === FALLBACK_CAT);
      return [...rest, { name, color: nextCatColor(p) }, ...(other ? [other] : [])];
    });
  };
  const renameCategory = (from, to) => {
    setCats(p => p.map(c => c.name === from ? { ...c, name: to } : c));
    setItems(p => p.map(i => i.category === from ? { ...i, category: to } : i));
    if (cat === from) setCat(to);
  };
  const deleteCategory = (name) => {
    setCats(p => p.filter(c => c.name !== name));
    setItems(p => p.map(i => i.category === name ? { ...i, category: FALLBACK_CAT } : i));
    if (cat === name) setCat("All");
  };

  // Website categories mirror the article handlers exactly: rename follows
  // through to sites, delete moves them to Other, Other stays last.
  const addSiteCat = (name) => {
    setSiteCats(p => {
      const rest = p.filter(c => c.name !== FALLBACK_CAT);
      const other = p.find(c => c.name === FALLBACK_CAT);
      return [...rest, { name, color: nextCatColor(p) }, ...(other ? [other] : [])];
    });
  };
  const renameSiteCat = (from, to) => {
    setSiteCats(p => p.map(c => c.name === from ? { ...c, name: to } : c));
    setSites(p => p.map(s => s.category === from ? { ...s, category: to } : s));
    if (siteCat === from) setSiteCat(to);
  };
  const deleteSiteCat = (name) => {
    setSiteCats(p => p.filter(c => c.name !== name));
    setSites(p => p.map(s => s.category === name ? { ...s, category: FALLBACK_CAT } : s));
    if (siteCat === name) setSiteCat("All");
  };

  // Archived items leave the main list entirely — that's the point of the
  // archive — but they keep their category, so the manager still counts them.
  const active = items.filter(i => !i.archive);
  const archived = items.filter(i => i.archive);

  const catCounts = {}; // every item, for the category manager
  for (const i of items) catCounts[i.category] = (catCounts[i.category] || 0) + 1;
  const activeCatCounts = {}; // main list only, for the filter pills
  for (const i of active) activeCatCounts[i.category] = (activeCatCounts[i.category] || 0) + 1;
  const archCounts = { revisit: 0, history: 0 };
  for (const i of archived) if (i.archive in archCounts) archCounts[i.archive]++;

  // Full-text search: title + byline + summary + clipped text + article body.
  // Indexed once per items change — stripping HTML per keystroke would crawl.
  const searchIndex = useMemo(() => {
    const m = new Map();
    for (const i of items) {
      m.set(i.id, [i.title, i.byline, i.summary, i.raw, i.content ? stripHtml(i.content) : ""]
        .filter(Boolean).join(" ").toLowerCase());
    }
    return m;
  }, [items]);

  const terms = searching ? searchTerms(q) : [];

  // A live search cuts across everything — active AND archived, all
  // categories — that's the point of search. Filters apply otherwise.
  const filtered = terms.length
    ? items.filter(i => matchesTerms(searchIndex.get(i.id) || "", terms))
    : archiveMode
    ? archived.filter(i => archFilter === "All" || i.archive === archFilter)
    : active.filter(i => {
        const cm = cat === "All" || i.category === cat;
        const rm = readFilter === "all" || (readFilter === "unread" ? !i.read : i.read);
        return cm && rm;
      });

  const unread = active.filter(i => !i.read).length;
  const readingItem = reading ? items.find(i => i.id === reading) : null;

  // Every highlight across every article (archive included), newest first,
  // carrying enough of its article to render, group, and reopen. Feeds the
  // global "All highlights" screen (which does its own search + grouping).
  const allHighlights = useMemo(() =>
    items
      .flatMap(i => (i.highlights || []).map(h => ({
        ...h, itemId: i.id, itemTitle: i.title, itemSource: i.source, itemCategory: i.category,
      })))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)),
  [items]);

  // Website category filter: counts per category, article-style. The bar is
  // always visible on the Websites tab — every site has a category.
  const siteCatCounts = {};
  for (const s of sites) siteCatCounts[s.category] = (siteCatCounts[s.category] || 0) + 1;

  // The search box follows the open tab: articles get full text, the other
  // tabs match what their cards show.
  const shownQuotes = terms.length
    ? quotes.filter(x => matchesTerms(`${x.text} ${x.by || ""}`.toLowerCase(), terms))
    : quotes;
  const shownSites = terms.length
    ? sites.filter(s => matchesTerms(`${s.title} ${s.url} ${s.note || ""} ${s.category || ""}`.toLowerCase(), terms))
    : sites.filter(s => siteCat === "All" || s.category === siteCat);
  const shownLinks = terms.length
    ? links.filter(l => matchesTerms(`${l.title} ${l.url} ${l.note || ""}`.toLowerCase(), terms))
    : links;

  // Until the stored session is known, render just the backdrop — flashing
  // the login screen at an already-signed-in user would look broken.
  if (syncConfigured && !authReady) {
    return <div style={{ background: P.bg, minHeight: "100vh" }} />;
  }
  if (syncConfigured && !session && !skippedLogin) {
    return <AuthScreen onSkip={skipLogin} />;
  }

  return (
    <div style={{ background: P.bg, minHeight: "100vh", fontFamily: HEAD, color: P.text }}>
      <style>{`
        *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
        @keyframes spin{to{transform:rotate(360deg)}}
        ::-webkit-scrollbar{display:none}
        textarea,input{outline:none}
        textarea::placeholder,input::placeholder{color:${P.muted}}
        button{-webkit-tap-highlight-color:transparent}
        .rl-article{color:${P.text};font-family:${BODY};font-size:17px;line-height:1.75;margin:0 0 26px;overflow-wrap:break-word}
        .rl-article p{margin:0 0 1.1em}
        .rl-article h1,.rl-article h2,.rl-article h3,.rl-article h4{color:${P.text};font-family:${HEAD};line-height:1.3;letter-spacing:-0.2px;margin:1.6em 0 0.6em}
        .rl-article h2{font-size:21px}.rl-article h3{font-size:18px}
        .rl-article a{color:${P.accent};text-decoration:none;border-bottom:1px solid ${P.accent}44}
        .rl-article img,.rl-article video{max-width:100%;height:auto;border-radius:10px;margin:14px 0}
        .rl-article figure{margin:14px 0}
        .rl-article figcaption{color:${P.muted};font-size:13px;margin-top:6px}
        .rl-article blockquote{margin:1.2em 0;padding:2px 0 2px 16px;border-left:3px solid ${P.accent}66;color:${P.mutedLight}}
        .rl-article pre{background:${P.surface};border:1px solid ${P.border};border-radius:10px;padding:14px;overflow-x:auto;font-size:13.5px}
        .rl-article code{background:${P.surface};border-radius:4px;padding:1px 5px;font-size:0.9em}
        .rl-article pre code{background:none;padding:0}
        .rl-article ul,.rl-article ol{padding-left:22px;margin:0 0 1.1em}
        .rl-article li{margin-bottom:0.4em}
        .rl-article hr{border:none;border-top:1px solid ${P.border};margin:1.6em 0}
        .rl-article table{border-collapse:collapse;width:100%;font-size:14px;display:block;overflow-x:auto}
        .rl-article td,.rl-article th{border:1px solid ${P.border};padding:7px 10px;text-align:left}
        mark.rl-hl{color:${P.text};border-radius:3px;padding:0 1px;cursor:pointer}
        ${HL_ORDER.map((t) => `mark.rl-hl-${t}{background:${HL_COLORS[t].wash}}`).join("\n        ")}
        ${HL_ORDER.map((t) => `mark.rl-note-${t}{box-shadow:inset 0 -0.16em 0 0 ${HL_COLORS[t].bar}}`).join("\n        ")}
      `}</style>

      {/* Header */}
      <div style={{
        position: "sticky", top: 0, zIndex: 20, background: P.bg + "F0",
        backdropFilter: "blur(12px)", borderBottom: `1px solid ${P.border}`,
        padding: "calc(env(safe-area-inset-top, 0px) + 16px) 18px 10px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: "-0.2px", color: P.text, fontFamily: HEAD, display: "flex", alignItems: "center", gap: 7 }}>Read Later <Ico d={ICONS.leaf} color={P.accent} size={15} strokeWidth={1.8} /></h1>
            <p style={{ margin: 0, color: P.muted, fontSize: 12, marginTop: 1 }}>
              {!online && (
                <span style={{ color: P.mutedLight, fontWeight: 600 }}>
                  offline — saves still readable
                  <span style={{ color: P.border }}> · </span>
                </span>
              )}
              {terms.length
                ? (() => {
                    const n = view === "quotes" ? shownQuotes.length
                      : view === "sites" ? shownSites.length
                      : view === "links" ? shownLinks.length
                      : filtered.length;
                    return `${n} ${n === 1 ? "match" : "matches"}`;
                  })()
                : view === "quotes"
                ? `${quotes.length} ${quotes.length === 1 ? "quote" : "quotes"}`
                : view === "sites"
                ? `${sites.length} ${sites.length === 1 ? "website" : "websites"}`
                : view === "links"
                ? `${links.length} ${links.length === 1 ? "link" : "links"}`
                : archiveMode
                ? `${archived.length} archived`
                : `${unread > 0 ? `${unread} unread` : "all read"} · ${active.length} saved`}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {syncConfigured && (
              <button
                onClick={() => (session ? setShowAccount(true) : setSkippedLogin(false))}
                title={session ? "Account" : "Sign in"} aria-label={session ? "Account" : "Sign in"}
                style={{
                  background: P.pill, border: "1px solid transparent", color: P.muted,
                  borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer",
                }}>
                <Ico d={ICONS.user}
                  color={syncState.status === "error" ? P.danger : session ? P.accent : P.muted}
                  size={14} />
              </button>
            )}
            <button onClick={() => { setSearching(v => !v); setQ(""); }}
              title="Search" aria-label="Search" style={{
              background: searching ? P.accentSoft : P.pill,
              border: `1px solid ${searching ? P.accent + "66" : "transparent"}`,
              color: searching ? P.accent : P.muted,
              borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer",
            }}>
              <Ico d={ICONS.search} color={searching ? P.accent : P.muted} size={14} />
            </button>
            {view === "articles" && !archiveMode && (
              <button
                onClick={() => setReadFilter(f => f === "all" ? "unread" : f === "unread" ? "read" : "all")}
                title="Filter: all / unread / read" aria-label="Filter: all / unread / read" style={{
                background: readFilter !== "all" ? P.accentSoft : P.pill,
                border: `1px solid ${readFilter !== "all" ? P.accent + "66" : "transparent"}`,
                color: readFilter !== "all" ? P.accent : P.muted,
                borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer",
                display: "flex", alignItems: "center", gap: 5,
              }}>
                <Ico d={ICONS.eye} color={readFilter !== "all" ? P.accent : P.muted} size={14} />
                {readFilter !== "all" && (readFilter === "unread" ? "Unread" : "Read")}
              </button>
            )}
            {view === "articles" && allHighlights.length > 0 && (
              <button onClick={() => setShowAllHl(true)}
                title="All highlights" aria-label="All highlights" style={{
                background: P.pill, border: "1px solid transparent", color: P.muted,
                borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer",
              }}>
                <Ico d={ICONS.highlighter} color={P.muted} size={14} />
              </button>
            )}
            {view === "articles" && (
              <button onClick={() => { setArchiveMode(v => !v); setArchFilter("All"); }}
                title={archiveMode ? "Back to reading list" : "Browse archive"}
                aria-label={archiveMode ? "Back to reading list" : "Browse archive"} style={{
                background: archiveMode ? P.accentSoft : P.pill,
                border: `1px solid ${archiveMode ? P.accent + "66" : "transparent"}`,
                color: archiveMode ? P.accent : P.muted,
                borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer",
              }}>
                <Ico d={ICONS.archive} color={archiveMode ? P.accent : P.muted} size={14} />
              </button>
            )}
            <button onClick={() => { setPrefillUrl(""); setShowAdd(true); }} aria-label="Add" style={{
              background: P.accent, border: "none",
              borderRadius: 11, width: 36, height: 36, cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <Ico d={ICONS.plus} color={P.bg} size={20} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* View switcher: articles / quotes / websites / links. Highlights are
            NOT a tab (Allysa's call 2026-12-09) — they live per-article and in
            the global "All highlights" screen (the highlighter icon above). */}
        <div style={{
          display: "flex", gap: 5,
          marginBottom: view === "articles" || view === "sites" || searching ? 10 : 0,
          overflowX: "auto", scrollbarWidth: "none",
        }}>
          {[["articles", "Articles"], ["quotes", "Quotes"], ["sites", "Websites"], ["links", "Links"]].map(([key, label]) => {
            const active = view === key;
            return (
              <button key={key} onClick={() => setView(key)} style={{
                background: active ? P.accentSoft : "transparent",
                color: active ? P.accent : P.muted,
                border: `1px solid ${active ? P.accent + "55" : "transparent"}`,
                borderRadius: 8, padding: "5px 14px", fontSize: 13, fontWeight: 700,
                cursor: "pointer", letterSpacing: "-0.2px", whiteSpace: "nowrap", flexShrink: 0,
              }}>{label}</button>
            );
          })}
        </div>

        {/* Search bar takes the filter row's spot — search cuts across filters */}
        {searching && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", paddingBottom: 2 }}>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)}
              placeholder={view === "articles" ? "Search titles and article text…" : "Search…"}
              aria-label="Search"
              style={{
                flex: 1, minWidth: 0, background: P.pill, border: `1px solid ${P.border}`,
                borderRadius: 10, padding: "8px 12px", color: P.text, fontSize: 14,
                boxSizing: "border-box", fontFamily: "inherit",
              }} />
            <button onClick={() => { setSearching(false); setQ(""); }} aria-label="Close search"
              style={{ background: "none", border: "none", cursor: "pointer", padding: 4, flexShrink: 0 }}>
              <Ico d={ICONS.x} color={P.muted} size={16} />
            </button>
          </div>
        )}

        {/* Articles tab: category pills, or archive filters when browsing it */}
        {view === "articles" && !searching && (
          <div style={{ display: "flex", gap: 5, overflowX: "auto", scrollbarWidth: "none", paddingBottom: 2 }}>
            {archiveMode
              ? [["All", archived.length], ["revisit", archCounts.revisit], ["history", archCounts.history]].map(([key, n]) => {
                  const label = key === "All" ? "All" : (ARCHIVE_KINDS.find(k => k.kind === key) || {}).label;
                  const active = archFilter === key;
                  return (
                    <button key={key} onClick={() => setArchFilter(key)} style={{
                      background: active ? P.accent : P.pill,
                      color: active ? P.bg : P.mutedLight,
                      border: `1px solid ${active ? "transparent" : P.border}`,
                      borderRadius: 20, padding: "5px 13px", fontSize: 12, fontWeight: 600,
                      cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
                      letterSpacing: "-0.1px",
                    }}>
                      {label}{n > 0 ? ` ${n}` : ""}
                    </button>
                  );
                })
              : ["All", ...cats.map(c => c.name)].map(c => {
                  const n = c === "All" ? active.length : (activeCatCounts[c] || 0);
                  if (c !== "All" && n === 0) return null;
                  const isOn = cat === c;
                  return (
                    <button key={c} onClick={() => setCat(c)} style={{
                      background: isOn ? P.accent : P.pill,
                      color: isOn ? P.bg : P.mutedLight,
                      border: `1px solid ${isOn ? "transparent" : P.border}`,
                      borderRadius: 20, padding: "5px 13px", fontSize: 12, fontWeight: 600,
                      cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
                      letterSpacing: "-0.1px",
                    }}>
                      {c}{c !== "All" && n > 0 ? ` ${n}` : ""}
                    </button>
                  );
                })}
          </div>
        )}

        {/* Websites tab: category pills, exactly like the articles bar */}
        {view === "sites" && !searching && (
          <div style={{ display: "flex", gap: 5, overflowX: "auto", scrollbarWidth: "none", paddingBottom: 2 }}>
            {["All", ...siteCats.map(c => c.name)].map(c => {
              const n = c === "All" ? sites.length : (siteCatCounts[c] || 0);
              const isOn = siteCat === c;
              // Zero-count categories stay hidden — unless active, which
              // would otherwise look stuck with no pill lit.
              if (c !== "All" && n === 0 && !isOn) return null;
              return (
                <button key={c} onClick={() => setSiteCat(c)} style={{
                  background: isOn ? P.accent : P.pill,
                  color: isOn ? P.bg : P.mutedLight,
                  border: `1px solid ${isOn ? "transparent" : P.border}`,
                  borderRadius: 20, padding: "5px 13px", fontSize: 12, fontWeight: 600,
                  cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
                  letterSpacing: "-0.1px",
                }}>
                  {c}{c !== "All" && n > 0 ? ` ${n}` : ""}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* List */}
      <div style={{ padding: "12px 14px 100px" }}>
        {view === "quotes"
          ? (shownQuotes.length === 0
              ? <Empty view="quotes" searching={terms.length > 0} />
              : shownQuotes.map(q => (
                  <QuoteCard key={q.id} quote={q}
                    onEdit={() => setEditingQuote(q)}
                    onDelete={() => delQuote(q.id)} />
                )))
          : view === "sites"
          ? (shownSites.length === 0
              ? <Empty view="sites" filtered={siteCat !== "All"} searching={terms.length > 0} />
              : shownSites.map(s => (
                  <BookmarkCard key={s.id} item={s} cats={siteCats}
                    onEdit={() => setEditingSite(s)}
                    onDelete={() => delSite(s.id)}
                    onSetCategory={(c) => setSiteCategory(s.id, c)} />
                )))
          : view === "links"
          ? (shownLinks.length === 0
              ? <Empty view="links" searching={terms.length > 0} />
              : shownLinks.map(l => (
                  <BookmarkCard key={l.id} item={l}
                    onEdit={() => setEditingLink(l)}
                    onDelete={() => delLink(l.id)} />
                )))
          : (filtered.length === 0
              ? <Empty view="articles" archive={archiveMode} searching={terms.length > 0}
                  filtered={archiveMode ? archFilter !== "All" : (cat !== "All" || readFilter !== "all")} />
              : filtered.map(item => (
                  <Card key={item.id} item={item} cats={cats}
                    onClick={() => openReader(item.id)}
                    onSetCategory={(c) => setItemCategory(item.id, c)}
                    onArchive={(kind) => archiveItem(item.id, kind)}
                    onRestore={() => restoreItem(item.id)} />
                )))
        }
      </div>

      {readingItem && (
        <Reader
          key={readingItem.id}
          item={readingItem}
          cats={cats}
          onClose={() => { setReading(null); setHlTarget(null); }}
          onProgress={(f) => setItemProgress(readingItem.id, f)}
          onAddHighlight={(hl) => addHighlight(readingItem.id, hl)}
          onRemoveHighlight={(hlId) => removeHighlight(readingItem.id, hlId)}
          onSetHighlight={(hlId, patch) => updateHighlight(readingItem.id, hlId, patch)}
          onViewAllHighlights={() => setShowAllHl(true)}
          scrollToHl={hlTarget}
          onToggleRead={() => toggleRead(readingItem.id)}
          onDelete={() => del(readingItem.id)}
          onSetCategory={(c) => setItemCategory(readingItem.id, c)}
          onManage={() => setManagingCats(true)}
          onArchive={(kind) => archiveItem(readingItem.id, kind)}
          onRestore={() => restoreItem(readingItem.id)}
        />
      )}

      {/* Global "All highlights" — the rescue screen, off the main header.
          Opens over the reader too (zIndex 80), so "View all →" works mid-read. */}
      {showAllHl && (
        <HighlightsScreen
          title="All highlights"
          subtitle={`${allHighlights.length} ${allHighlights.length === 1 ? "highlight" : "highlights"} across your library`}
          highlights={allHighlights}
          cats={cats}
          grouped searchable
          onClose={() => setShowAllHl(false)}
          onJump={(h) => { setShowAllHl(false); openReader(h.itemId, h.id); }}
          onDelete={(h) => removeHighlight(h.itemId, h.id)}
        />
      )}

      {showAdd && (view === "quotes"
        ? <QuoteModal onClose={() => setShowAdd(false)} onSave={saveQuote} />
        : view === "sites"
        ? <BookmarkModal kind="site" onClose={() => setShowAdd(false)} onSave={saveSite}
            cats={siteCats} onManage={() => setManagingSiteCats(true)} />
        : view === "links"
        ? <BookmarkModal kind="link" onClose={() => setShowAdd(false)} onSave={saveLink} />
        : <AddModal cats={cats} prefillUrl={prefillUrl}
            onClose={() => { setShowAdd(false); setPrefillUrl(""); }} onSave={save}
            onManage={() => setManagingCats(true)} />
      )}

      {editingQuote && (
        <QuoteModal quote={editingQuote}
          onClose={() => setEditingQuote(null)} onSave={updateQuote} />
      )}

      {editingSite && (
        <BookmarkModal kind="site" item={editingSite}
          onClose={() => setEditingSite(null)} onSave={updateSite}
          cats={siteCats} onManage={() => setManagingSiteCats(true)} />
      )}

      {editingLink && (
        <BookmarkModal kind="link" item={editingLink}
          onClose={() => setEditingLink(null)} onSave={updateLink} />
      )}

      {managingCats && (
        <CategoryManager cats={cats} counts={catCounts}
          onAdd={addCategory} onRename={renameCategory} onDelete={deleteCategory}
          onClose={() => setManagingCats(false)} />
      )}

      {managingSiteCats && (
        <CategoryManager cats={siteCats} counts={siteCatCounts}
          title="Website categories"
          deleteHint={(n) => `Delete (${n} ${n === 1 ? "website moves" : "websites move"} to ${FALLBACK_CAT})`}
          footer={`Deleting a category moves its websites to ${FALLBACK_CAT}. Renaming updates them.`}
          onAdd={addSiteCat} onRename={renameSiteCat} onDelete={deleteSiteCat}
          onClose={() => setManagingSiteCats(false)} />
      )}

      {showAccount && session && (
        <AccountSheet user={session.user} syncState={syncState}
          onSyncNow={runFullSync} onSignOut={signOut}
          onClose={() => setShowAccount(false)} />
      )}

      {toast && (
        <div style={{
          position: "fixed", left: "50%", transform: "translateX(-50%)",
          bottom: "calc(96px + env(safe-area-inset-bottom, 0px))",
          maxWidth: "min(86vw, 420px)", zIndex: 200,
          background: P.text, color: P.bg, borderRadius: 12,
          padding: "10px 16px", fontSize: 13, fontWeight: 600,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          boxShadow: "0 6px 24px rgba(34,30,36,0.28)",
        }}>{toast}</div>
      )}
    </div>
  );
}
