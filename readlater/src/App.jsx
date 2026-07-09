import { useState, useEffect } from "react";
import DOMPurify from "dompurify";
import { loadItems, saveItems, loadCategories, saveCategories, loadQuotes, saveQuotes } from "./storage";

// Warm dark theme: espresso darks, cream text, terracotta accent, earthy
// category colors (sage/amber/clay) — cozy paper-and-ink, no purple.
const P = {
  bg: "#191512",
  surface: "#211C17",
  card: "#27211B",
  border: "#3A3229",
  accent: "#D08B6E",
  accentDim: "#B47358",
  accentSoft: "#31261F",
  text: "#EFE9E1",
  muted: "#8F857A",
  mutedLight: "#B5AA9D",
  pill: "#271F19",
  danger: "#C98277",
};

// Categories are user-editable (add/rename/delete) and persisted alongside
// items. "Other" is the fixed fallback — items whose category gets deleted
// land there — so it can't be renamed or removed.
const FALLBACK_CAT = "Other";
const DEFAULT_CATEGORIES = [
  { name: "Tech", color: "#D08B6E" }, { name: "Science", color: "#9CBB98" },
  { name: "Business", color: "#D6B37C" }, { name: "Politics", color: "#C98277" },
  { name: "Culture", color: "#D3A5A5" }, { name: "Health", color: "#8FBCAD" },
  { name: FALLBACK_CAT, color: "#9A9186" },
];
// Colors handed to new categories, first unused wins.
const CAT_PALETTE = [
  "#D08B6E", "#9CBB98", "#D6B37C", "#C98277", "#D3A5A5", "#8FBCAD",
  "#8FA9B8", "#A9B78A", "#C9A288", "#B58B67", "#9FB3A3", "#D6C48F",
];
// Persisted categories may still carry colors from the two earlier palettes
// (the original vivid one and the lavender-soft one) — remap them to their
// warm equivalents once, on load. User-picked custom colors pass through.
const WARM_COLOR_MAP = {
  // vivid era                    // lavender era
  "#9B6DFF": "#D08B6E",           "#A895DC": "#D08B6E",
  "#34C78A": "#9CBB98",           "#85C9AB": "#9CBB98",
  "#F5A623": "#D6B37C",           "#DDB77E": "#D6B37C",
  "#E05A5A": "#C98277",           "#D2908B": "#C98277",
  "#FF7EB3": "#D3A5A5",           "#E3A8C3": "#D3A5A5",
  "#52CCCC": "#8FBCAD",           "#8CC5C5": "#8FBCAD",
  "#6B6478": "#9A9186",           "#8A8496": "#9A9186",
  "#5A8DE0": "#8FA9B8",           "#8FA8D8": "#8FA9B8",
  "#B8CC52": "#A9B78A",           "#BDC98B": "#A9B78A",
  "#E08A5A": "#C9A288",           "#D9A183": "#C9A288",
  "#C77DFF": "#B58B67",           "#C3A2DE": "#B58B67",
  "#4AC7A0": "#9FB3A3",           "#8BC5AF": "#9FB3A3",
  "#E0C04A": "#D6C48F",           "#D5C285": "#D6C48F",
};
function warmCats(cats) {
  return cats.map((c) => ({ ...c, color: WARM_COLOR_MAP[(c.color || "").toUpperCase()] || c.color }));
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
// Returns null instead of throwing — extraction failing (paywall, JS-only
// site) shouldn't block saving the link itself.
async function extractArticle(url) {
  try {
    const res = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) return null;
    const article = await res.json();
    // A metadata-only result (JS-rendered site, paywall) still carries the
    // real title + description — worth keeping even without full text.
    return (article.textContent || article.title) ? article : null;
  } catch {
    return null;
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
};

// ── Spinner ───────────────────────────────────────────────────────────────────
function Spin() {
  return <span style={{
    display: "inline-block", width: 15, height: 15,
    border: "1.5px solid rgba(255,255,255,0.2)", borderTopColor: "#fff",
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
// bucket and stays fixed; deleting a category moves its items there.
function CategoryManager({ cats, counts, onAdd, onRename, onDelete, onClose }) {
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState(null); // category name being renamed
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState("");

  const validate = (name, ignore) => {
    const n = name.trim().replace(/\s+/g, " ");
    if (!n) return { error: "Name can't be empty." };
    if (n.length > 24) return { error: "Keep it under 24 characters." };
    if (n.toLowerCase() === "all") return { error: `"All" is reserved for the filter bar.` };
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
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 120,
      display: "flex", flexDirection: "column", justifyContent: "flex-end",
    }}>
      <div style={{
        background: P.surface, borderRadius: "22px 22px 0 0",
        padding: "22px 20px 44px", maxHeight: "80vh", overflowY: "auto",
      }}>
        <div style={{ width: 36, height: 4, background: P.border, borderRadius: 2, margin: "0 auto 20px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <span style={{ color: P.text, fontWeight: 700, fontSize: 17, letterSpacing: "-0.3px" }}>Categories</span>
          <button onClick={onClose} aria-label="Close categories" style={iconBtn}>
            <Ico d={ICONS.x} color={P.muted} size={18} />
          </button>
        </div>

        {cats.map(({ name, color }) => {
          const n = counts[name] || 0;
          const fixed = name === FALLBACK_CAT;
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
                      {n > 0 ? `${n} saved` : ""}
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
                        title={n > 0 ? `Delete (${n} items move to ${FALLBACK_CAT})` : "Delete"}>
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
            placeholder="New category…" style={inp} />
          <button onClick={add} style={{
            background: P.accent, border: "none", color: P.bg, borderRadius: 8,
            padding: "8px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0,
          }}>Add</button>
        </div>

        {err && <p style={{ color: P.danger, fontSize: 13, margin: "10px 0 0" }}>{err}</p>}
        <p style={{ color: P.muted, fontSize: 12, margin: "12px 0 0", lineHeight: 1.5 }}>
          Deleting a category moves its articles to {FALLBACK_CAT}. Renaming updates them.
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

  const save = async () => {
    const content = tab === "url" ? url : text;
    if (!content.trim()) { setErr("Nothing to save."); return; }
    setLoading(true); setErr("");
    try {
      const src = tab === "url" ? url : (source || "Clipped text");

      // URL saves: pull the article server-side with Readability — that's
      // where the title, byline, full text, and excerpt come from. No AI
      // anywhere in this path. Extraction failing is fine — we still save
      // the link, just without full text.
      const article = tab === "url" ? await extractArticle(url.trim()) : null;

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
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 100,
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
          ? <textarea value={url} onChange={e => setUrl(e.target.value)}
              placeholder="https://…" rows={2} style={inp} />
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
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 100,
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
        fontFamily: "Georgia, 'Times New Roman', serif", opacity: 0.7, marginBottom: 2,
      }}>“</span>
      <p style={{
        color: P.text, fontSize: 16, lineHeight: 1.65, margin: "0 0 10px",
        fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: "italic",
        whiteSpace: "pre-wrap",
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

// ── Reader ────────────────────────────────────────────────────────────────────
function Reader({ item, cats, onClose, onToggleRead, onDelete, onSetCategory, onManage }) {
  const cc = catColor(cats, item.category);
  const [copied, setCopied] = useState(false);
  const [pickingCat, setPickingCat] = useState(false);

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
    <div style={{ position: "fixed", inset: 0, background: P.bg, zIndex: 50, overflowY: "auto" }}>
      <div style={{
        position: "sticky", top: 0, background: P.bg + "EE",
        backdropFilter: "blur(10px)", borderBottom: `1px solid ${P.border}`,
        padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", zIndex: 10
      }}>
        <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", display: "flex", gap: 6, alignItems: "center" }}>
          <Ico d={ICONS.arrow} color={P.mutedLight} size={20} />
        </button>
        <div style={{ display: "flex", gap: 16 }}>
          <button onClick={onToggleRead} style={{ background: "none", border: "none", cursor: "pointer" }}>
            <Ico d={ICONS.check} color={item.read ? P.accent : P.muted} size={20} />
          </button>
          <button onClick={onDelete} style={{ background: "none", border: "none", cursor: "pointer" }}>
            <Ico d={ICONS.trash} color={P.danger} size={20} />
          </button>
        </div>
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

        <h1 style={{ color: P.text, fontSize: 24, fontWeight: 800, lineHeight: 1.25, letterSpacing: "-0.3px", margin: "0 0 12px" }}>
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
          <div
            className="rl-article"
            dangerouslySetInnerHTML={{
              __html: DOMPurify.sanitize(item.content, { FORBID_TAGS: ["style"] }),
            }}
          />
        ) : item.raw ? (
          <p style={{ color: P.text, fontSize: 16, lineHeight: 1.7, margin: "0 0 26px", whiteSpace: "pre-wrap" }}>
            {item.raw}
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
    </div>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
// The category pill is tappable: recategorize straight from the list without
// opening the reader.
function Card({ item, cats, onClick, onSetCategory }) {
  const cc = catColor(cats, item.category);
  const [picking, setPicking] = useState(false);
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
        {item.read && <span style={{ color: P.accent, fontSize: 11, marginLeft: "auto", opacity: 0.8 }}>read</span>}
      </div>

      {picking && (
        <div onClick={(e) => e.stopPropagation()} style={{ marginBottom: 10 }}>
          <CategoryPicker cats={cats} value={item.category}
            onPick={(c) => { onSetCategory(c); setPicking(false); }} />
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
      </div>
    </div>
  );
}

function Empty({ filtered, quotes }) {
  return (
    <div style={{ textAlign: "center", padding: "70px 24px" }}>
      <div style={{ fontSize: 36, marginBottom: 14, opacity: 0.4 }}>
        {quotes
          ? <span style={{ color: P.muted, fontSize: 44, fontFamily: "Georgia, serif" }}>“”</span>
          : <Ico d={ICONS.bookmark} color={P.muted} size={40} />}
      </div>
      <p style={{ color: P.text, fontWeight: 700, fontSize: 16, margin: "0 0 8px" }}>
        {quotes ? "No quotes yet" : filtered ? "Nothing here" : "Nothing saved yet"}
      </p>
      <p style={{ color: P.muted, fontSize: 14, margin: 0, lineHeight: 1.6 }}>
        {quotes ? "Tap + to save a line you love." : filtered ? "Try a different filter." : "Tap + to save a URL or clip some text."}
      </p>
    </div>
  );
}

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [items, setItems] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [cats, setCats] = useState(DEFAULT_CATEGORIES);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState("articles"); // "articles" | "quotes"
  const [cat, setCat] = useState("All");
  const [showAdd, setShowAdd] = useState(false);
  const [prefillUrl, setPrefillUrl] = useState("");
  const [reading, setReading] = useState(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [managingCats, setManagingCats] = useState(false);
  const [editingQuote, setEditingQuote] = useState(null); // quote being edited, or null

  // Items live in IndexedDB (see storage.js) — full article HTML would blow
  // through localStorage's ~5MB cap fast. Load once, then persist on change,
  // but never before the initial load has finished (it would wipe the store).
  useEffect(() => {
    Promise.all([loadItems(), loadCategories(), loadQuotes()]).then(([storedItems, storedCats, storedQuotes]) => {
      setItems(storedItems);
      if (storedCats) setCats(warmCats(storedCats));
      setQuotes(storedQuotes);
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

  // Check URL params for share target (when installed as PWA)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedUrl = params.get("url") || params.get("text") || params.get("title");
    if (sharedUrl) {
      setPrefillUrl(sharedUrl);
      setView("articles"); // shared URLs are article saves, whatever tab was open
      setShowAdd(true);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const save = (item) => { setItems(p => [item, ...p]); setShowAdd(false); setPrefillUrl(""); };
  const del = (id) => { setItems(p => p.filter(i => i.id !== id)); setReading(null); };
  const saveQuote = (q) => { setQuotes(p => [q, ...p]); setShowAdd(false); };
  const updateQuote = (q) => {
    setQuotes(p => p.map(x => x.id === q.id ? q : x));
    setEditingQuote(null);
  };
  const delQuote = (id) => { setQuotes(p => p.filter(q => q.id !== id)); };
  const toggleRead = (id) => {
    setItems(p => p.map(i => i.id === id ? { ...i, read: !i.read } : i));
  };
  const setItemCategory = (id, category) => {
    setItems(p => p.map(i => i.id === id ? { ...i, category } : i));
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

  const catCounts = {};
  for (const i of items) catCounts[i.category] = (catCounts[i.category] || 0) + 1;

  const filtered = items.filter(i => {
    const cm = cat === "All" || i.category === cat;
    const rm = !unreadOnly || !i.read;
    return cm && rm;
  });

  const unread = items.filter(i => !i.read).length;
  const readingItem = reading ? items.find(i => i.id === reading) : null;

  return (
    <div style={{ background: P.bg, minHeight: "100vh", fontFamily: "system-ui, -apple-system, sans-serif", color: P.text }}>
      <style>{`
        *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
        @keyframes spin{to{transform:rotate(360deg)}}
        ::-webkit-scrollbar{display:none}
        textarea,input{outline:none}
        textarea::placeholder,input::placeholder{color:${P.muted}}
        button{-webkit-tap-highlight-color:transparent}
        .rl-article{color:${P.text};font-size:17px;line-height:1.75;margin:0 0 26px;overflow-wrap:break-word}
        .rl-article p{margin:0 0 1.1em}
        .rl-article h1,.rl-article h2,.rl-article h3,.rl-article h4{color:${P.text};line-height:1.3;letter-spacing:-0.2px;margin:1.6em 0 0.6em}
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
      `}</style>

      {/* Header */}
      <div style={{
        position: "sticky", top: 0, zIndex: 20, background: P.bg + "F0",
        backdropFilter: "blur(12px)", borderBottom: `1px solid ${P.border}`,
        padding: "16px 18px 10px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: "-0.5px", color: P.text }}>Read Later</h1>
            <p style={{ margin: 0, color: P.muted, fontSize: 12, marginTop: 1 }}>
              {view === "quotes"
                ? `${quotes.length} ${quotes.length === 1 ? "quote" : "quotes"}`
                : `${unread > 0 ? `${unread} unread` : "all read"} · ${items.length} saved`}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {view === "articles" && (
              <button onClick={() => setUnreadOnly(v => !v)} style={{
                background: unreadOnly ? P.accentSoft : P.pill,
                border: `1px solid ${unreadOnly ? P.accent + "66" : "transparent"}`,
                color: unreadOnly ? P.accent : P.muted,
                borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer",
              }}>
                <Ico d={ICONS.eye} color={unreadOnly ? P.accent : P.muted} size={14} />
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

        {/* View switcher: reading list vs quotes */}
        <div style={{ display: "flex", gap: 5, marginBottom: view === "articles" ? 10 : 0 }}>
          {[["articles", "Articles"], ["quotes", "Quotes"]].map(([key, label]) => {
            const active = view === key;
            return (
              <button key={key} onClick={() => setView(key)} style={{
                background: active ? P.accentSoft : "transparent",
                color: active ? P.accent : P.muted,
                border: `1px solid ${active ? P.accent + "55" : "transparent"}`,
                borderRadius: 8, padding: "5px 14px", fontSize: 13, fontWeight: 700,
                cursor: "pointer", letterSpacing: "-0.2px",
              }}>{label}</button>
            );
          })}
        </div>

        {/* Category pills (reading list only — quotes have no categories) */}
        {view === "articles" && (
          <div style={{ display: "flex", gap: 5, overflowX: "auto", scrollbarWidth: "none", paddingBottom: 2 }}>
            {["All", ...cats.map(c => c.name)].map(c => {
              const n = c === "All" ? items.length : (catCounts[c] || 0);
              if (c !== "All" && n === 0) return null;
              const active = cat === c;
              return (
                <button key={c} onClick={() => setCat(c)} style={{
                  background: active ? P.accent : P.pill,
                  color: active ? P.bg : P.mutedLight,
                  border: `1px solid ${active ? "transparent" : P.border}`,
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
          ? (quotes.length === 0
              ? <Empty quotes />
              : quotes.map(q => (
                  <QuoteCard key={q.id} quote={q}
                    onEdit={() => setEditingQuote(q)}
                    onDelete={() => delQuote(q.id)} />
                )))
          : (filtered.length === 0
              ? <Empty filtered={cat !== "All" || unreadOnly} />
              : filtered.map(item => (
                  <Card key={item.id} item={item} cats={cats}
                    onClick={() => setReading(item.id)}
                    onSetCategory={(c) => setItemCategory(item.id, c)} />
                )))
        }
      </div>

      {readingItem && (
        <Reader
          item={readingItem}
          cats={cats}
          onClose={() => setReading(null)}
          onToggleRead={() => toggleRead(readingItem.id)}
          onDelete={() => del(readingItem.id)}
          onSetCategory={(c) => setItemCategory(readingItem.id, c)}
          onManage={() => setManagingCats(true)}
        />
      )}

      {showAdd && (view === "quotes"
        ? <QuoteModal onClose={() => setShowAdd(false)} onSave={saveQuote} />
        : <AddModal cats={cats} prefillUrl={prefillUrl}
            onClose={() => { setShowAdd(false); setPrefillUrl(""); }} onSave={save}
            onManage={() => setManagingCats(true)} />
      )}

      {editingQuote && (
        <QuoteModal quote={editingQuote}
          onClose={() => setEditingQuote(null)} onSave={updateQuote} />
      )}

      {managingCats && (
        <CategoryManager cats={cats} counts={catCounts}
          onAdd={addCategory} onRename={renameCategory} onDelete={deleteCategory}
          onClose={() => setManagingCats(false)} />
      )}
    </div>
  );
}
