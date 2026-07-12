# Supabase setup — the 5-minute checklist

The app already has your project's URL + publishable key wired through env
vars. Three things happen in dashboards (they need your logins, so they're
yours):

## 1. Create the table (Supabase)

Dashboard → **SQL Editor** → New query → paste all of `schema.sql` → **Run**.
One table (`rl_sync`), row-level security on, only your account can read
your rows.

## 2. Point auth at the app (Supabase)

Dashboard → **Authentication → URL Configuration**:

- **Site URL** → your app's Vercel URL (e.g. `https://<your-app>.vercel.app`)

This is where the login-link email redirects. If you skip it, the link
bounces to `localhost:3000` — the 6-digit code in the same email still signs
you in, but the link won't.

Optional, recommended: **Authentication → Email Templates → Magic Link** —
check the body includes the code as well as the link. If it doesn't, add a
line like:

```html
<p>Or enter this code: {{ .Token }}</p>
```

Heads-up: Supabase's built-in mailer is rate-limited on free projects
(roughly a few login emails per hour). Fine for personal use — just don't
hammer "Resend".

## 3. Give Vercel the keys (Vercel)

Project → **Settings → Environment Variables** → add both, all environments:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` |

Then **redeploy** (Deployments → ⋯ → Redeploy) — Vite bakes env vars in at
build time, so the deploy after adding them is the one that gets accounts.

Without these two vars the app just runs local-only like before — that's by
design, so merging this branch before doing step 3 breaks nothing.

## First login

Open the app on the device that has your saves → sign in → everything
imports into your account automatically. Then sign in anywhere else and it
all comes down.

## Share-sheet saves (added later)

If the project ran `schema.sql` before the share-sheet block existed, paste
the file again (it's idempotent end to end) or just its last section — the
part from "Save from the share sheet" down. That installs `rl_save_tokens`,
`rl_inbox`, and the two RPCs the iOS Shortcut uses. Recipe for the Shortcut
itself: `SHORTCUT.md` at the repo root.
