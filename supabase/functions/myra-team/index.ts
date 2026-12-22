// Myra V66 — Équipe et accès : comptes du personnel créés par le serveur avec l'API Admin officielle de Supabase Auth.
// La clé service_role reste ici (variable d'environnement de Supabase) : elle n'est jamais envoyée au navigateur.
// Réservé au super administrateur (owner) et aux administrateurs actifs, double authentification comprise :
// le rôle est lu par la base elle-même (get_my_permissions → private.current_staff_role) avec le jeton de la personne connectée.
//
//  { action: 'create', email?, password?, full_name | first_name+last_name, role, phone?, employee… } → un compte (+ fiche employé)
//  { action: 'bulk_create', batch_id?, source?, file_name?, total?, rows: [...] (≤ 25) }  → lot d'un import ou d'une création en masse
//  { action: 'retry_batch', batch_id }                                                    → reprend uniquement les lignes en échec
//  { action: 'reset_password', user_id, password? }                                       → nouveau mot de passe provisoire
//  { action: 'set_status', user_id, status: 'active'|'suspended'|'disabled', reason? }     → suspendre, réactiver, désactiver (départ)
//  { action: 'update', user_id, email?, full_name?, phone? }                              → fiche et e-mail de connexion
//  { action: 'delete', user_id }                                                          → suppression (seulement sans historique)
// Aucun mot de passe n'est enregistré dans la base de l'application : il est renvoyé une seule fois à l'administrateur.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const DOMAIN = (Deno.env.get('STAFF_LOGIN_DOMAIN') || 'lsm.invalid').toLowerCase();
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map(s => s.trim()).filter(Boolean);
const cors = (req: Request) => {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': !ORIGINS.length || ORIGINS.includes(o) ? (o || '*') : ORIGINS[0], 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_ROWS = 25;
const CONTRACTS: Record<string, string> = { cdi: 'cdi', cdd: 'cdd', stage: 'stage', stagiaire: 'stage', interim: 'interim', 'intérim': 'interim', journalier: 'journalier', prestataire: 'prestataire', autre: 'autre' };
const STATUSES: Record<string, string> = { active: 'active', actif: 'active', 'en poste': 'active', trial: 'trial', essai: 'trial', "période d'essai": 'trial', leave: 'leave', 'congé': 'leave', conge: 'leave', suspended: 'suspended', suspendu: 'suspended', left: 'left', parti: 'left', 'départ': 'left' };

type Me = { id: string; role: string; name: string };
type Row = Record<string, unknown>;
type Result = { row_no: number; status: 'ok' | 'error' | 'skipped'; error?: string; code?: number; employee_id?: string | null; user_id?: string | null; login?: string | null; login_email?: string | null; password?: string; full_name?: string };
class Fail extends Error { constructor(msg: string, public code = 400) { super(msg); } }

const s = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max);
const strip = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const digits = (t: string) => t.replace(/\D/g, '');
const phoneKey = (t: string) => digits(t).slice(-9);
const slug = (t: string) => strip(t).replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.');

// Mot de passe provisoire : 12 caractères, majuscules, minuscules, chiffres et un symbole, sans caractères ambigus.
export function tempPassword() {
  const U = 'ABCDEFGHJKMNPQRSTUVWXYZ', L = 'abcdefghjkmnpqrstuvwxyz', D = '23456789', S = '!#$%*+?@', ALL = U + L + D;
  const r = new Uint32Array(16); crypto.getRandomValues(r);
  const c = [U[r[0] % U.length], L[r[1] % L.length], D[r[2] % D.length], S[r[3] % S.length], ...Array.from(r.slice(4, 12), x => ALL[x % ALL.length])];
  for (let i = c.length - 1; i > 0; i--) { const j = r[12 + (i % 4)] % (i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join('');
}

function parseDate(v: unknown): string | null {
  const t = s(v, 30); if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  throw new Fail(`Date d'embauche illisible : « ${t} » (format attendu JJ/MM/AAAA).`);
}

async function whoAmI(token: string): Promise<Me> {
  if (!token) throw new Fail('Connexion requise', 401);
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) throw new Fail('Connexion requise', 401);
  // Le rôle est calculé par la base (compte actif + double authentification si elle est activée).
  const asUser = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: perm } = await asUser.rpc('get_my_permissions');
  if (!perm?.role || !['owner', 'admin'].includes(perm.role)) throw new Fail('Réservé au super administrateur et aux administrateurs.', 403);
  const { data: p } = await admin.from('profiles').select('full_name,email').eq('id', who.user.id).maybeSingle();
  return { id: who.user.id, role: perm.role, name: p?.full_name || p?.email || 'Administrateur' };
}

async function audit(me: Me, action: string, table: string, id: string | null, summary: string, details: Record<string, unknown> = {}) {
  await admin.from('audit_logs').insert({ user_id: me.id, user_name: me.name, action, table_name: table, record_id: id, summary: summary.slice(0, 160), details });
}

async function target(me: Me, id: string) {
  if (!id) throw new Fail('Membre introuvable.', 404);
  if (id === me.id) throw new Fail('Utilisez « Mon profil » pour votre propre compte.');
  const { data: t } = await admin.from('profiles').select('id,role,job_role,full_name,account_status').eq('id', id).maybeSingle();
  if (!t) throw new Fail('Membre introuvable.', 404);
  if (me.role !== 'owner' && ['owner', 'admin'].includes(t.role)) throw new Fail('Seul le super administrateur peut modifier ce compte.', 403);
  return t;
}

// Rôles et sites, chargés une fois par requête
async function context() {
  const [{ data: roles }, { data: sites }] = await Promise.all([admin.from('staff_roles').select('code,label,base_role'), admin.from('stock_locations').select('id,name')]);
  return { roles: roles || [], sites: sites || [] };
}
type Ctx = Awaited<ReturnType<typeof context>>;

function normalize(me: Me, ctx: Ctx, input: Row) {
  const first = s(input.first_name ?? input.prenom, 60), last = s(input.last_name ?? input.nom, 60);
  const full = s(input.full_name, 120) || [first, last].filter(Boolean).join(' ');
  if (!s(input.full_name) && (!first || !last)) throw new Fail(first || last ? (last ? 'Prénom manquant.' : 'Nom manquant.') : 'Nom et prénom obligatoires.');
  if (full.length < 2) throw new Fail('Nom et prénom obligatoires.');
  const rawRole = s(input.role ?? input.job_role, 60) || 'agent';
  const k = strip(rawRole);
  const role = ctx.roles.find(r => r.code === rawRole || strip(r.label) === k) || (k === 'sales' ? ctx.roles.find(r => r.code === 'cashier') : k === 'employee' ? ctx.roles.find(r => r.code === 'agent') : null);
  if (!role) throw new Fail(`Rôle inconnu : « ${rawRole} ».`);
  if (role.base_role === 'owner') throw new Fail('Le rôle Super administrateur ne peut pas être donné par import.', 403);
  if (role.base_role === 'admin' && me.role !== 'owner') throw new Fail('Seul le super administrateur peut créer un administrateur.', 403);
  let site_id: string | null = null;
  const site = s(input.site ?? input.site_id, 80);
  if (site) { const f = ctx.sites.find(x => x.id === site || strip(x.name) === strip(site)); if (!f) throw new Fail(`Site inconnu : « ${site} ».`); site_id = f.id; }
  const ct = s(input.contract_type ?? input.type_contrat, 30); const contract_type = ct ? CONTRACTS[strip(ct)] : null;
  if (ct && !contract_type) throw new Fail(`Type de contrat inconnu : « ${ct} » (CDI, CDD, stage, intérim, journalier, prestataire, autre).`);
  const st = s(input.work_status ?? input.statut, 30); const work_status = st ? STATUSES[strip(st)] || STATUSES[st.toLowerCase()] : 'active';
  if (!work_status) throw new Fail(`Statut inconnu : « ${st} ».`);
  const email = s(input.email, 120).toLowerCase() || null;
  if (email && !EMAIL.test(email)) throw new Fail(`Adresse e-mail invalide : « ${email} ».`);
  const phone = s(input.phone ?? input.telephone, 30) || null;
  if (phone && digits(phone).length < 8) throw new Fail(`Téléphone invalide : « ${phone} ».`);
  const salary = input.monthly_salary === undefined || input.monthly_salary === '' ? undefined : Number(String(input.monthly_salary).replace(/[\s\u00a0]/g, '').replace(',', '.'));
  if (salary !== undefined && (!Number.isFinite(salary) || salary < 0)) throw new Fail('Salaire invalide.');
  return {
    first_name: first || null, last_name: last || null, full_name: full, email, phone, role,
    job_title: s(input.job_title ?? input.poste, 80) || null, department: s(input.department ?? input.departement, 80) || null,
    site_id, contract_type, work_status, hired_at: parseDate(input.hired_at ?? input.date_embauche), matricule: s(input.matricule, 30).toUpperCase() || null,
    notes: s(input.notes ?? input.observations, 1000) || null, monthly_salary: salary,
    create_account: input.create_account !== false, employee_id: s(input.employee_id, 40) || null,
    password: s(input.password, 72) || null, login: slug(s(input.login, 60)) || null,
  };
}

async function duplicates(n: ReturnType<typeof normalize>) {
  const { data, error } = await admin.rpc('staff_find_duplicates', { p_matricule: n.matricule, p_email: n.email, p_phone: n.phone, p_exclude: n.employee_id });
  if (error) throw new Fail('Vérification des doublons : ' + error.message, 500);
  const label: Record<string, string> = { matricule: 'matricule', email: 'e-mail', phone: 'téléphone' };
  return [...new Set((data || []).map((d: { kind: string; value: string; full_name: string }) => `${label[d.kind]} ${d.value} déjà utilisé (${d.full_name})`))] as string[];
}

async function freeLogin(base: string) {
  const root = (base || 'membre').slice(0, 40);
  for (let i = 1; i < 500; i++) {
    const login = i === 1 ? root : `${root}${i}`;
    const { data } = await admin.from('profiles').select('id').or(`login.eq.${login},email.eq.${login}@${DOMAIN}`).limit(1);
    if (!data?.length) return login;
  }
  throw new Fail('Impossible de trouver un identifiant libre.');
}

async function processRow(me: Me, ctx: Ctx, input: Row, rowNo: number): Promise<Result> {
  let createdUser: string | null = null;
  try {
    const n = normalize(me, ctx, input);
    let existing: { id: string; profile_id: string | null; full_name: string } | null = null;
    if (n.employee_id) {
      const { data } = await admin.from('employees').select('id,profile_id,full_name').eq('id', n.employee_id).maybeSingle();
      if (!data) throw new Fail('Fiche employé introuvable.', 404);
      if (data.profile_id && n.create_account) return { row_no: rowNo, status: 'skipped', error: `${data.full_name} a déjà un compte.`, employee_id: data.id, full_name: data.full_name };
      existing = data;
    }
    const dup = await duplicates(n);
    if (dup.length) return { row_no: rowNo, status: 'skipped', error: 'Doublon : ' + dup.join(' ; '), full_name: n.full_name };

    let login: string | null = null, loginEmail: string | null = null, password: string | undefined;
    if (n.create_account) {
      login = await freeLogin(n.login || slug([n.first_name, n.last_name].filter(Boolean).join(' ') || n.full_name));
      loginEmail = n.email || `${login}@${DOMAIN}`;
      password = n.password && n.password.length >= 8 ? n.password : tempPassword();
      const { data, error } = await admin.auth.admin.createUser({
        email: loginEmail, password, email_confirm: true, user_metadata: { full_name: n.full_name, myra_staff: '1' },
        app_metadata: { myra_role: n.role.base_role, myra_job_role: n.role.code, myra_active: true, myra_login: login, myra_must_change: true },
      });
      if (error) {
        if (/already|registered|exists/i.test(error.message)) return { row_no: rowNo, status: 'skipped', error: `Doublon : un compte existe déjà avec ${loginEmail}.`, full_name: n.full_name };
        throw new Fail(error.message);
      }
      createdUser = data.user.id;
      // La fiche « profiles » est créée par le déclencheur ; on la complète (téléphone, identifiant, rôle métier).
      const { error: pe } = await admin.from('profiles').upsert({ id: createdUser, full_name: n.full_name, email: loginEmail, phone: n.phone, role: n.role.base_role,
        job_role: n.role.code, account_status: 'active', is_active: true, login, must_change_password: true, updated_at: new Date().toISOString() });
      if (pe) throw new Fail('Fiche du compte : ' + pe.message);
    }
    const emp: Row = { full_name: n.full_name, first_name: n.first_name, last_name: n.last_name, phone: n.phone, email: n.email, job_title: n.job_title || n.role.label,
      department: n.department, site_id: n.site_id, contract_type: n.contract_type, work_status: n.work_status, hired_at: n.hired_at, notes: n.notes, created_by: me.id };
    if (n.matricule) emp.matricule = n.matricule;
    if (n.monthly_salary !== undefined) emp.monthly_salary = n.monthly_salary;
    if (createdUser) emp.profile_id = createdUser;
    let employeeId: string;
    if (existing) {
      // compte créé pour une fiche existante : on ne remplace que ce qui est fourni
      const patch: Row = Object.fromEntries(Object.entries(emp).filter(([k, v]) => v !== null && v !== undefined && !['full_name', 'created_by', 'work_status', 'job_title'].includes(k)));
      const { error } = await admin.from('employees').update(patch).eq('id', existing.id);
      if (error) throw new Fail('Fiche employé : ' + error.message);
      employeeId = existing.id;
    } else {
      const { data, error } = await admin.from('employees').insert(emp).select('id').single();
      if (error) throw new Fail(/duplicate|unique/i.test(error.message) ? 'Doublon : matricule ou e-mail déjà utilisé.' : 'Fiche employé : ' + error.message);
      employeeId = data.id;
    }
    await audit(me, n.create_account ? 'staff_account_created' : 'staff_employee_created', n.create_account ? 'profiles' : 'employees', createdUser || employeeId,
      `${n.full_name}${login ? ' · ' + login : ''} · ${n.role.label}`, { role: n.role.code, login, employee_id: employeeId });
    return { row_no: rowNo, status: 'ok', employee_id: employeeId, user_id: createdUser, login, login_email: loginEmail, password, full_name: n.full_name };
  } catch (e) {
    if (createdUser) await admin.auth.admin.deleteUser(createdUser).catch(() => {}); // rien à moitié : le compte est retiré si la fiche échoue
    const msg = e instanceof Fail ? e.message : String((e as Error)?.message || e);
    return { row_no: rowNo, status: e instanceof Fail && /^Doublon/.test(msg) ? 'skipped' : 'error', error: msg, code: e instanceof Fail ? e.code : 500, full_name: s(input.full_name) || [s(input.first_name ?? input.prenom), s(input.last_name ?? input.nom)].filter(Boolean).join(' ') };
  }
}

async function saveRows(batchId: string, results: Result[]) {
  for (const r of results) {
    await admin.from('staff_import_rows').update({ status: r.status, error: r.error || null, employee_id: r.employee_id || null, user_id: r.user_id || null, login: r.login || null, updated_at: new Date().toISOString() })
      .eq('batch_id', batchId).eq('row_no', r.row_no);
  }
  await admin.from('staff_import_batches').update({ updated_at: new Date().toISOString() }).eq('id', batchId);
}

async function summary(batchId: string) {
  const { data } = await admin.from('staff_import_rows').select('status').eq('batch_id', batchId);
  const c = { ok: 0, error: 0, skipped: 0, pending: 0 } as Record<string, number>;
  (data || []).forEach((r: { status: string }) => { c[r.status] = (c[r.status] || 0) + 1; });
  return c;
}

async function handle(me: Me, input: Row) {
  const action = String(input.action || '');

  if (action === 'create') {
    const ctx = await context();
    const r = await processRow(me, ctx, { ...input, create_account: true }, 1);
    if (r.status !== 'ok') throw new Fail(r.error || 'Création impossible.', r.status === 'skipped' ? 409 : r.code === 403 ? 403 : 400);
    return { id: r.user_id, employee_id: r.employee_id, login: r.login, email: r.login_email, password: r.password, full_name: r.full_name };
  }

  if (action === 'bulk_create' || action === 'retry_batch') {
    let batchId = s(input.batch_id, 40);
    let rows: { row_no: number; payload: Row }[];
    if (action === 'bulk_create') {
      const list = Array.isArray(input.rows) ? input.rows as Row[] : [];
      if (!list.length) throw new Fail('Aucune ligne à traiter.');
      if (list.length > MAX_ROWS) throw new Fail(`${MAX_ROWS} lignes au maximum par envoi.`);
      if (!batchId) {
        const { data, error } = await admin.from('staff_import_batches').insert({ created_by: me.id, source: s(input.source, 20) || 'import', file_name: s(input.file_name, 200) || null, total: Number(input.total) || list.length }).select('id').single();
        if (error) throw new Fail(error.message, 500);
        batchId = data.id;
      } else {
        const { data } = await admin.from('staff_import_batches').select('id').eq('id', batchId).maybeSingle();
        if (!data) throw new Fail('Lot introuvable.', 404);
      }
      rows = list.map((r, i) => { const { password: _p, ...payload } = r; return { row_no: Number(r.row_no) || i + 1, payload }; });
      await admin.from('staff_import_rows').upsert(rows.map(r => ({ batch_id: batchId, row_no: r.row_no, payload: r.payload, status: 'pending', updated_at: new Date().toISOString() })), { onConflict: 'batch_id,row_no' });
    } else {
      if (!batchId) throw new Fail('Lot introuvable.', 404);
      const { data } = await admin.from('staff_import_rows').select('row_no,payload').eq('batch_id', batchId).in('status', ['error', 'pending']).order('row_no').limit(MAX_ROWS);
      rows = (data || []) as { row_no: number; payload: Row }[];
    }
    const ctx = await context();
    const results: Result[] = [];
    for (const r of rows) results.push(await processRow(me, ctx, r.payload, r.row_no));
    // compteur de tentatives
    if (rows.length) { const { data: cur } = await admin.from('staff_import_rows').select('row_no,attempts').eq('batch_id', batchId).in('row_no', rows.map(r => r.row_no));
      for (const c of cur || []) await admin.from('staff_import_rows').update({ attempts: (c.attempts || 0) + 1 }).eq('batch_id', batchId).eq('row_no', c.row_no); }
    await saveRows(batchId, results);
    return { batch_id: batchId, results, totals: await summary(batchId) };
  }

  if (action === 'reset_password') {
    const t = await target(me, s(input.user_id, 40));
    const password = s(input.password, 72) || tempPassword();
    if (password.length < 8) throw new Fail('Le mot de passe provisoire doit contenir au moins 8 caractères.');
    const { error } = await admin.auth.admin.updateUserById(t.id, { password });
    if (error) throw new Fail(error.message);
    await admin.from('profiles').update({ must_change_password: true, updated_at: new Date().toISOString() }).eq('id', t.id);
    await audit(me, 'staff_password_reset', 'profiles', t.id, `Mot de passe réinitialisé : ${t.full_name}`);
    return { ok: true, password };
  }

  if (action === 'set_status') {
    const t = await target(me, s(input.user_id, 40));
    const status = s(input.status, 20);
    if (!['active', 'suspended', 'disabled'].includes(status)) throw new Fail('État inconnu.');
    if (t.role === 'owner' && status !== 'active') {
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner').eq('is_active', true).neq('id', t.id);
      if (!count) throw new Fail('Il doit rester au moins un super administrateur actif.', 403);
    }
    // Suspendu ou parti : connexion bloquée par Supabase Auth (bannissement) ET droits coupés dans la base (is_active).
    const { error } = await admin.auth.admin.updateUserById(t.id, { ban_duration: status === 'active' ? 'none' : '876000h' });
    if (error) throw new Fail(error.message);
    const reason = s(input.reason, 300) || null;
    await admin.from('profiles').update({ account_status: status, is_active: status === 'active', status_reason: reason, updated_at: new Date().toISOString() }).eq('id', t.id);
    if (status === 'disabled') await admin.from('employees').update({ work_status: 'left' }).eq('profile_id', t.id).neq('work_status', 'left');
    if (status === 'active') await admin.from('employees').update({ work_status: 'active' }).eq('profile_id', t.id).in('work_status', ['left', 'suspended']);
    await audit(me, status === 'active' ? 'staff_reactivated' : status === 'suspended' ? 'staff_suspended' : 'staff_disabled', 'profiles', t.id,
      `${status === 'active' ? 'Compte réactivé' : status === 'suspended' ? 'Compte suspendu' : 'Accès désactivé (départ)'} : ${t.full_name}`, reason ? { motif: reason } : {});
    return { ok: true, status };
  }

  if (action === 'update') {
    const t = await target(me, s(input.user_id, 40));
    const patch: Row = { updated_at: new Date().toISOString() };
    if (typeof input.full_name === 'string') { const n = input.full_name.trim().slice(0, 120); if (n.length < 2) throw new Fail('Le nom est obligatoire.'); patch.full_name = n; }
    if (typeof input.phone === 'string') patch.phone = input.phone.trim().slice(0, 30) || null;
    if (typeof input.email === 'string' && input.email.trim()) {
      const email = input.email.trim().toLowerCase();
      if (!EMAIL.test(email)) throw new Fail('Adresse e-mail invalide.');
      const { error } = await admin.auth.admin.updateUserById(t.id, { email, email_confirm: true });
      if (error) { const dup = /already|registered|exists/i.test(error.message); throw new Fail(dup ? 'Cette adresse e-mail est déjà utilisée.' : error.message, dup ? 409 : 400); }
      patch.email = email;
    }
    await admin.from('profiles').update(patch).eq('id', t.id);
    return { ok: true };
  }

  if (action === 'delete') {
    const t = await target(me, s(input.user_id, 40));
    if (t.role === 'owner') throw new Fail('Un super administrateur ne peut pas être supprimé.', 403);
    const checks: [string, string][] = [['sales', 'created_by'], ['payments', 'received_by'], ['customer_orders', 'created_by'], ['customer_orders', 'driver_id'], ['expenses', 'created_by'], ['cash_closings', 'user_id'], ['promo_campaigns', 'created_by'], ['product_movements', 'created_by']];
    for (const [tbl, col] of checks) {
      const { count } = await admin.from(tbl).select('id', { count: 'exact', head: true }).eq(col, t.id);
      if (count) { const e = new Fail(`${t.full_name || 'Ce membre'} a déjà un historique (ventes, paiements, commandes…). Désactivez son compte plutôt que de le supprimer : l’historique reste intact.`, 409); (e as any).has_history = true; throw e; }
    }
    const { error } = await admin.auth.admin.deleteUser(t.id);
    if (error) throw new Fail(error.message);
    await audit(me, 'staff_account_deleted', 'profiles', null, `Compte supprimé : ${t.full_name}`);
    return { ok: true };
  }

  throw new Fail('Action inconnue');
}

Deno.serve(async req => {
  const CORS = cors(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  let input: Row;
  try { input = await req.json(); } catch { return json({ error: 'Requête invalide' }, 400); }
  try {
    const me = await whoAmI((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
    return json(await handle(me, input));
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message, ...((e as any).has_history ? { has_history: true } : {}) }, e.code);
    console.error(e instanceof Error ? e.message : String(e));
    return json({ error: 'Erreur du serveur. Réessayez.' }, 500);
  }
});
