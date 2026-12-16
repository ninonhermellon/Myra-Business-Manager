/* LSM Business Manager V39, Administration : Utilisateurs (créer, modifier, supprimer), droits par rôle, journal d'activité,
   et application des droits dans l'interface (menu filtré, boutons de suppression, coûts). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money } = X;
  /* V66 : rôles métiers (table staff_roles). Chacun repose sur un des 8 rôles d'accès de la base (base_role). */
  const ROLES = { owner: 'Super administrateur', admin: 'Administrateur', site_manager: 'Responsable de site', manager: 'Gérant', cashier: 'Caissier', cook: 'Cuisinier', driver: 'Livreur', agent: 'Agent', stock_manager: 'Gestionnaire de stock', accountant: 'Comptable' };
  const ROLE_HELP = { owner: 'Tous les droits : comptes, rôles, permissions, sites, historique', admin: 'Tout, sauf toucher au super administrateur et aux administrateurs', site_manager: 'Pilote un site : ventes, stock, équipe, caisse', manager: 'Gère ventes, stock, clients, équipe au quotidien', cashier: 'Ventes, encaissements, clients, commandes', cook: 'Production, recettes, hygiène, stock de cuisine', driver: 'Ses livraisons uniquement', agent: 'Accès de base', stock_manager: 'Produits, stock, achats', accountant: 'Paiements, dépenses, rapports' };
  const BASE = { owner: 'owner', admin: 'admin', site_manager: 'manager', manager: 'manager', cashier: 'sales', cook: 'employee', driver: 'driver', agent: 'employee', stock_manager: 'stock_manager', accountant: 'accountant' };
  const LEGACY = { sales: 'cashier', employee: 'agent' };
  const roleLabel = r => ROLES[LEGACY[r] || r] || r || 'Non renseigné';
  window.MyraRoles = {
    labels: ROLES, help: ROLE_HELP, base: BASE,
    codes: () => Object.keys(ROLES),
    label: p => p ? roleLabel(typeof p === 'string' ? p : (p.job_role || p.role)) : 'Utilisateur',
    async load(sb) {
      const { data, error } = await sb.from('staff_roles').select('code,label,description,base_role,is_system,sort_order').order('sort_order').order('label');
      if (error || !data?.length) return;
      Object.keys(ROLES).forEach(k => { delete ROLES[k]; });
      data.forEach(r => { ROLES[r.code] = r.label; ROLE_HELP[r.code] = r.description || ''; BASE[r.code] = r.base_role; });
      document.dispatchEvent(new CustomEvent('myra:roles'));
    }
  };
  const isBoss = () => ['owner', 'admin'].includes(A()?.state?.profile?.role);
  const fdt = d => d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'jamais';
  const tempPw = () => { const c = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'; const a = new Uint32Array(10); crypto.getRandomValues(a); return Array.from(a, x => c[x % c.length]).join(''); };

  X.menu('ADMINISTRATION', [['users', 'Utilisateurs', 'fa-users-gear'], ['permissions', 'Droits par rôle', 'fa-user-lock'], ['activity', 'Journal d’activité', 'fa-clock-rotate-left']]);

  /* ---------- Droits de la personne connectée ---------- */
  const ALWAYS = ['profile', 'notifications', 'display'];
  const ADMIN_ONLY = ['users', 'staff', 'permissions', 'activity', 'activation', 'company_settings']; // V57 : comme dans la base (propriétaire / administrateur)
  const navIds = () => new Set((A()?.groups || []).flatMap(g => g.items.map(i => i[0])));
  window.MyraPerm = {
    data: null,
    async load(user, offline) {
      const key = 'myra_perm_' + (user?.id || '');
      if (navigator.onLine) {
        const { data, error } = await A().sb.rpc('get_my_permissions');
        window.MyraRoles.load(A().sb).catch(() => {});
        if (!error && data) { this.data = data; try { localStorage.setItem(key, JSON.stringify(data)); } catch (_) {} }
      }
      if (!this.data) { try { this.data = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) {} }
      this.apply();
    },
    all() { if (this.data && this.data.role) return !!this.data.all; const r = A()?.state?.profile?.role; return ['owner', 'admin', 'super_admin'].includes(r); },
    page(id) {
      if (this.all()) return true;
      if (ADMIN_ONLY.includes(id)) return false;
      if (ALWAYS.includes(id) || !this.data) return true;
      if (!navIds().has(id)) return true;               // sous-pages (fiches, formulaires) : protégées par la base
      return (this.data.pages || []).includes(id);
    },
    can(k) { return this.all() || !!this.data?.[k]; },
    apply() {
      document.body.classList.toggle('perm-no-delete', !this.can('can_delete'));
      document.body.classList.toggle('perm-no-costs', !this.can('see_costs'));
      document.dispatchEvent(new CustomEvent('myra:perm')); // V57 : la barre du bas se règle sur les droits
    }
  };

  /* ---------- Liste de l'équipe (page Utilisateurs + Paramètres) ---------- */
  async function invokeTeam(app, body) {
    const { data, error } = await app.sb.functions.invoke('myra-team', { body });
    if (error) { let m = error.message, extra = {}; try { extra = await error.context.json(); m = extra.error || m; } catch (_) {} const e = new Error(m); e.info = extra; throw e; }
    if (data?.error) { const e = new Error(data.error); e.info = data; throw e; } return data;
  }
  function shareAccess(app, name, email, pw) {
    const url = location.origin + location.pathname;
    const msg = `Bonjour ${String(name).split(' ')[0]}, votre accès à LSM Business Manager est prêt.\nAdresse : ${url}\nE-mail : ${email}\nMot de passe provisoire : ${pw}\nChangez-le dès la première connexion (Mon profil › Sécurité).`;
    const m = X.modal('Accès à transmettre', `<p>Transmettez ces informations à <b>${esc(name)}</b> (en main propre ou par WhatsApp). Le mot de passe ne sera plus affiché ensuite.</p><pre class="tm-cred">${esc(msg)}</pre>`, '<button type="button" class="btn light" id="tmCopy"><i class="fa-solid fa-copy"></i> Copier</button><button type="button" class="btn primary" id="tmWa"><i class="fa-brands fa-whatsapp"></i> WhatsApp</button>');
    m.el.querySelector('#tmCopy').onclick = async () => { try { await navigator.clipboard.writeText(msg); app.toast('Copié.'); } catch (_) { app.toast('Copie impossible : sélectionnez le texte.', true); } };
    m.el.querySelector('#tmWa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  }

  X.teamList = async function teamList(root, app, opts = {}) {
    if (!root) return;
    const box = root.querySelector('#tmList'); const meId = app.state.user?.id; const meRole = app.state.profile?.role;
    const st = { q: '', status: '', role: '' };
    const roleOpts = cur => Object.keys(ROLES).filter(r => r !== 'owner' || r === cur).filter(r => meRole === 'owner' || !['owner', 'admin'].includes(BASE[r]) || r === cur).map(r => `<option value="${r}" ${r === cur ? 'selected' : ''}>${esc(roleLabel(r))}</option>`).join('');
    let rows = [];
    const stateOf = r => r.is_active ? 'on' : r.last_sign_in_at ? 'off' : 'wait';
    function draw() {
      const q = st.q.toLowerCase();
      const list = rows.filter(r => (!q || `${r.full_name} ${r.email} ${r.phone || ''} ${r.login || ''}`.toLowerCase().includes(q)) && (!st.status || stateOf(r) === st.status) && (!st.role || (r.job_role || LEGACY[r.role] || r.role) === st.role));
      const pending = rows.filter(r => stateOf(r) === 'wait').length;
      const kp = root.querySelector('#tmKpis');
      if (kp) kp.innerHTML = X.kpis([['fa-users', 'Comptes', rows.length, 'au total', 'k-green'], ['fa-circle-check', 'Actifs', rows.filter(r => r.is_active).length, 'peuvent se connecter', 'k-blue'], ['fa-hourglass-half', 'En attente', pending, 'à activer', 'k-amber'], ['fa-ban', 'Désactivés', rows.filter(r => stateOf(r) === 'off').length, 'sans accès', 'k-pink']]);
      box.innerHTML = (pending ? `<div class="tm-alert"><i class="fa-solid fa-hourglass-half"></i> ${pending} compte${pending > 1 ? 's' : ''} en attente d’activation : choisissez le rôle puis « Activer ».</div>` : '')
        + (list.length ? list.map(r => {
          const me = r.id === meId; const locked = me || (meRole !== 'owner' && ['owner', 'admin'].includes(r.role)); const jr = r.job_role || LEGACY[r.role] || r.role;
          const av = r.avatar_url ? `<img src="${esc(r.avatar_url)}" alt="">` : esc(app.initials(r.full_name || r.email || '?'));
          const s = stateOf(r);
          return `<div class="tm-row ${s === 'wait' ? 'pending' : ''}" data-id="${r.id}">
            <span class="tm-av">${av}</span>
            <span class="tm-who"><b>${esc(r.full_name || 'Non renseigné')}${me ? ' <em>(vous)</em>' : ''}</b><small>${esc(r.email || '')}${r.phone ? ', ' + esc(r.phone) : ''}</small><small>Dernière connexion : ${esc(fdt(r.last_sign_in_at))}</small></span>
            <span class="tm-ctl">${locked ? `<span class="tm-role">${esc(roleLabel(jr))}</span>` : `<select data-role aria-label="Rôle de ${esc(r.full_name || '')}" title="${esc(ROLE_HELP[jr] || '')}">${roleOpts(jr)}</select>`}
              <span class="tm-state ${r.is_active ? 'on' : 'off'}">${r.is_active ? 'Actif' : s === 'off' ? 'Désactivé' : 'En attente'}</span>
              ${locked ? '' : `<button type="button" class="btn ${r.is_active ? 'light' : 'primary'} sm" data-active="${r.is_active ? 0 : 1}">${r.is_active ? 'Désactiver' : 'Activer'}</button>
                <button type="button" class="btn light sm" data-edit title="Modifier la fiche" aria-label="Modifier ${esc(r.full_name || '')}"><i class="fa-solid fa-pen"></i></button>
                <button type="button" class="btn light sm" data-pw title="Nouveau mot de passe provisoire" aria-label="Nouveau mot de passe"><i class="fa-solid fa-key"></i></button>
                ${r.role === 'owner' ? '' : `<button type="button" class="btn light sm tm-del" data-del title="Supprimer le compte" aria-label="Supprimer ${esc(r.full_name || '')}"><i class="fa-solid fa-trash"></i></button>`}`}</span>
          </div>`;
        }).join('') : '<p class="muted" style="padding:14px 0">Aucun compte ne correspond.</p>')
        + (opts.compact ? `<div class="actions" style="margin-top:10px"><button type="button" class="btn light sm" data-go-users><i class="fa-solid fa-users-gear"></i> Ouvrir la gestion complète des utilisateurs</button></div>` : '');
      box.querySelector('[data-go-users]')?.addEventListener('click', () => app.navigate('users'));
      box.querySelectorAll('.tm-row').forEach(row => {
        const r = rows.find(x => x.id === row.dataset.id); const sel = row.querySelector('[data-role]');
        const save = async (role, active, okMsg) => {
          const { error } = await app.sb.rpc('set_team_member', { p_user: r.id, p_role: role, p_active: active, p_name: null });
          if (error) { app.toast(X.explain(error), true); return load(); }
          app.toast(okMsg); load();
        };
        if (sel) sel.onchange = () => save(sel.value, r.is_active, `${r.full_name} : ${roleLabel(sel.value)}.`);
        const act = row.querySelector('[data-active]');
        if (act) act.onclick = () => { const on = act.dataset.active === '1'; if (!on && !confirm(`Désactiver ${r.full_name} ? Il ne pourra plus se connecter.`)) return; save(sel ? sel.value : jr, on, on ? `${r.full_name} peut maintenant se connecter.` : `${r.full_name} est désactivé.`); };
        row.querySelector('[data-pw]')?.addEventListener('click', async () => {
          if (!confirm(`Créer un nouveau mot de passe provisoire pour ${r.full_name} ?`)) return;
          const p = tempPw(); try { await invokeTeam(app, { action: 'reset_password', user_id: r.id, password: p }); shareAccess(app, r.full_name || '', r.email || '', p); } catch (e) { app.toast(e.message, true); }
        });
        row.querySelector('[data-edit]')?.addEventListener('click', () => edit(r));
        row.querySelector('[data-del]')?.addEventListener('click', () => del(r));
      });
    }
    async function load() {
      const { data, error } = await app.sb.rpc('get_team_accounts');
      if (error) { box.innerHTML = `<p class="muted">${esc(X.explain(error))}</p>`; return; }
      rows = data || []; draw();
    }
    function edit(r) {
      const m = X.modal('Modifier ' + (r.full_name || 'le membre'), `<div class="form-grid">
          <label class="field full-span">Nom complet<input name="full_name" required minlength="2" maxlength="120" value="${esc(r.full_name || '')}"></label>
          <label class="field">E-mail de connexion<input name="email" type="email" required value="${esc(r.email || '')}"></label>
          <label class="field">Téléphone<input name="phone" type="tel" value="${esc(r.phone || '')}" placeholder="+242 06 …"></label></div>
          <p class="muted small">Le rôle et l’activation se changent directement dans la liste. Un changement d’e-mail prend effet à la prochaine connexion.</p>`,
        '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> Enregistrer</button>', { form: true });
      m.el.onsubmit = async e => {
        e.preventDefault(); const f = Object.fromEntries(new FormData(m.el)); const b = m.el.querySelector('[type=submit]'); b.disabled = true;
        const body = { action: 'update', user_id: r.id, full_name: f.full_name, phone: f.phone };
        if (f.email.trim().toLowerCase() !== String(r.email || '').toLowerCase()) body.email = f.email;
        try { await invokeTeam(app, body); m.close(); app.toast('Fiche enregistrée.'); load(); } catch (err) { b.disabled = false; app.toast(err.message, true); }
      };
    }
    async function del(r) {
      if (!confirm(`Supprimer définitivement le compte de ${r.full_name} ?\nCette action est irréversible.`)) return;
      try { await invokeTeam(app, { action: 'delete', user_id: r.id }); app.toast(`Compte de ${r.full_name} supprimé.`); load(); }
      catch (e) {
        if (e.info?.has_history) {
          const m = X.modal('Suppression impossible', `<p>${esc(e.message)}</p>`, `<button type="button" class="btn light" data-close>Fermer</button>${r.is_active ? '<button type="button" class="btn primary" id="tmOff"><i class="fa-solid fa-ban"></i> Désactiver le compte</button>' : ''}`);
          m.el.querySelector('#tmOff')?.addEventListener('click', async () => { m.close(); const { error } = await app.sb.rpc('set_team_member', { p_user: r.id, p_role: r.job_role || r.role, p_active: false, p_name: null }); if (error) return app.toast(X.explain(error), true); app.toast(`${r.full_name} est désactivé.`); load(); });
        } else app.toast(e.message, true);
      }
    }
    root.querySelector('#tmAdd')?.addEventListener('click', () => {
      const m = X.modal('Ajouter un membre de l’équipe', `<div class="form-grid">
          <label class="field full-span">Nom complet<input name="full_name" required maxlength="120" autocomplete="off"></label>
          <label class="field">E-mail de connexion<input name="email" type="email" required autocomplete="off"></label>
          <label class="field">Téléphone<input name="phone" type="tel" autocomplete="off" placeholder="+242 06 …"></label>
          <label class="field">Rôle<select name="role">${roleOpts('cashier').replace(/<option value="owner"[^>]*>[^<]*<\/option>/, '')}</select></label>
          <label class="field">Mot de passe provisoire<input name="password" required minlength="8" value="${tempPw()}" autocomplete="off"></label></div>
          <p class="muted small" id="tmHelp">${esc(ROLE_HELP.cashier || '')}</p>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-user-plus"></i> Créer le compte</button>', { form: true, sub: 'Le compte est actif tout de suite, sans e-mail de confirmation.' });
      m.el.querySelector('[name=role]').onchange = e => { m.el.querySelector('#tmHelp').textContent = ROLE_HELP[e.target.value] || ''; };
      m.el.onsubmit = async e => {
        e.preventDefault(); const f = Object.fromEntries(new FormData(m.el)); const b = m.el.querySelector('[type=submit]'); b.disabled = true;
        try { await invokeTeam(app, { action: 'create', ...f }); m.close(); app.toast(`Compte de ${f.full_name} créé.`); shareAccess(app, f.full_name, f.email.trim().toLowerCase(), f.password); load(); }
        catch (err) { b.disabled = false; app.toast(err.message, true); }
      };
    });
    root.querySelector('#tmSearch')?.addEventListener('input', e => { st.q = e.target.value; draw(); });
    root.querySelector('#tmStatus')?.addEventListener('change', e => { st.status = e.target.value; draw(); });
    root.querySelector('#tmRole')?.addEventListener('change', e => { st.role = e.target.value; draw(); });
    await load();
  };

  EXT.pages.users = {
    title: 'Utilisateurs',
    async render(host, app) {
      if (!isBoss()) { host.innerHTML = X.head('Utilisateurs', 'Réservé au propriétaire et aux administrateurs.'); return; }
      host.innerHTML = X.head('Utilisateurs', 'Les comptes des employés de l’entreprise : créer, modifier, activer, désactiver ou supprimer.', '<button type="button" class="btn primary" id="tmAdd"><i class="fa-solid fa-user-plus"></i> Ajouter un membre</button>')
        + '<div id="tmKpis"></div>'
        + `<section class="card"><div class="tm-tools"><label class="search-wrap"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input class="search-input" id="tmSearch" type="search" placeholder="Nom, e-mail, téléphone…" aria-label="Rechercher un membre"></label>
            <select id="tmStatus" aria-label="État"><option value="">Tous les états</option><option value="on">Actifs</option><option value="wait">En attente</option><option value="off">Désactivés</option></select>
            <select id="tmRole" aria-label="Rôle"><option value="">Tous les rôles</option>${Object.keys(ROLES).map(r => `<option value="${r}">${esc(roleLabel(r))}</option>`).join('')}</select></div>
            <div id="tmList"><div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i></div></div></section>`
        + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-circle-info"></i> Les rôles</h3><button type="button" class="btn light sm" id="tmPerm"><i class="fa-solid fa-user-lock"></i> Régler les droits</button></div><div class="tm-roles">${Object.keys(ROLES).map(r => `<div><b>${esc(roleLabel(r))}</b><small>${esc(ROLE_HELP[r])}</small></div>`).join('')}</div></section>`;
      host.querySelector('#tmPerm').onclick = () => app.navigate('permissions');
      await X.teamList(host, app);
    }
  };

  /* ---------- Droits par rôle ---------- */
  EXT.pages.permissions = {
    title: 'Droits par rôle',
    async render(host, app) {
      if (!isBoss()) { host.innerHTML = X.head('Droits par rôle', 'Réservé au propriétaire et aux administrateurs.'); return; }
      X.loading(host);
      const { data, error } = await app.sb.from('role_permissions').select('*');
      if (error) return X.errorPanel(host, error);
      const byRole = Object.fromEntries((data || []).map(r => [r.role, r]));
      const groups = app.groups.map(g => ({ label: g.label, items: g.items.filter(([id]) => !ADMIN_ONLY.includes(id) && !ALWAYS.includes(id)) })).filter(g => g.items.length);
      await window.MyraRoles.load(app.sb).catch(() => {});
      const roles = Object.keys(ROLES).filter(r => !['owner', 'admin'].includes(BASE[r]));
      host.innerHTML = X.head('Droits par rôle', 'Choisissez ce que chaque rôle voit dans le menu et ce qu’il peut faire. Le propriétaire et les administrateurs ont toujours tous les droits.')
        + `<div class="pm-tabs" role="tablist">${roles.map((r, i) => `<button type="button" role="tab" class="${i ? '' : 'on'}" data-tab="${r}" aria-selected="${!i}">${esc(roleLabel(r))}</button>`).join('')}</div>`
        + roles.map((r, i) => { const p = byRole[r] || { pages: [], can_delete: false, see_costs: false, max_discount_pct: 0 };
          return `<form class="card pm-role ${i ? 'hidden' : ''}" data-role="${r}"><div class="card-head"><h3>${esc(roleLabel(r))}</h3><span class="muted">${esc(ROLE_HELP[r])}</span></div>
            <div class="pm-opts"><label class="pm-sw"><input type="checkbox" class="switch" name="can_delete" ${p.can_delete ? 'checked' : ''}><span><b>Peut supprimer</b><small>clients, produits, commandes, dépenses…</small></span></label>
              <label class="pm-sw"><input type="checkbox" class="switch" name="see_costs" ${p.see_costs ? 'checked' : ''}><span><b>Voit les coûts et les marges</b><small>prix d’achat, rentabilité</small></span></label>
              <label class="pm-sw"><span><b>Remise maximale</b><small>sur une vente, hors code promo</small></span><span class="pm-pct"><input type="number" name="max_discount_pct" min="0" max="100" step="1" value="${Number(p.max_discount_pct || 0)}"> %</span></label></div>
            <h4 class="pm-sub">Pages visibles <button type="button" class="btn light sm" data-all>Tout cocher</button> <button type="button" class="btn light sm" data-none>Tout décocher</button></h4>
            <div class="pm-groups">${groups.map(g => `<fieldset><legend>${esc(g.label)}</legend>${g.items.map(([id, label, ico]) => `<label><input type="checkbox" name="page" value="${id}" ${(p.pages || []).includes(id) ? 'checked' : ''}><i class="fa-solid ${ico}" aria-hidden="true"></i> ${esc(label)}</label>`).join('')}</fieldset>`).join('')}</div>
            <div class="actions"><button class="btn primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> Enregistrer les droits « ${esc(roleLabel(r))} »</button></div></form>`; }).join('')
        + '<p class="muted small">Les suppressions et la remise maximale sont aussi contrôlées par le serveur : même en contournant l’écran, l’opération est refusée.</p>';
      host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
        host.querySelectorAll('[data-tab]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
        host.querySelectorAll('.pm-role').forEach(f => f.classList.toggle('hidden', f.dataset.role !== b.dataset.tab));
      });
      host.querySelectorAll('.pm-role').forEach(f => {
        f.querySelector('[data-all]').onclick = () => f.querySelectorAll('[name=page]').forEach(c => { c.checked = true; });
        f.querySelector('[data-none]').onclick = () => f.querySelectorAll('[name=page]').forEach(c => { c.checked = false; });
        f.onsubmit = async e => {
          e.preventDefault();
          const pages = [...f.querySelectorAll('[name=page]:checked')].map(c => c.value).concat(ALWAYS);
          const { error } = await app.sb.rpc('set_role_permissions', { p_role: f.dataset.role, p_pages: pages, p_can_delete: f.elements.can_delete.checked, p_see_costs: f.elements.see_costs.checked, p_max_discount: Number(f.elements.max_discount_pct.value || 0) });
          if (error) return app.toast(X.explain(error), true);
          app.toast(`Droits « ${roleLabel(f.dataset.role)} » enregistrés. Ils s’appliquent à la prochaine ouverture de l’application.`);
        };
      });
    }
  };

  /* ---------- Journal d'activité ---------- */
  /* V79 : chaque ligne s'ouvre dans une fenêtre de détails (lecture seule). */
  const TABLES = { employees: 'Fiche employé', staff_roles: 'Rôle', sales: 'Vente', payments: 'Paiement', customer_orders: 'Commande', products: 'Produit', customers: 'Client', expenses: 'Dépense', profiles: 'Utilisateur', promo_campaigns: 'Promotion', role_permissions: 'Droits', cash_accounts: 'Caisse', gift_cards: 'Bon cadeau', purchase_orders: 'Achat', suppliers: 'Fournisseur' };
  /* Article devant le type, pour des phrases correctes : « la dépense », « le produit », « l'achat ». */
  const ART = { employees: 'la fiche employé', staff_roles: 'le rôle', sales: 'la vente', payments: 'le paiement', customer_orders: 'la commande', products: 'le produit', customers: 'le client', expenses: 'la dépense', profiles: 'l’utilisateur', promo_campaigns: 'la promotion', role_permissions: 'les droits', cash_accounts: 'la caisse', gift_cards: 'le bon cadeau', purchase_orders: 'l’achat', suppliers: 'le fournisseur' };
  const ACTIONS = { insert: ['Création', 'fa-plus', 'ok'], update: ['Modification', 'fa-pen', 'info'], delete: ['Suppression', 'fa-trash', 'bad'],
    staff_account_created: ['Création du compte', 'fa-user-plus', 'ok'], staff_employee_created: ['Création de la fiche', 'fa-id-card', 'ok'], staff_password_reset: ['Réinitialisation du mot de passe', 'fa-key', 'info'],
    staff_suspended: ['Suspension', 'fa-user-lock', 'bad'], staff_reactivated: ['Réactivation', 'fa-user-check', 'ok'], staff_disabled: ['Désactivation (départ)', 'fa-user-slash', 'bad'], staff_account_deleted: ['Suppression du compte', 'fa-trash', 'bad'] };
  const FIELD = {
    status: 'Statut', total: 'Total', subtotal: 'Sous-total', amount: 'Montant', amount_paid: 'Montant encaissé', discount: 'Remise', discount_value: 'Valeur de la remise', sale_price: 'Prix de vente', cost_price: 'Prix d’achat',
    role: 'Rôle', job_role: 'Rôle métier', account_status: 'État du compte', login: 'Identifiant', matricule: 'Matricule', work_status: 'Statut de travail', contract_type: 'Contrat', site_id: 'Site', department: 'Service', is_active: 'Actif', full_name: 'Nom', phone: 'Téléphone', email: 'Adresse mail', name: 'Nom', company_name: 'Entreprise', address: 'Adresse', birth_date: 'Date de naissance',
    payment_method: 'Mode de paiement', payment_status: 'Paiement', payment_reference: 'Référence de paiement', payment_verified_at: 'Paiement vérifié le', payment_verified_by: 'Paiement vérifié par', payer_phone: 'Téléphone du payeur',
    driver_id: 'Livreur', delivery_driver: 'Livreur', delivery_fee: 'Frais de livraison', delivery_address: 'Adresse de livraison', delivery_zone: 'Zone de livraison', delivery_note: 'Note de livraison', delivery_lat: 'Latitude de livraison', delivery_lng: 'Longitude de livraison', delivery_geo_at: 'Position relevée le', delivery_proof_url: 'Preuve de livraison', delivered_at: 'Livrée le', out_for_delivery_at: 'Partie en livraison le', requested_delivery_at: 'Livraison souhaitée le', fulfillment: 'Mode de remise', shipping_fee: 'Frais d’envoi', cash_collected: 'Espèces encaissées',
    min_stock: 'Stock minimum', notes: 'Notes', description: 'Description', pages: 'Pages autorisées', can_delete: 'Peut supprimer', see_costs: 'Voit les coûts', max_discount_pct: 'Remise max.', updated_by: 'Modifié par',
    category_id: 'Catégorie', cash_account_id: 'Caisse', customer_id: 'Client', sale_id: 'Vente', converted_sale_id: 'Vente créée', order_id: 'Commande', purchase_order_id: 'Achat', location_id: 'Point de vente', created_by: 'Créé par', received_by: 'Encaissé par', referred_by: 'Parrainé par', recurring_order_id: 'Commande récurrente', preorder_batch_id: 'Fournée de précommandes',
    expense_date: 'Date de la dépense', expense_number: 'N° de dépense', sale_date: 'Date de la vente', sale_number: 'N° de vente', invoice_number: 'N° de facture', order_number: 'N° de commande', order_date: 'Date de la commande', payment_date: 'Date du paiement', reference: 'Référence', direction: 'Sens', source: 'Origine', promotion_code: 'Code promo',
    ledger_code: 'Compte comptable', provider: 'Opérateur', allergens: 'Allergènes', alt_barcodes: 'Codes barres secondaires', barcode: 'Code barre', image_url: 'Photo principale', images: 'Photos', avatar_url: 'Photo de profil', ingredients: 'Ingrédients', shelf_life_days: 'Durée de conservation (jours)', storage_instructions: 'Conservation',
    starts_at: 'Début', ends_at: 'Fin', price_tier: 'Grille de prix', credit_limit: 'Plafond de crédit', payment_terms_days: 'Délai de paiement (jours)', customer_code: 'Code client', customer_whatsapp: 'WhatsApp du client', created_at: 'Créé le', updated_at: 'Modifié le'
  };
  const MONEY = ['total', 'subtotal', 'amount', 'amount_paid', 'discount', 'sale_price', 'cost_price', 'delivery_fee', 'shipping_fee', 'cash_collected', 'credit_limit'];
  const TECH = ['id', 'idempotency_key', 'receipt_token', 'device_id', 'created_at', 'updated_at'];
  /* Identifiants traduits en nom : [table, colonne lisible] */
  const REF = { cash_account_id: ['cash_accounts', 'name'], customer_id: ['customers', 'full_name'], referred_by: ['customers', 'full_name'], sale_id: ['sales', 'sale_number'], converted_sale_id: ['sales', 'sale_number'], order_id: ['customer_orders', 'order_number'], purchase_order_id: ['purchase_orders', 'order_number'], location_id: ['stock_locations', 'name'], driver_id: ['profiles', 'full_name'], created_by: ['profiles', 'full_name'], received_by: ['profiles', 'full_name'], payment_verified_by: ['profiles', 'full_name'], updated_by: ['profiles', 'full_name'], recurring_order_id: ['recurring_orders', 'label'], preorder_batch_id: ['preorder_batches', 'title'] };
  const refOf = (table, k) => k === 'category_id' ? (table === 'products' ? ['product_categories', 'name'] : ['expense_categories', 'name']) : REF[k];
  const ENUM = {
    payment_method: { cash: 'Espèces', mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', bank_transfer: 'Virement', card: 'Carte', other: 'Autre' },
    payment_status: { unpaid: 'Non payée', to_verify: 'À vérifier', paid: 'Payée', partial: 'Partielle', refunded: 'Remboursée' },
    direction: { incoming: 'Encaissement', outgoing: 'Décaissement' },
    fulfillment: { delivery: 'Livraison', pickup: 'Retrait sur place' },
    source: { web: 'Boutique en ligne', pos: 'Caisse', app: 'Application', whatsapp: 'WhatsApp', phone: 'Téléphone' },
    price_tier: { retail: 'Détail', wholesale: 'Gros', vip: 'VIP' },
    status: { converted: 'Transformée en vente', new: 'Nouvelle', pending: 'En attente', preparing: 'En préparation', ready: 'Prête', out_for_delivery: 'En livraison', delivered: 'Livrée', failed: 'Échec de livraison' }
  };
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const LONGD = d => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const HM = d => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const fieldIco = k => MONEY.includes(k) || k === 'discount_value' ? 'fa-coins' : /_date$|_at$|^birth_date$/.test(k) ? 'fa-calendar-day' : k === 'status' || k === 'payment_status' ? 'fa-flag' : refOf('', k) && ['profiles'].includes(refOf('', k)[0]) ? 'fa-user' : k === 'category_id' ? 'fa-tag' : /image|avatar|images|proof/.test(k) ? 'fa-image' : /^is_|^can_|see_costs/.test(k) ? 'fa-toggle-on' : k === 'pages' ? 'fa-user-lock' : /phone|whatsapp/.test(k) ? 'fa-phone' : /address|zone|lat|lng|geo/.test(k) ? 'fa-location-dot' : /notes|description|ingredients|storage/.test(k) ? 'fa-align-left' : /_id$/.test(k) ? 'fa-link' : 'fa-pen';
  const statusText = v => { if (ENUM.status[v]) return ENUM.status[v]; const h = A()?.status?.(v); return h ? h.replace(/<[^>]+>/g, '') : String(v); };
  /* Valeur courte pour la liste du journal */
  const val = (v, k, names) => {
    if (v === null || v === undefined || v === '') return 'Non renseigné';
    if (typeof v === 'boolean') return v ? 'oui' : 'non';
    if (Array.isArray(v)) return v.length + ' élément(s)';
    if (typeof v === 'object') return '…';
    if (k && names && UUID.test(String(v)) && names[v]) return names[v];
    if (k && ENUM[k]?.[v]) return ENUM[k][v];
    if (k === 'status') return statusText(v);
    if (k === 'role') return roleLabel(v);
    if (k && MONEY.includes(k)) return money(v);
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) { const dt = new Date(s.length === 10 ? s + 'T12:00:00' : s); if (!isNaN(dt)) return dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) + (s.length > 10 ? ' à ' + HM(dt) : ''); } return s.length > 60 ? s.slice(0, 60) + '…' : s;
  };

  /* Charge les noms des éléments liés (catégorie, caisse, client…) pour les lignes affichées */
  async function loadNames(app, rows, names) {
    const want = {};
    rows.forEach(r => {
      if (!r.details || typeof r.details !== 'object') return;
      Object.entries(r.details).forEach(([k, v]) => {
        const ref = refOf(r.table_name, k); if (!ref) return;
        const vals = r.action === 'update' ? [v?.avant, v?.['après']] : [v];
        vals.forEach(x => { if (typeof x === 'string' && UUID.test(x) && !(x in names)) { const key = ref.join('|'); (want[key] = want[key] || new Set()).add(x); } });
      });
    });
    await Promise.all(Object.entries(want).map(async ([key, set]) => {
      const [table, col] = key.split('|'); const ids = [...set].slice(0, 300);
      try {
        const { data } = await app.sb.from(table).select('id,' + col).in('id', ids);
        (data || []).forEach(x => { names[x.id] = String(x[col] ?? '').trim() || 'Sans nom'; });
      } catch (_) { }
    }));
  }

  /* Valeur complète, lisible, pour la fenêtre de détails */
  function fullVal(k, v, names, extra = {}) {
    const none = '<span class="acd-none">Non renseigné</span>';
    if (v === null || v === undefined || v === '') return none;
    if (typeof v === 'boolean') return v ? 'Oui' : 'Non';
    if (Array.isArray(v)) {
      if (!v.length) return '<span class="acd-none">Aucun</span>';
      if (k === 'images') return `<span class="acd-thumbs">${v.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Photo du produit" loading="lazy"></a>`).join('')}</span>`;
      if (k === 'pages') return `<span class="acd-chips">${v.map(p => `<span>${esc(A()?.pageTitle?.(p) || p)}</span>`).join('')}</span>`;
      return `<span class="acd-chips">${v.map(x => `<span>${esc(typeof x === 'object' ? JSON.stringify(x) : x)}</span>`).join('')}</span>`;
    }
    if (typeof v === 'object') return `<code class="acd-code">${esc(JSON.stringify(v, null, 1))}</code>`;
    const s = String(v);
    if (/image_url|avatar_url|proof_url/.test(k) && /^https?:\/\//.test(s)) return `<a class="acd-thumbs" href="${esc(s)}" target="_blank" rel="noopener"><img src="${esc(s)}" alt="${esc(FIELD[k] || 'Image')}" loading="lazy"></a>`;
    if (refOf(extra.table, k) || UUID.test(s)) {
      if (names[s]) return esc(names[s]);
      return '<span class="acd-none">Élément introuvable (supprimé depuis)</span>';
    }
    if (MONEY.includes(k)) return esc(money(v));
    if (ENUM[k]?.[s]) return esc(ENUM[k][s]);
    if (k === 'status') return esc(statusText(s));
    if (k === 'role') return esc(roleLabel(s));
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const d = new Date(s + 'T12:00:00'); return esc(d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })); }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) { const d = new Date(s); if (!isNaN(d)) return esc(d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + ' à ' + HM(d)); }
    return `<span class="acd-text">${esc(s)}</span>`;
  }
  const diffNote = (k, a, b) => {
    if (MONEY.includes(k) && a !== null && b !== null && !isNaN(a) && !isNaN(b)) { const d = Number(b) - Number(a); if (d) return `${d > 0 ? 'Hausse' : 'Baisse'} de ${money(Math.abs(d))}`; }
    if (/date$/.test(k) && /^\d{4}-\d{2}-\d{2}/.test(a || '') && /^\d{4}-\d{2}-\d{2}/.test(b || '')) { const d = Math.round((new Date(String(b).slice(0, 10)) - new Date(String(a).slice(0, 10))) / 864e5); if (d) return `Date déplacée de ${Math.abs(d)} jour${Math.abs(d) > 1 ? 's' : ''} ${d > 0 ? 'plus tard' : 'plus tôt'}`; }
    if (k === 'pages' && Array.isArray(a) && Array.isArray(b)) {
      const t = p => A()?.pageTitle?.(p) || p; const add = b.filter(x => !a.includes(x)).map(t), rem = a.filter(x => !b.includes(x)).map(t);
      return [add.length ? 'Ajoutées : ' + add.join(', ') : '', rem.length ? 'Retirées : ' + rem.join(', ') : ''].filter(Boolean).join(' ; ');
    }
    return '';
  };
  /* Fiche liée : page de l'application à ouvrir */
  const FICHE = { employees: 'staff', staff_roles: 'staff', sales: 'sales', customers: 'customers', expenses: 'expenses', payments: 'payments', products: 'products', cash_accounts: 'cash_accounts', purchase_orders: 'purchase_orders', suppliers: 'suppliers', customer_orders: 'commandes', profiles: 'users', role_permissions: 'permissions', promo_campaigns: 'marketing', gift_cards: 'gift_cards' };
  async function openFiche(app, r) {
    const page = FICHE[r.table_name]; if (!page) return;
    const root = document.getElementById('modalRoot');
    if (r.table_name === 'sales' && r.record_id) { root.innerHTML = ''; return app.openSaleDetail(r.record_id); }
    if (r.table_name === 'customers' && r.record_id) { root.innerHTML = ''; return app.openCustomerDetail(r.record_id); }
    if (app.config?.[page] && r.record_id) {
      const { data } = await app.sb.from(r.table_name).select('*').eq('id', r.record_id).maybeSingle();
      if (!data) return app.toast('Cette fiche n’existe plus : elle a été supprimée depuis.', true);
      root.innerHTML = ''; await app.navigate(page); return app.openRecordDetail(page, r.record_id, [data]);
    }
    root.innerHTML = ''; app.navigate(page);
  }

  function openActivity(app, items, index, names) {
    const root = document.getElementById('modalRoot'); const r = items[index]; if (!r) return;
    const a = ACTIONS[r.action] || [r.action, 'fa-circle', 'info'];
    const d = new Date(r.created_at); const who = r.user_name || 'Système';
    const type = TABLES[r.table_name] || r.table_name; const art = ART[r.table_name] || type.toLowerCase();
    const sys = !r.user_id;
    const det = r.details && typeof r.details === 'object' ? r.details : {};
    let body = `<div class="acd-card acd-sum">
        <dl class="acd-dl">
          <div><dt>Action</dt><dd><span class="acd-tag ${a[2]}"><i class="fa-solid ${a[1]}" aria-hidden="true"></i> ${esc(a[0])}</span></dd></div>
          <div><dt>Élément</dt><dd>${esc(type)}${r.summary ? ` <b>${esc(r.summary)}</b>` : ''}</dd></div>
          <div><dt>Fait par</dt><dd>${esc(who)}</dd></div>
          <div><dt>Date et heure</dt><dd>${esc(LONGD(d))} à ${esc(d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))}</dd></div>
        </dl>
        ${sys ? '<p class="acd-hint"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Aucune personne n’était connectée à la gestion : ce changement vient de la boutique en ligne, d’une opération automatique ou d’une correction faite directement dans la base.</p>' : ''}
      </div>`;
    let tech = [];
    if (r.action === 'update') {
      const ch = Object.entries(det);
      body += `<h4 class="acd-sec">${ch.length} champ${ch.length > 1 ? 's' : ''} modifié${ch.length > 1 ? 's' : ''}</h4>` + ch.map(([k, v]) => {
        const before = v?.avant, after = v?.['après']; const note = diffNote(k, before, after);
        return `<article class="acd-card acd-field"><span class="acd-ico"><i class="fa-solid ${fieldIco(k)}" aria-hidden="true"></i></span><div class="acd-fbody"><h5>${esc(FIELD[k] || k)}</h5>
          <div class="acd-ba"><div class="acd-was"><small>Avant</small><div>${fullVal(k, before, names, r)}</div></div><i class="fa-solid fa-arrow-right acd-arrow" aria-hidden="true"></i><div class="acd-now"><small>Après</small><div>${fullVal(k, after, names, r)}</div></div></div>
          ${note ? `<p class="acd-note">${esc(note)}</p>` : ''}</div></article>`;
      }).join('');
    } else {
      const ent = Object.entries(det).filter(([k]) => { if (TECH.includes(k)) { tech.push(k); return false; } return true; });
      const shown = r.action === 'delete' ? ent.filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)) : ent;
      body += `<h4 class="acd-sec">${r.action === 'delete' ? 'Contenu au moment de la suppression' : 'Informations enregistrées'}</h4>`;
      body += shown.length ? `<div class="acd-card"><dl class="acd-dl acd-list">${shown.map(([k, v]) => `<div><dt><i class="fa-solid ${fieldIco(k)}" aria-hidden="true"></i> ${esc(FIELD[k] || k)}</dt><dd>${fullVal(k, v, names, r)}</dd></div>`).join('')}</dl></div>`
        : '<div class="acd-card"><p class="acd-none">Aucun détail enregistré pour cette action.</p></div>';
      if (r.action === 'delete') { const empty = ent.length - shown.length; if (empty > 0) body += `<p class="acd-foot-note">${empty} champ${empty > 1 ? 's' : ''} vide${empty > 1 ? 's' : ''} non affiché${empty > 1 ? 's' : ''}.</p>`; }
    }
    const techRows = [['Référence de l’élément', r.record_id], ['Référence de l’activité', r.id], ...tech.filter(k => k !== 'id').map(k => [FIELD[k] || k, det[k]])].filter(x => x[1]);
    if (techRows.length) body += `<details class="acd-tech"><summary>Références techniques</summary><dl class="acd-dl acd-list">${techRows.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd><code>${esc(/_at$/.test(l) ? v : v)}</code></dd></div>`).join('')}</dl></details>`;
    const canOpen = r.action !== 'delete' && FICHE[r.table_name] && (r.record_id || ['role_permissions', 'promo_campaigns'].includes(r.table_name));
    const nav = items.length > 1 ? `<div class="acd-nav"><button type="button" class="icon-action" data-acd="prev" ${index === 0 ? 'disabled' : ''} aria-label="Activité plus récente" title="Activité plus récente"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><span>${index + 1} sur ${items.length}</span><button type="button" class="icon-action" data-acd="next" ${index >= items.length - 1 ? 'disabled' : ''} aria-label="Activité plus ancienne" title="Activité plus ancienne"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button></div>` : '';
    root.innerHTML = `<div class="modal-backdrop acd-backdrop"><section class="modal acd-modal" role="dialog" aria-modal="true" aria-labelledby="acdTitle">
      <div class="acd-grab" aria-hidden="true"></div>
      <div class="modal-head acd-head"><span class="acd-hico ${a[2]}"><i class="fa-solid ${a[1]}" aria-hidden="true"></i></span><div class="acd-htxt"><small>${esc(a[0])} ${esc(/^les /.test(art) ? art.replace(/^les /, 'des ') : /^le /.test(art) ? art.replace(/^le /, 'du ') : 'de ' + art)}</small><h3 id="acdTitle">${esc(r.summary || (r.table_name === 'role_permissions' ? 'Droits par rôle' : type))}</h3><p>Par ${esc(who)}, le ${esc(LONGD(d))} à ${esc(HM(d))}</p></div><button type="button" class="icon-action" data-acd="close" aria-label="Fermer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <div class="modal-body acd-body">${body}</div>
      <div class="modal-foot acd-foot">${nav}<div class="acd-actions"><button type="button" class="btn light" data-acd="close">Fermer</button>${canOpen ? `<button type="button" class="btn primary" data-acd="open"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i> Ouvrir la fiche</button>` : ''}</div></div>
    </section></div>`;
    const m = root.querySelector('.acd-modal'); const close = () => { root.innerHTML = ''; };
    root.querySelectorAll('[data-acd=close]').forEach(b => b.onclick = close);
    root.querySelector('[data-acd=prev]')?.addEventListener('click', () => openActivity(app, items, index - 1, names));
    root.querySelector('[data-acd=next]')?.addEventListener('click', () => openActivity(app, items, index + 1, names));
    root.querySelector('[data-acd=open]')?.addEventListener('click', () => openFiche(app, r));
    m.addEventListener('keydown', e => {
      if (e.target.closest('input,textarea,select')) return;
      if (e.key === 'ArrowLeft' && index > 0) { e.preventDefault(); openActivity(app, items, index - 1, names); }
      if (e.key === 'ArrowRight' && index < items.length - 1) { e.preventDefault(); openActivity(app, items, index + 1, names); }
    });
    /* Glisser vers le bas pour fermer (téléphone) */
    let y0 = null, dy = 0; const bodyEl = m.querySelector('.acd-body');
    m.addEventListener('touchstart', e => { if (!matchMedia('(max-width: 760px)').matches) return; const inBody = e.target.closest('.acd-body'); if (inBody && bodyEl.scrollTop > 0) return; y0 = e.touches[0].clientY; dy = 0; m.style.transition = 'none'; }, { passive: true });
    m.addEventListener('touchmove', e => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) m.style.transform = `translateY(${dy}px)`; }, { passive: true });
    m.addEventListener('touchend', () => { if (y0 === null) return; y0 = null; m.style.transition = ''; if (dy > 110) { m.style.transform = 'translateY(100%)'; setTimeout(close, 180); } else m.style.transform = ''; });
    setTimeout(() => (root.querySelector('[data-acd=open]') || root.querySelector('.acd-head [data-acd=close]'))?.focus?.(), 50);
  }

  EXT.pages.activity = {
    title: 'Journal d’activité',
    async render(host, app) {
      if (!isBoss()) { host.innerHTML = X.head('Journal d’activité', 'Réservé au propriétaire et aux administrateurs.'); return; }
      const st = { days: 7, user: '', table: '', action: '', q: '' }; let rows = [], shown = []; const names = {};
      host.innerHTML = X.head('Journal d’activité', 'Qui a fait quoi et quand : ventes, paiements, commandes, prix, stock, utilisateurs… Touchez une ligne pour voir tout le détail. Conservé 400 jours, impossible à modifier.', '<button type="button" class="btn light" id="acCsv"><i class="fa-solid fa-file-csv"></i> CSV</button>')
        + `<section class="card"><div class="tm-tools">
            <select id="acDays" aria-label="Période"><option value="1">Aujourd’hui</option><option value="7" selected>7 derniers jours</option><option value="30">30 derniers jours</option><option value="90">90 derniers jours</option></select>
            <select id="acUser" aria-label="Personne"><option value="">Toute l’équipe</option></select>
            <select id="acTable" aria-label="Type"><option value="">Tous les types</option>${Object.entries(TABLES).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
            <select id="acAction" aria-label="Action"><option value="">Toutes les actions</option>${Object.entries(ACTIONS).map(([k, l]) => `<option value="${k}">${l[0]}</option>`).join('')}</select>
            <label class="search-wrap"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input class="search-input" id="acSearch" type="search" placeholder="N° de vente, client, produit…" aria-label="Rechercher"></label></div>
            <div id="acList"><div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i></div></div></section>`;
      const list = host.querySelector('#acList');
      async function load() {
        list.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i></div>';
        let q = app.sb.from('audit_logs').select('id,created_at,user_id,user_name,action,table_name,record_id,summary,details').gte('created_at', new Date(Date.now() - st.days * 864e5).toISOString()).order('created_at', { ascending: false }).limit(1000);
        if (st.table) q = q.eq('table_name', st.table); if (st.action) q = q.eq('action', st.action); if (st.user) q = q.eq('user_name', st.user);
        const { data, error } = await q; if (error) { list.innerHTML = `<p class="muted">${esc(X.explain(error))}</p>`; return; }
        rows = data || [];
        const users = [...new Set(rows.map(r => r.user_name).filter(Boolean))].sort();
        const us = host.querySelector('#acUser'); const cur = us.value; us.innerHTML = '<option value="">Toute l’équipe</option>' + users.map(u => `<option ${u === cur ? 'selected' : ''}>${esc(u)}</option>`).join('');
        await loadNames(app, rows.slice(0, 500), names);
        draw();
      }
      function draw() {
        const q = st.q.toLowerCase(); const items = rows.filter(r => !q || `${r.summary} ${r.user_name} ${JSON.stringify(r.details || {})}`.toLowerCase().includes(q));
        shown = items.slice(0, 500);
        if (!items.length) { list.innerHTML = '<div class="empty"><span class="empty-ico"><i class="fa-solid fa-clock-rotate-left"></i></span><b>Aucune activité sur cette période</b></div>'; return; }
        let day = '';
        list.innerHTML = shown.map((r, i) => {
          const a = ACTIONS[r.action] || [r.action, 'fa-circle', 'info']; const d = new Date(r.created_at); const dl = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
          const head = dl !== day ? `<h4 class="ac-day">${esc(dl)}</h4>` : ''; day = dl;
          const all = r.action === 'update' && r.details ? Object.entries(r.details) : [];
          const ch = all.slice(0, 4).map(([k, v]) => `<li><b>${esc(FIELD[k] || k)}</b> : ${esc(val(v?.avant, k, names))} → ${esc(val(v?.['après'], k, names))}</li>`).join('') + (all.length > 4 ? `<li class="ac-more">et ${all.length - 4} autre${all.length - 4 > 1 ? 's' : ''} changement${all.length - 4 > 1 ? 's' : ''}</li>` : '');
          const info = r.action === 'insert' && r.details ? Object.entries(r.details).map(([k, v]) => `${esc(FIELD[k] || k)} : ${esc(val(v, k, names))}`).join(', ') : '';
          const del = r.action === 'delete' ? '<small class="muted">Contenu conservé : touchez pour le revoir.</small>' : '';
          return `${head}<div class="ac-row ac-open" role="button" tabindex="0" data-ac="${i}" aria-label="Voir le détail : ${esc(a[0])} ${esc((TABLES[r.table_name] || r.table_name).toLowerCase())} ${esc(r.summary || '')}"><span class="ac-ico ${a[2]}"><i class="fa-solid ${a[1]}" aria-hidden="true"></i></span><div class="ac-body"><div><b>${esc(r.user_name || 'Système')}</b>, ${esc(a[0].toLowerCase())} ${esc((TABLES[r.table_name] || r.table_name).toLowerCase())} <b>${esc(r.summary || '')}</b></div>${ch ? `<ul class="ac-ch">${ch}</ul>` : ''}${info ? `<small class="muted">${info}</small>` : ''}${del}</div><time datetime="${esc(r.created_at)}">${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</time><i class="fa-solid fa-chevron-right ac-go" aria-hidden="true"></i></div>`;
        }).join('') + (items.length > 500 ? '<p class="muted small">Affichage limité aux 500 plus récentes : affinez avec les filtres.</p>' : '');
      }
      const openAt = el => { const i = +el.dataset.ac; if (!isNaN(i)) openActivity(app, shown, i, names); };
      list.addEventListener('click', e => { const el = e.target.closest('.ac-open'); if (el && !e.target.closest('a')) openAt(el); });
      list.addEventListener('keydown', e => { const el = e.target.closest('.ac-open'); if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openAt(el); } });
      host.querySelector('#acDays').onchange = e => { st.days = +e.target.value; load(); };
      host.querySelector('#acUser').onchange = e => { st.user = e.target.value; load(); };
      host.querySelector('#acTable').onchange = e => { st.table = e.target.value; load(); };
      host.querySelector('#acAction').onchange = e => { st.action = e.target.value; load(); };
      host.querySelector('#acSearch').oninput = e => { st.q = e.target.value; draw(); };
      host.querySelector('#acCsv').onclick = () => app.exportCsv('journal-activite', rows.map(r => ({ date: r.created_at, personne: r.user_name, action: (ACTIONS[r.action] || [r.action])[0], type: TABLES[r.table_name] || r.table_name, element: r.summary, details: JSON.stringify(r.details || {}) })));
      load();
    }
  };
})();
