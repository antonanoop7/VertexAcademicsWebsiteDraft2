// Sign-out: clears the access cookie.
import { json, clearCookie } from '../lib/shared.mjs';
export default async () => json({ ok: true }, 200, { 'set-cookie': clearCookie });
export const config = { path: '/api/leave' };
