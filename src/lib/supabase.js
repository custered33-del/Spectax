import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** False → Spectax runs on-device (localStorage) with the live catalog; no accounts or Friends. */
export const isSupabaseConfigured = Boolean(url && key && !String(url).includes('YOUR-PROJECT'));

export const supabase = isSupabaseConfigured
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    })
  : null;
