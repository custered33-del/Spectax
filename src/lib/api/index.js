import { supabaseApi } from './supabaseApi.js';
import { localApi } from './localApi.js';
import { cloudApi } from './cloudApi.js';

/** Picks the backend for the current session mode ('cloud' | 'supabase' | 'local'). */
export function getApi(mode) {
  if (mode === 'cloud') return cloudApi;
  return mode === 'supabase' ? supabaseApi : localApi;
}

export { supabaseApi, localApi, cloudApi };
