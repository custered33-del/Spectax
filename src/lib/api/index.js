import { supabaseApi } from './supabaseApi.js';
import { localApi } from './localApi.js';

/** Picks the backend for the current session mode ('supabase' | 'local'). */
export function getApi(mode) {
  return mode === 'supabase' ? supabaseApi : localApi;
}

export { supabaseApi, localApi };
