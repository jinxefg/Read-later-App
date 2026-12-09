// Supabase REMOVED — interim local-only mode (2026-12-09, Allysa's call).
//
// The whole fleet is moving OFF Supabase: its free-tier auto-pause kept taking
// the apps down (Read Later got bitten twice — Aug 6 and Dec 8). Until the
// PocketBase host is up, Read Later runs purely local — IndexedDB only, no
// sign-in, no network sync. That's exactly the path the app already took
// whenever the backend env vars were absent; this module just makes it
// unconditional so a deploy can't accidentally re-point at the dead host.
//
// syncConfigured is hard-false, so App.jsx never builds a sync engine, never
// renders the login screen, and never makes a Supabase call. Nothing here
// imports @supabase/supabase-js anymore.
//
// Reversing this is the PocketBase port: swap this module for a PocketBase
// client and re-point createSyncEngine at it. The merge engine in sync.js is
// untouched and still carries the whole diff/merge/LWW design.
// See projects/pocketbase-migration/READLATER-PILOT.md.

export const syncConfigured = false;
export const supabase = null;
