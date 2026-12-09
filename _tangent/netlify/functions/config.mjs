// Public settings the browser needs to talk to Supabase (the anon key is safe to share; the database rules protect the data).
import { safe, json, missing } from '../lib/shared.mjs';
export default safe(async () => {
  const miss = missing(['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  if (miss.length) return json({ error: 'Missing settings: ' + miss.join(', ') }, 500);
  // The Google client ID is public (it appears in every sign-in page); GOOGLE_CLIENT_ID overrides the default.
  const googleClientId = (process.env.GOOGLE_CLIENT_ID || '153374584792-psm4sspdc5f999v1f1n1s5ans9u0ggci.apps.googleusercontent.com').trim();
  return json({ supabaseUrl: process.env.SUPABASE_URL.trim(), supabaseAnonKey: process.env.SUPABASE_ANON_KEY.trim(), googleClientId });
});
export const config = { path: '/api/config' };
