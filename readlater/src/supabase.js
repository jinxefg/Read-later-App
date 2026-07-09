// Supabase client — auth + cross-device sync live behind these two env vars.
// Both are set in Vercel (and .env.local for dev); the publishable key is
// designed for browsers, but we still keep it out of git. When the vars are
// absent the app runs exactly as before: local-only, no login, no sync.
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const syncConfigured = Boolean(url && key);

export const supabase = syncConfigured
  ? createClient(url, key, {
      auth: {
        // The magic-link redirect lands with tokens in the URL hash —
        // detectSessionInUrl picks them up and stores the session.
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;
