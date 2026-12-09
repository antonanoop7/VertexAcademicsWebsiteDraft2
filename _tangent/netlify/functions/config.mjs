// Public settings the browser needs to talk to Supabase (the anon key is safe to share; the database rules protect the data).
import { safe, json, missing } from '../lib/shared.mjs';
export default safe(async () => {
  const miss = missing(['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  if (miss.length) return json({ error: 'Missing settings: ' + miss.join(', ') }, 500);
  return json({ supabaseUrl: process.env.SUPABASE_URL.trim(), supabaseAnonKey: process.env.SUPABASE_ANON_KEY.trim() });
});
export const config = { path: '/api/config' };
