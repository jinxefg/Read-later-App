# "Save to Read Later" — the iOS share-sheet Shortcut

Safari PWAs can't register as share-sheet targets on iOS, so a tiny Shortcut
does it instead. One-time setup, ~2 minutes, then **Read Later** shows up when
you tap Share in Safari (or any app sharing a link).

Needs the share-sheet block of `readlater/supabase/schema.sql` run in the
Supabase project first — the Shortcut talks to the `rl_save` endpoint it
installs.

## Get your save token

1. Open Read Later (signed in) → account button → **Save from Safari** →
   **Show my save token** → Copy.
   The token is a per-account secret: anyone holding it can drop links onto
   your reading list, and nothing else. To revoke it, delete your row in
   `rl_save_tokens` (a new one mints on the next tap).

## Build the Shortcut (Shortcuts app)

1. **New Shortcut** → name it `Save to Read Later`.
2. Tap the ⓘ → enable **Show in Share Sheet**. Under "Share Sheet Types" keep
   **URLs** (and **Text** — some apps share the link inside text).
3. Add action **Get Contents of URL**:
   - URL: `https://<PROJECT-REF>.supabase.co/rest/v1/rpc/rl_save`
   - Method: **POST**
   - Headers:
     - `apikey`: `<the publishable/anon key>` (Supabase dashboard → Settings → API)
   - Request Body (JSON):
     - `save_token`: `<your token>`
     - `url`: **Shortcut Input** (magic variable)
4. (Optional) Add **Show Notification**: "Saved to Read Later 🌿".

## Use it

In Safari: **Share → Save to Read Later**. The article lands on your list —
full text extracted, ready to read — the next time the app opens or syncs.
If a page can't be extracted (paywall, JS-only site) the link still saves;
nothing is dropped silently.

Fallback that always works, no setup: copy the link, open Read Later, paste
into the save sheet.
