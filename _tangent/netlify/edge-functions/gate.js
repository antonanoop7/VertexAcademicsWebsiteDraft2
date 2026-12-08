// Serves /app only to people whose access cookie (set by /api/enter) is valid and unexpired; everyone else goes to the sign-in page.
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function valid(value, secret) {
  const m = /^([0-9a-f-]{36})\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(value || '');
  if (!m || !secret || +m[2] < Date.now() / 1000) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign('HMAC', key, enc.encode(`${m[1]}.${m[2]}`)));
  if (sig.length !== m[3].length) return false;
  let diff = 0; for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ m[3].charCodeAt(i);
  return diff === 0;
}
export default async (request, context) => {
  const secret = (globalThis.Netlify && Netlify.env.get('COOKIE_SECRET')) || '';
  if (await valid(context.cookies.get('tg'), secret)) return context.next();
  return Response.redirect(new URL('/', request.url), 302);
};
export const config = { path: ['/app', '/app/', '/app.html'] };
