// Teacher only: every student who has signed up, with their access, school and saved progress.
// Read with the service key on the server, after checking the caller is in the admins table.
import { safe, json, userFrom, accessFor, sbSelect } from '../lib/shared.mjs';

const parse = s => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch (e) { return null; } };

export default safe(async (req) => {
  const user = await userFrom(req);
  if (!user) return json({ error: 'Not signed in' }, 401);
  const me = await accessFor(user);
  if (!me.isAdmin) return json({ error: 'Teachers only' }, 403);

  let profiles;
  try { profiles = await sbSelect('profiles', 'select=id,name,email,created_at,school,school_suburb&order=created_at.desc'); }
  catch (e) { profiles = await sbSelect('profiles', 'select=id,name,email,created_at&order=created_at.desc'); } // before the school columns are added
  const [admins, free, subs, progress] = await Promise.all([
    sbSelect('admins', 'select=email'), sbSelect('free_access', 'select=email'),
    sbSelect('subscriptions', 'select=user_id,status,canceled_date'), sbSelect('progress', 'select=user_id,data,updated_at')
  ]);
  const isAdmin = new Set(admins.map(a => (a.email || '').toLowerCase())), isFree = new Set(free.map(a => (a.email || '').toLowerCase()));
  const subOf = new Map(subs.map(s => [s.user_id, s])), progOf = new Map(progress.map(p => [p.user_id, p]));

  const students = profiles.filter(p => !isAdmin.has((p.email || '').toLowerCase())).map(p => {
    const row = progOf.get(p.id), d = (row && row.data) || {}, main = parse(d['tangent-proto-v1']) || {};
    // Marks: question id -> [mark, time]. Generated practice questions are left out.
    const q = {}; Object.entries((main.y12 && main.y12.q) || {}).forEach(([id, r]) => { if (r && typeof r.mark === 'number' && !id.startsWith('g~')) q[id] = [r.mark, r.at || 0]; });
    // Practice exams, from every course's exam store.
    const exams = [];
    Object.keys(d).filter(k => /^tangent-exams-/.test(k)).forEach(k => { const ex = parse(d[k]); ((ex && ex.history) || []).forEach(h => { if (h && h.max) exams.push({ got: h.got, max: h.max, at: h.at, name: h.name || '' }); }); });
    const sub = subOf.get(p.id);
    return {
      id: p.id, name: p.name || '', email: p.email || '', joined: p.created_at, school: p.school || '', suburb: p.school_suburb || '',
      access: isFree.has((p.email || '').toLowerCase()) ? 'free' : sub && sub.status === 'ACTIVE' ? 'paid' : 'none',
      active: row ? row.updated_at : null, level: main.level || '', days: Array.isArray(main.days) ? main.days.slice(-60) : [], conf: main.conf || {}, q, exams
    };
  });
  return json({ students });
});
export const config = { path: '/api/students' };
