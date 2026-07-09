// IndexedDB-backed storage for saved items.
// localStorage caps out around 5MB — a few dozen full articles — so extracted
// article HTML lives in IndexedDB instead (hundreds of MB of headroom).
// One-time migration pulls any existing items out of localStorage.

const DB_NAME = "readlater";
const STORE = "kv";
const ITEMS_KEY = "rl_items";
const LEGACY_LS_KEY = "rl_items";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadItems() {
  try {
    const items = await idbGet(ITEMS_KEY);
    if (Array.isArray(items)) return items;

    // Migrate pre-IndexedDB items saved in localStorage
    const legacy = JSON.parse(localStorage.getItem(LEGACY_LS_KEY) || "[]");
    if (legacy.length) {
      await idbSet(ITEMS_KEY, legacy);
      localStorage.removeItem(LEGACY_LS_KEY);
    }
    return legacy;
  } catch {
    // IndexedDB unavailable (rare) — fall back to localStorage
    try { return JSON.parse(localStorage.getItem(LEGACY_LS_KEY) || "[]"); } catch { return []; }
  }
}

export async function saveItems(items) {
  try {
    await idbSet(ITEMS_KEY, items);
  } catch {
    try { localStorage.setItem(LEGACY_LS_KEY, JSON.stringify(items)); } catch { /* storage unavailable */ }
  }
}

// Quotes: array of {id, text, by, savedAt}. Stored under their own key so
// they never mix with the reading list.
const QUOTES_KEY = "rl_quotes";

export async function loadQuotes() {
  try {
    const quotes = await idbGet(QUOTES_KEY);
    if (Array.isArray(quotes)) return quotes;
  } catch { /* fall through */ }
  try {
    return JSON.parse(localStorage.getItem(QUOTES_KEY) || "[]");
  } catch { return []; }
}

export async function saveQuotes(quotes) {
  try {
    await idbSet(QUOTES_KEY, quotes);
  } catch {
    try { localStorage.setItem(QUOTES_KEY, JSON.stringify(quotes)); } catch { /* storage unavailable */ }
  }
}

// Websites and links: arrays of {id, url, title, note, savedAt}. Same shape,
// separate keys — websites are whole sites worth revisiting, links are
// one-off URLs — and neither ever mixes with articles or quotes.
const SITES_KEY = "rl_sites";
const LINKS_KEY = "rl_links";

async function loadList(key) {
  try {
    const list = await idbGet(key);
    if (Array.isArray(list)) return list;
  } catch { /* fall through */ }
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch { return []; }
}

async function saveList(key, list) {
  try {
    await idbSet(key, list);
  } catch {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage unavailable */ }
  }
}

export const loadSites = () => loadList(SITES_KEY);
export const saveSites = (sites) => saveList(SITES_KEY, sites);
export const loadLinks = () => loadList(LINKS_KEY);
export const saveLinks = (links) => saveList(LINKS_KEY, links);

// Website categories: array of {name, color}, same shape as article
// categories. Null means "never customized" — the app seeds its defaults.
const SITE_CATS_KEY = "rl_site_cats";

export async function loadSiteCats() {
  try {
    const cats = await idbGet(SITE_CATS_KEY);
    if (Array.isArray(cats)) return cats;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(SITE_CATS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage unavailable */ }
  return null;
}

export async function saveSiteCats(cats) {
  try {
    await idbSet(SITE_CATS_KEY, cats);
  } catch {
    try { localStorage.setItem(SITE_CATS_KEY, JSON.stringify(cats)); } catch { /* storage unavailable */ }
  }
}

// Legacy website tags (the short-lived multi-select era) — read once to seed
// the category set on first load after the upgrade, never written again.
const LEGACY_SITE_TAGS_KEY = "rl_site_tags";

export async function loadLegacySiteTags() {
  try {
    const tags = await idbGet(LEGACY_SITE_TAGS_KEY);
    if (Array.isArray(tags)) return tags;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(LEGACY_SITE_TAGS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage unavailable */ }
  return null;
}

// Generic key/value access for small app metadata — currently the sync
// engine's bookkeeping (fingerprints + last-pull cursor).
export async function loadKV(key) {
  try {
    const v = await idbGet(key);
    if (v !== undefined) return v;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export async function saveKV(key, value) {
  try {
    await idbSet(key, value);
  } catch {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  }
}

// Custom categories: array of {name, color}. Null means "never customized" —
// the app seeds its defaults.
const CATS_KEY = "rl_categories";

export async function loadCategories() {
  try {
    const cats = await idbGet(CATS_KEY);
    if (Array.isArray(cats)) return cats;
  } catch { /* fall through */ }
  try {
    const raw = localStorage.getItem(CATS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage unavailable */ }
  return null;
}

export async function saveCategories(cats) {
  try {
    await idbSet(CATS_KEY, cats);
  } catch {
    try { localStorage.setItem(CATS_KEY, JSON.stringify(cats)); } catch { /* storage unavailable */ }
  }
}
