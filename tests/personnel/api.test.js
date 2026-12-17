// Tests V66 « Gestion du personnel » sur une copie LOCALE de Supabase (supabase start), aucune donnée réelle.
// Prérequis : base locale chargée avec 00_replica.sql puis supabase/myra_v67_personnel.sql,
// fonction myra-team lancée en local (FN_URL). Usage : node tests/personnel/api.test.js
const { createClient } = require('@supabase/supabase-js');
const { execSync } = require('child_process');
const fs = require('fs'); const path = require('path');
const IMP = require('../../js/ext/personnel-import.js');

const API = process.env.SB_URL || 'http://127.0.0.1:54321';
const FN = process.env.FN_URL || 'http://127.0.0.1:8000/';
const ANON = process.env.SB_ANON; const SERVICE = process.env.SB_SERVICE;
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const DOMAIN = 'lsm.invalid';
const sql = q => execSync(`psql "${DB}" -Atqc ${JSON.stringify(q)}`, { encoding: 'utf8' }).trim();
const admin = createClient(API, SERVICE, { auth: { persistSession: false } });
const results = []; const check = (n, ok, d = '') => { results.push([ok ? 'OK ' : 'ÉCHEC', n, d]); console.log(ok ? 'OK    ' : 'ÉCHEC ', n, ok ? '' : d); };
const client = () => createClient(API, ANON, { auth: { persistSession: false } });
async function signIn(email, password) { const c = client(); const { data, error } = await c.auth.signInWithPassword({ email, password }); return { c, error, token: data?.session?.access_token }; }
async function call(token, body) {
  const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const people = (n, prefix) => Array.from({ length: n }, (_, i) => ({ row_no: i + 2, last_name: `${prefix}${i + 1}`, first_name: ['Grâce', 'Junior', 'Merveille', 'Prince', 'Divine'][i % 5],
  phone: `+242 06 ${String(prefix.length * 1000000 + 100000 + i).padStart(7, '0').replace(/(\d{3})(\d{2})(\d{2})/, '$1 $2 $3')}`, job_title: 'Agent polyvalent', department: 'Production', role: i % 3 ? 'agent' : 'cook', contract_type: 'CDD', hired_at: '01/03/2026' }));
async function bulk(token, rows, extra = {}) {
  let batch = null; const all = [];
  for (let i = 0; i < rows.length; i += 25) {
    const r = await call(token, { action: 'bulk_create', batch_id: batch, total: rows.length, rows: rows.slice(i, i + 25), ...extra });
    if (r.status !== 200) return { error: r.body.error, status: r.status, all };
    batch = r.body.batch_id; all.push(...r.body.results);
  }
  return { batch, all };
}

(async () => {
  const t0 = Date.now();
  // ---------- Remise à zéro de la copie locale ----------
  sql(`delete from public.staff_import_batches; delete from public.employees; delete from auth.users; delete from public.audit_logs; delete from public.app_push_log; delete from public.staff_roles where not is_system; delete from public.role_permissions where role not in ('manager','sales','stock_manager','accountant','employee','driver','site_manager','cashier','cook','agent'); delete from public.stock_locations where name = 'Dépôt Bacongo';`);
  const mk = async (email, job, extra = {}) => { const { data, error } = await admin.auth.admin.createUser({ email, password: 'Motdepasse-1', email_confirm: true, user_metadata: { full_name: email.split('@')[0] }, app_metadata: { myra_job_role: job, myra_active: true, ...extra } }); if (error) throw error; sql(`update public.profiles set job_role = '${job}', account_status = 'active' where id = '${data.user.id}'`); return data.user.id; };
  const ownerId = await mk('patronne@test.cg', 'agent'); sql(`update public.profiles set job_role = 'owner' where id = '${ownerId}'`);
  const adminId = await mk('admin@test.cg', 'admin'); const cashierId = await mk('caisse@test.cg', 'cashier');
  check('Préparation : rôles d’accès dérivés des rôles métiers', sql(`select string_agg(job_role||'='||role, ',' order by job_role) from public.profiles`) === 'admin=admin,cashier=sales,owner=owner');
  const owner = await signIn('patronne@test.cg', 'Motdepasse-1'); const adm = await signIn('admin@test.cg', 'Motdepasse-1'); const cash = await signIn('caisse@test.cg', 'Motdepasse-1');

  // ---------- Sécurité de la fonction ----------
  let r = await call(null, { action: 'create', first_name: 'A', last_name: 'B' }); check('Sans connexion : refusé (401)', r.status === 401, JSON.stringify(r));
  r = await call(cash.token, { action: 'create', first_name: 'Test', last_name: 'Caisse' }); check('Caissier : création refusée (403)', r.status === 403, JSON.stringify(r));
  r = await call(ANON, { action: 'create', first_name: 'Test', last_name: 'Anon' }); check('Clé publique seule : refusé', r.status === 401, JSON.stringify(r));

  // ---------- Création d'un employé ----------
  r = await call(owner.token, { action: 'create', first_name: 'Jean-Éric', last_name: 'Dupont', phone: '06 444 55 66', role: 'cashier', job_title: 'Caissier', department: 'Vente', site: 'Boutique Poto-Poto', contract_type: 'CDI', hired_at: '15/01/2026' });
  const one = r.body;
  check('Création d’un employé : compte + fiche', r.status === 200 && one.login === 'jean.eric.dupont' && one.email === `jean.eric.dupont@${DOMAIN}` && /^.{12}$/.test(one.password || ''), JSON.stringify(r));
  check('Mot de passe provisoire robuste (maj., min., chiffre, symbole)', /[A-Z]/.test(one.password) && /[a-z]/.test(one.password) && /\d/.test(one.password) && /[^A-Za-z0-9]/.test(one.password));
  const emp1 = sql(`select e.matricule||'|'||(e.site_id is not null)||'|'||e.contract_type||'|'||e.hired_at||'|'||p.job_role||'|'||p.role||'|'||p.must_change_password||'|'||p.login from public.employees e join public.profiles p on p.id = e.profile_id where e.id = '${one.employee_id}'`);
  check('Pas d’alerte « compte à activer » pour les comptes créés par l’administrateur', sql(`select count(*) from public.app_push_log where body like '%jean.eric%'`) === '0');
  check('Fiche reliée : matricule, site, contrat, rôle, mot de passe à changer', /^LSM-\d{4}\|true\|cdi\|2026-01-15\|cashier\|sales\|true\|jean\.eric\.dupont$/.test(emp1), emp1);
  let s1 = await signIn(`jean.eric.dupont@${DOMAIN}`, one.password); check('Connexion avec l’identifiant et le mot de passe provisoire', !s1.error, s1.error?.message);
  check('Aucun mot de passe enregistré dans les tables de l’application', sql(`select count(*) from public.staff_import_rows where payload::text ilike '%password%'`) === '0' && !sql(`select string_agg(details::text, ' ') from public.audit_logs`).includes(one.password));
  check('Journal : création tracée au nom de l’administrateur', sql(`select count(*) from public.audit_logs where action = 'staff_account_created' and user_id = '${ownerId}'`) === '1');

  // ---------- 50 puis 100 employés ----------
  let t = Date.now(); let b = await bulk(owner.token, people(50, 'LOT'), { source: 'bulk' });
  check('Création de 50 employés (2 lots)', b.all.length === 50 && b.all.every(x => x.status === 'ok' && x.password && x.login), `${b.error || ''} ${b.all.filter(x => x.status !== 'ok').map(x => x.error).slice(0, 3)}`);
  console.log(`      50 comptes en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  t = Date.now(); b = await bulk(owner.token, people(100, 'CENT'), { source: 'bulk' });
  check('Création de 100 employés (4 lots)', b.all.length === 100 && b.all.every(x => x.status === 'ok'), `${b.error || ''} ${b.all.filter(x => x.status !== 'ok').map(x => x.error).slice(0, 3)}`);
  console.log(`      100 comptes en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  check('151 comptes Auth et fiches reliées', sql(`select count(*) from public.employees where profile_id is not null`) === '151' && sql(`select count(*) from auth.users`) === '154');
  check('Identifiants uniques générés (homonymes numérotés)', new Set(b.all.map(x => x.login)).size === 100 && sql(`select count(*) from public.profiles where login like 'grace.cent%'`) === '20');
  const any = b.all[37]; let s2 = await signIn(any.login_email, any.password); check('Un compte du lot de 100 se connecte', !s2.error, s2.error?.message);
  const perm = (await s2.c.rpc('get_my_permissions')).data; check('Ses droits viennent de son rôle métier', perm?.job_role === 'agent' && perm?.role === 'employee', JSON.stringify(perm));

  // ---------- Import CSV avec erreurs et doublons ----------
  const csv = fs.readFileSync(path.join(__dirname, 'exemple-import.csv'), 'utf8');
  const { records, unknown } = IMP.toRecords(IMP.parseCsv(csv));
  const roles = JSON.parse(sql(`select json_agg(json_build_object('code', code, 'label', label)) from public.staff_roles`));
  const sites = JSON.parse(sql(`select json_agg(json_build_object('id', id, 'name', name)) from public.stock_locations`));
  const existing = JSON.parse(sql(`select coalesce(json_agg(json_build_object('matricule', matricule, 'email', email, 'phone', phone)), '[]') from public.employees`));
  const v = IMP.validate(records, { existing, roles, sites });
  check('CSV lu : 8 lignes, colonnes reconnues (séparateur ;, accents, guillemets)', records.length === 8 && !unknown.length && records[0].first_name === 'Grâce' && records[2].notes === 'Arrive le 3; parle lingala', JSON.stringify(records[2]));
  check('CSV : ligne sans prénom refusée', v.find(x => x.row_no === 4)._errors.includes('Prénom manquant'));
  check('CSV : rôle inconnu refusé', v.find(x => x.row_no === 5)._errors.some(e => /Rôle inconnu/.test(e)));
  check('CSV : doublon dans le fichier repéré (téléphone)', v.find(x => x.row_no === 7)._dups.some(e => /en double \(ligne 2\)/.test(e)), JSON.stringify(v.find(x => x.row_no === 7)));
  check('CSV : doublon avec l’existant repéré (téléphone déjà enregistré)', v.find(x => x.row_no === 8)._dups.some(e => /déjà enregistré/.test(e)), JSON.stringify(v.find(x => x.row_no === 8)));
  check('CSV : rôle écrit en toutes lettres reconnu (« Cuisinier »)', v.find(x => x.row_no === 3).role === 'cook');
  // On envoie toutes les lignes au serveur (comme si l'écran avait été contourné) : il refait les contrôles.
  b = await bulk(owner.token, records, { source: 'import', file_name: 'exemple-import.csv' });
  const st = Object.fromEntries(b.all.map(x => [x.row_no, x]));
  check('Serveur : lignes valides créées', ['2', '3', '6'].every(k => st[k].status === 'ok'), JSON.stringify(b.all.map(x => [x.row_no, x.status, x.error])));
  check('Serveur : doublons écartés sans créer de compte', st[7].status === 'skipped' && st[8].status === 'skipped' && /Doublon/.test(st[8].error));
  check('Serveur : erreurs signalées ligne par ligne', st[4].status === 'error' && st[5].status === 'error' && st[9].status === 'error' && /Site inconnu/.test(st[9].error), JSON.stringify([st[4], st[5], st[9]]));
  const batchId = b.batch;
  check('Suivi du lot enregistré (8 lignes, 3 ok, 2 doublons, 3 erreurs)', sql(`select string_agg(status||':'||n, ',' order by status) from (select status, count(*) n from public.staff_import_rows where batch_id = '${batchId}' group by status) x`) === 'error:3,ok:3,skipped:2');
  // Reprise : on crée le site manquant, on reprend seulement les échecs
  sql(`insert into public.stock_locations (name, kind) values ('Dépôt Bacongo', 'warehouse')`);
  r = await call(owner.token, { action: 'retry_batch', batch_id: batchId });
  check('Reprise des seuls échecs : la ligne au site corrigé passe', r.status === 200 && r.body.results.length === 3 && r.body.results.find(x => x.row_no === 9)?.status === 'ok' && r.body.totals.ok === 4, JSON.stringify(r.body));
  check('Reprise : les lignes déjà créées ne sont pas recréées', sql(`select count(*) from public.employees where last_name = 'MAKAYA'`) === '1');

  // ---------- Doublons à la création individuelle ----------
  r = await call(owner.token, { action: 'create', first_name: 'Autre', last_name: 'Personne', phone: '+242 06 444 55 66', role: 'agent' });
  check('Doublon de téléphone refusé (409)', r.status === 409 && /téléphone/.test(r.body.error), JSON.stringify(r));
  r = await call(owner.token, { action: 'create', first_name: 'Autre', last_name: 'Personne', email: 'caisse@test.cg', role: 'agent' });
  check('Doublon d’e-mail refusé (409)', r.status === 409 && /e-mail/.test(r.body.error), JSON.stringify(r));

  // ---------- Réinitialisation du mot de passe ----------
  r = await call(owner.token, { action: 'reset_password', user_id: one.id });
  check('Réinitialisation : nouveau mot de passe provisoire', r.status === 200 && r.body.password && r.body.password !== one.password);
  check('Ancien mot de passe refusé', !!(await signIn(one.email, one.password)).error);
  s1 = await signIn(one.email, r.body.password); check('Nouveau mot de passe accepté', !s1.error);
  // l'employé change lui-même son mot de passe à la première connexion
  await s1.c.auth.updateUser({ password: 'MonPropreMotDePasse-7' }); await s1.c.rpc('clear_must_change_password');
  check('Première connexion : mot de passe personnel choisi, rappel effacé', sql(`select must_change_password from public.profiles where id = '${one.id}'`) === 'f' && !(await signIn(one.email, 'MonPropreMotDePasse-7')).error);

  // ---------- Suspension, réactivation, départ ----------
  const live = await signIn(one.email, 'MonPropreMotDePasse-7');
  r = await call(owner.token, { action: 'set_status', user_id: one.id, status: 'suspended', reason: 'Absences répétées' });
  check('Suspension acceptée', r.status === 200);
  check('Compte suspendu : connexion refusée', !!(await signIn(one.email, 'MonPropreMotDePasse-7')).error);
  check('Session déjà ouverte : plus aucun droit dans la base', (await live.c.rpc('get_my_permissions')).data?.role === null);
  r = await call(owner.token, { action: 'set_status', user_id: one.id, status: 'active' });
  check('Réactivation : connexion de nouveau possible', r.status === 200 && !(await signIn(one.email, 'MonPropreMotDePasse-7')).error);
  r = await call(owner.token, { action: 'set_status', user_id: one.id, status: 'disabled', reason: 'Départ' });
  check('Départ : accès désactivé et fiche « parti »', r.status === 200 && !!(await signIn(one.email, 'MonPropreMotDePasse-7')).error && sql(`select work_status||'|'||is_active||'|'||(departed_at = current_date) from public.employees where id = '${one.employee_id}'`) === 'left|false|true');
  check('Journal : suspension, réactivation, départ, réinitialisation tracés', sql(`select count(distinct action) from public.audit_logs where action in ('staff_suspended','staff_reactivated','staff_disabled','staff_password_reset')`) === '4');

  // ---------- Garde-fous des administrateurs ----------
  r = await call(adm.token, { action: 'create', first_name: 'Faux', last_name: 'Admin', role: 'admin' });
  check('Administrateur : ne peut pas créer un administrateur', r.status === 403, JSON.stringify(r));
  r = await call(adm.token, { action: 'set_status', user_id: ownerId, status: 'suspended' });
  check('Administrateur : ne peut pas suspendre le super administrateur', r.status === 403, JSON.stringify(r));
  r = await call(owner.token, { action: 'set_status', user_id: ownerId, status: 'suspended' });
  check('Personne ne peut suspendre son propre compte', r.status === 400, JSON.stringify(r));
  let e = (await adm.c.rpc('set_team_member', { p_user: adminId, p_role: 'owner', p_active: true })).error;
  check('Administrateur : ne peut pas changer son propre rôle (fonction)', !!e, e?.message);
  e = (await adm.c.from('profiles').update({ role: 'owner' }).eq('id', adminId)).error;
  check('Administrateur : ne peut pas changer son propre rôle (accès direct)', !!e, e?.message);
  e = (await cash.c.from('profiles').update({ job_role: 'admin' }).eq('id', cashierId)).error;
  check('Simple utilisateur : ne peut pas se donner un rôle', !!e, e?.message);
  e = (await cash.c.from('profiles').insert({ id: cashierId, full_name: 'x', role: 'admin', is_active: true })).error;
  check('Simple utilisateur : ne peut pas créer de compte administrateur', !!e);
  e = (await adm.c.rpc('save_staff_role', { p_code: '', p_label: 'Chef', p_description: '', p_base_role: 'manager' })).error;
  check('Créer un rôle : réservé au super administrateur', !!e, e?.message);
  e = (await adm.c.rpc('get_staff_directory')).error; check('Annuaire : lisible par un administrateur', !e, e?.message);
  e = (await cash.c.rpc('get_staff_directory')).error; check('Annuaire : refusé au caissier', !!e);
  const { data: imp } = await cash.c.from('staff_import_rows').select('*'); check('Suivi des imports : invisible pour un caissier', (imp || []).length === 0);

  // ---------- Rôles personnalisés et permissions ----------
  const { data: role, error: re } = await owner.c.rpc('save_staff_role', { p_code: 'patissier', p_label: 'Pâtissier', p_description: 'Pâtisserie et vitrine', p_base_role: 'employee' });
  check('Super administrateur : rôle « Pâtissier » créé', !re && role?.code === 'patissier', re?.message);
  e = (await owner.c.rpc('set_role_permissions', { p_role: 'patissier', p_pages: ['dashboard', 'products', 'profile'], p_can_delete: false, p_see_costs: false, p_max_discount: 0 })).error;
  check('Super administrateur : écrans du rôle réglés', !e, e?.message);
  e = (await owner.c.rpc('save_staff_role', { p_code: 'chef_admin', p_label: 'Chef', p_description: '', p_base_role: 'admin' })).error;
  check('Un rôle personnalisé ne peut pas avoir les droits d’administration', !!e);

  // ---------- Connexion avec chaque rôle et vérification des permissions ----------
  const ROLES = ['admin', 'site_manager', 'manager', 'cashier', 'cook', 'driver', 'agent', 'stock_manager', 'accountant', 'patissier'];
  const created = {};
  for (const code of ROLES) { r = await call(owner.token, { action: 'create', first_name: 'Test', last_name: code.replace('_', ''), role: code }); created[code] = r.body; }
  const expected = { admin: 'admin', site_manager: 'manager', manager: 'manager', cashier: 'sales', cook: 'employee', driver: 'driver', agent: 'employee', stock_manager: 'stock_manager', accountant: 'accountant', patissier: 'employee' };
  const readEmp = { admin: true, site_manager: true, manager: true, accountant: true };
  for (const code of ROLES) {
    const c = created[code]; const si = await signIn(c.email, c.password);
    const p = (await si.c.rpc('get_my_permissions')).data;
    const { data: emps } = await si.c.from('employees').select('id').limit(5);
    const okPerm = p?.role === expected[code] && (code === 'admin' ? p.all === true : p.job_role === code);
    const okRls = readEmp[code] ? (emps || []).length > 0 : (emps || []).length === 0;
    check(`Connexion « ${code} » : rôle d’accès ${expected[code]}, fiches employés ${readEmp[code] ? 'visibles' : 'cachées'}`, !si.error && okPerm && okRls, JSON.stringify({ err: si.error?.message, p, n: (emps || []).length }));
  }
  const pat = await signIn(created.patissier.email, created.patissier.password);
  check('Rôle personnalisé : écrans propres (et non ceux d’Agent)', JSON.stringify((await pat.c.rpc('get_my_permissions')).data.pages) === '["dashboard","products","profile"]');
  e = (await owner.c.rpc('delete_staff_role', { p_code: 'patissier' })).error; check('Rôle encore attribué : suppression refusée', !!e);
  // Remise maximale du rôle métier appliquée côté serveur (Caissier 15 % alors que « Vente » reste à 10 %)
  await owner.c.rpc('set_role_permissions', { p_role: 'cashier', p_pages: ['sales', 'profile'], p_can_delete: false, p_see_costs: false, p_max_discount: 15 });
  const cs = await signIn(created.cashier.email, created.cashier.password);
  e = (await cs.c.from('sales').insert({ subtotal: 10000, discount: 1200 })).error; check('Remise : 12 % accepté pour un Caissier (limite 15 %)', !e, e?.message);
  e = (await cs.c.from('sales').insert({ subtotal: 10000, discount: 2000 })).error; check('Remise : 20 % refusé pour un Caissier', !!e);
  // Changer le niveau d'accès d'un rôle : les comptes suivent
  await owner.c.rpc('save_staff_role', { p_code: 'patissier', p_label: 'Pâtissier', p_description: '', p_base_role: 'stock_manager' });
  check('Niveau d’accès d’un rôle modifié : ses comptes suivent', sql(`select role from public.profiles where job_role = 'patissier'`) === 'stock_manager');

  // ---------- Clés sensibles ----------
  const front = execSync(`grep -rIl -E "service_role|SERVICE_ROLE|sb_secret_|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\\.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ2cHZmbWxtc3pjb3loamxnYWdvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSI" ${path.resolve(__dirname, '../../js')} ${path.resolve(__dirname, '../../index.html')} || true`, { encoding: 'utf8' }).trim();
  check('Aucune clé secrète dans le code envoyé au navigateur', front === '' || front.split('\n').every(f => /config\.js$/.test(f) && !fs.readFileSync(f, 'utf8').includes('sb_secret_')), front);
  check('Réponses de la fonction sans clé secrète', !JSON.stringify(one).includes(SERVICE.slice(-20)));

  const ko = results.filter(x => x[0] !== 'OK ');
  console.log(`\n${results.length - ko.length}/${results.length} vérifications réussies en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  fs.writeFileSync(path.join(__dirname, 'resultats-api.txt'), results.map(x => x.join(' | ')).join('\n') + `\n\n${results.length - ko.length}/${results.length} réussies\n`);
  process.exit(ko.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
