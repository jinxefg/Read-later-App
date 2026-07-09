# Read Later — read-it-later app

A Pocket-style read-later app: save a URL and the app pulls the **full
article text and title** (Mozilla Readability, the Firefox Reader View
engine — pure code, no AI), and you pick the category yourself.
Installable as a PWA with share-target support, offline-capable app
shell, and articles stored locally in IndexedDB.

## Features

- **Full article extraction, no AI** — save a URL and Readability pulls
  the title, byline, excerpt, and clean article HTML server-side
  (`api/extract.js`); read it distraction-free inside the app.
  - **MSN articles** (`msn.com/.../ar-XXXX`) are a special case: the
    page is a JS shell with no article in the HTML, so the function
    fetches the article from MSN's public content API instead — full
    text, byline, and images included.
  - Other JS-rendered or paywalled pages fall back to the page's head
    metadata (og:title / description), so the save still gets its **real
    title and description** instead of a bare hostname; reading uses the
    "Open original" button.
- **Manual categorization** — pick the category on the save sheet
  (defaults to "Other"), and change it any time by tapping the category
  pill in the reader **or on a list card** (no need to open the
  article).
- **Custom categories** — add, rename, or delete categories via the
  "Edit ✎" pill in any category picker. Renames follow through to saved
  articles; deleting a category moves its articles to "Other" (the fixed
  fallback). Stored locally alongside your articles.
- **Installable PWA** — add to home screen on Android/iOS. On Android
  the app registers as a **share target**: share a link from any app →
  "Read Later" → it lands in the save sheet. (iOS Safari doesn't support the
  Web Share Target API; use Add to Home Screen + paste, or an iOS
  Shortcut.)
- **Offline** — the app shell is cached by a service worker and saved
  articles live in IndexedDB, so reading works without a connection.
- **Text clips** — paste any text with an optional source.
- **Quotes** — a dedicated tab for lines you love: just the text and
  who it's by (no URL, no category). Stored separately from articles,
  with one-tap copy formatted as `“quote” — author`, edit-in-place,
  and delete.
- **Two-tier archive** — clear read articles out of the main list
  without losing them. Archive to **History** (done with it, kept as a
  record) or **Revisit** (might come back to it) from any card or the
  reader; browse the archive via the box icon next to the filters, with
  Revisit/History filters and one-tap restore. Archiving marks the
  article read; archived items keep their category and don't count
  toward unread/saved totals.
- **Websites & Links** — two more tabs alongside Articles and Quotes,
  each its own separate store. Plain bookmarks: URL + name + optional
  note, no extraction or categories. Leave the name blank and the page's
  real title is fetched for you (fallback: the domain); tapping a card
  opens the URL, with copy/edit/delete on each card.
- **Website categories** — websites categorize exactly like articles:
  one category per site (Interesting, Useful, Fun, Weird, Useless out
  of the box, plus the fixed "Other" fallback — fully editable), an
  always-visible filter bar with counts, and quick-repick from any card.
- **Accounts + cross-device sync (optional)** — sign in with your email
  (magic link, or the 6-digit code from the same email; no password)
  and everything — articles, quotes, websites, links, categories —
  syncs to your Supabase account and follows you across devices. On
  first login, whatever is already saved on the device imports into the
  account automatically. Deletes propagate (tombstones), edits merge
  per item, and the device you're actively using wins conflicts. With
  no Supabase keys configured the app is exactly the local-only app it
  always was.
- Read/unread, category filters, reader view, share/copy.

## Project structure

```
.
├── api/
│   ├── extract.js      # Serverless fn — fetches a URL, extracts the article (Readability)
│   └── process.js      # Serverless fn — optional AI titles/summaries; NOT called by the app right now
├── public/
│   ├── manifest.webmanifest  # PWA manifest incl. share_target
│   ├── sw.js                 # Service worker (offline app shell)
│   └── icons/                # App icons (incl. maskable + apple-touch)
├── src/
│   ├── App.jsx         # The app
│   ├── storage.js      # IndexedDB persistence (migrates from localStorage)
│   ├── supabase.js     # Supabase client (inert without the env vars)
│   ├── sync.js         # Pull/merge/push sync engine (per-item, tombstoned deletes)
│   └── main.jsx        # React entry point + SW registration
├── supabase/
│   ├── schema.sql      # The rl_sync table + RLS — run once in the SQL editor
│   └── SETUP.md        # 5-minute checklist to turn accounts on
├── index.html
├── package.json
└── vite.config.js
```

## Local development

```bash
npm install
```

You need the API routes running too. The easiest way is the Vercel CLI,
which serves both the frontend and `/api` together:

```bash
npm install -g vercel   # one-time
vercel dev
```

No API key is needed: extraction and titles come from Readability, and
categories are picked manually. (`api/process.js` — the optional
AI title/category/summary function — still exists but the app doesn't
call it; wiring it back up as an opt-in enhancement is a future choice.)

(If you just run `npm run dev` with plain Vite, the page loads but
saving will fail, since `/api/*` isn't served — `vercel dev` is what
makes those routes work locally. The service worker only registers in
production builds, so it never fights hot reload.)

## Deploying to Vercel

1. Import the repo at https://vercel.com/new.
2. **Set the Root Directory to `readlater/`** (this app lives in a
   subfolder of the repo). Framework preset: Vite (auto-detected).
3. Environment variables — only if you want accounts + sync (see
   `supabase/SETUP.md`): `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. Leave them out and the app runs
   local-only, no login.
4. Deploy. `api/extract.js` is picked up automatically as a serverless
   function.

## Notes

- Articles are stored in **IndexedDB**, per-browser (existing
  localStorage items migrate automatically on first load). The local
  store is always the working copy — sync (when configured) mirrors it
  to Supabase in the background, so the app never waits on the network.
- The Supabase **publishable key is safe for browsers** (that's its
  job); data access is enforced by row-level security, not by hiding
  the key. It still lives in env vars, never in git.
- Article HTML is sanitized client-side with DOMPurify before rendering.
- `api/extract.js` refuses non-http(s) URLs and private/localhost
  addresses (basic SSRF guard).

## History

Originally a claude.ai artifact that was productionized (API key moved
server-side, truncated code rebuilt, sessionStorage → localStorage).
Phase 1 (2026-07-08) added article extraction, the real reader, PWA
install/share-target/offline, IndexedDB storage, and fixed the Vite
`base` path that would have broken asset URLs on Vercel.
