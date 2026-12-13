/* LSM Business Manager V66 : GESTION DU PERSONNEL.
   Collaborateurs (fiche employé + compte d'accès), import CSV / Excel, création des comptes en masse par lots,
   suspension, réactivation, départ, réinitialisation des mots de passe, rôles métiers, export.
   Les comptes sont créés par la fonction serveur « myra-team » (API Admin de Supabase Auth) : aucune clé secrète
   dans le navigateur. Réservé au super administrateur et aux administrateurs (contrôlé aussi par la base). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, fdate } = X;
  const IMP = window.MyraStaffImport;
  const R = () => window.MyraRoles;
  const CHUNK = 20; // lignes par envoi au serveur (évite les délais dépassés)
  const PAGE = 50;
  const CONTRACTS = { cdi: 'CDI', cdd: 'CDD', stage: 'Stage', interim: 'Intérim', journalier: 'Journalier', prestataire: 'Prestataire', autre: 'Autre' };
  const WORK = { active: 'En poste', trial: 'Période d’essai', leave: 'En congé', suspended: 'Suspendu', left: 'Parti' };
  const ACC = { active: ['Actif', 'ok'], pending: ['En attente', 'warn'], suspended: ['Suspendu', 'warn'], disabled: ['Désactivé', 'off'], none: ['Sans accès', 'info'] };
  const BASE_LABEL = { manager: 'Gérance (ventes, stock, équipe)', sales: 'Vente (caisse, clients, commandes)', stock_manager: 'Stock (produits, achats)', accountant: 'Comptabilité (paiements, rapports)', employee: 'Accès de base', driver: 'Livraison' };
  const isBoss = () => ['owner', 'admin'].includes(A()?.state?.profile?.role);
  const isOwner = () => A()?.state?.profile?.role === 'owner';
  const fdt = d => d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'jamais';
  const accState = r => r.user_id ? (r.account_status || 'active') : 'none';
  const download = (name, text, type = 'text/csv;charset=utf-8') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

  X.menu('GESTION DU PERSONNEL', [['staff', 'Gestion du personnel', 'fa-id-badge']]);

  async function invoke(app, body) {
    const { data, error } = await app.sb.functions.invoke('myra-team', { body });
    if (error) { let m = error.message, extra = {}; try { extra = await error.context.json(); m = extra.error || m; } catch (_) {} const e = new Error(m); e.info = extra; throw e; }
    if (data?.error) { const e = new Error(data.error); e.info = data; throw e; }
    return data;
  }

  /* ---------- Identifiants à transmettre (affichés une seule fois) ---------- */
  function credentials(app, list, title = 'Identifiants à transmettre') {
    const url = location.origin + location.pathname;
    const msg = c => `Bonjour ${String(c.full_name || '').split(' ')[0]}, votre accès à LSM Business Manager est prêt.\nAdresse : ${url}\nIdentifiant : ${c.login || c.login_email}\nMot de passe provisoire : ${c.password}\nVous choisirez votre propre mot de passe à la première connexion.`;
    const one = list.length === 1;
    const m = X.modal(title, `<p class="ps-warn"><i class="fa-solid fa-triangle-exclamation"></i> Les mots de passe provisoires ne seront <b>plus jamais affichés</b>. Transmettez-les en main propre ou par WhatsApp${one ? '' : ', ou téléchargez la liste'}. Chaque personne choisira son propre mot de passe à la première connexion.</p>
      ${one ? `<pre class="tm-cred">${esc(msg(list[0]))}</pre>` : `<div class="ps-cred-list">${list.map(c => `<div><b>${esc(c.full_name)}</b><code>${esc(c.login || c.login_email)}</code><code>${esc(c.password)}</code></div>`).join('')}</div>`}`,
      `${one ? '<button type="button" class="btn light" id="psCopy"><i class="fa-solid fa-copy"></i> Copier</button><button type="button" class="btn primary" id="psWa"><i class="fa-brands fa-whatsapp"></i> WhatsApp</button>' : `<button type="button" class="btn primary" id="psDl"><i class="fa-solid fa-file-arrow-down"></i> Télécharger les ${list.length} identifiants</button>`}<button type="button" class="btn light" data-close>Fermer</button>`, { wide: !one });
    m.el.querySelector('#psCopy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(msg(list[0])); app.toast('Copié.'); } catch (_) { app.toast('Copie impossible : sélectionnez le texte.', true); } });
    m.el.querySelector('#psWa')?.addEventListener('click', () => { const tel = String(list[0].phone || '').replace(/\D/g, ''); window.open(`https://wa.me/${tel.length >= 9 ? (tel.length === 9 ? '242' + tel : tel) : ''}?text=` + encodeURIComponent(msg(list[0])), '_blank', 'noopener'); });
    m.el.querySelector('#psDl')?.addEventListener('click', () => download(`identifiants-personnel-${stamp()}.csv`, IMP.toCsv([['Nom', 'Identifiant', 'Adresse de connexion', 'Mot de passe provisoire'], ...list.map(c => [c.full_name, c.login || '', c.login_email || '', c.password])])));
  }

  /* ---------- Envoi par lots, avec progression et reprise des échecs ---------- */
  async function runBatches(app, rows, { source, file_name, onProgress }) {
    let batch = null; const out = [];
    for (let i = 0; i < rows.length; i += CHUNK) {
      const part = rows.slice(i, i + CHUNK);
      let res;
      try { res = await invoke(app, { action: 'bulk_create', batch_id: batch, source, file_name, total: rows.length, rows: part }); }
      catch (e) { part.forEach(r => out.push({ row_no: r.row_no, status: 'error', error: 'Envoi interrompu : ' + e.message, full_name: r._name || r.full_name, _unsent: true, _row: r })); onProgress?.(out); continue; }
      batch = res.batch_id; out.push(...res.results); onProgress?.(out);
    }
    return { batch, results: out };
  }
  async function retryBatch(app, batch, results, onProgress) {
    // lignes jamais arrivées au serveur (coupure) : renvoyées ; lignes en échec côté serveur : reprises depuis le lot
    const unsent = results.filter(r => r._unsent).map(r => r._row);
    const keep = results.filter(r => !r._unsent && r.status !== 'error');
    let out = [...keep, ...results.filter(r => !r._unsent && r.status === 'error')];
    if (unsent.length) { const again = await runBatches(app, unsent, { source: 'retry', onProgress: () => {} }); if (!batch) batch = again.batch; out = [...out, ...again.results]; }
    if (batch) {
      for (let guard = 0; guard < 400; guard++) {
        const res = await invoke(app, { action: 'retry_batch', batch_id: batch });
        if (!res.results.length) break;
        const byRow = new Map(res.results.map(r => [r.row_no, r]));
        out = out.map(r => byRow.get(r.row_no) || r); onProgress?.(out);
        if (res.results.every(r => r.status === 'error')) break; // plus aucun progrès : on s'arrête
      }
    }
    return { batch, results: out };
  }
  function resultView(app, host, state, { onDone }) {
    const draw = () => {
      const r = state.results; const n = k => r.filter(x => x.status === k).length;
      const pct = Math.round(100 * r.length / Math.max(1, state.total));
      const creds = r.filter(x => x.status === 'ok' && x.password);
      host.innerHTML = `<div class="ps-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
        <p class="ps-count"><b>${r.length}</b> / ${state.total} traités ${state.running ? '<i class="fa-solid fa-circle-notch fa-spin"></i>' : ''}</p>
        <div class="ps-res-kpis"><span class="pill" data-s="active">${n('ok')} créé${n('ok') > 1 ? 's' : ''}</span><span class="pill warn">${n('skipped')} doublon${n('skipped') > 1 ? 's' : ''} écarté${n('skipped') > 1 ? 's' : ''}</span><span class="pill off">${n('error')} échec${n('error') > 1 ? 's' : ''}</span></div>
        ${r.some(x => x.status !== 'ok') ? `<div class="ps-res-list">${r.filter(x => x.status !== 'ok').sort((a, b) => a.row_no - b.row_no).map(x => `<div class="${x.status}"><span>Ligne ${x.row_no}</span><b>${esc(x.full_name || '')}</b><small>${esc(x.error || '')}</small></div>`).join('')}</div>` : ''}
        ${state.running ? '' : `<div class="actions">${n('error') ? '<button type="button" class="btn primary" data-retry><i class="fa-solid fa-rotate-right"></i> Reprendre uniquement les échecs</button>' : ''}
          ${creds.length ? `<button type="button" class="btn ${n('error') ? 'light' : 'primary'}" data-creds><i class="fa-solid fa-key"></i> Identifiants (${creds.length})</button>` : ''}
          ${r.some(x => x.status !== 'ok') ? '<button type="button" class="btn light" data-report><i class="fa-solid fa-file-csv"></i> Rapport des lignes écartées</button>' : ''}</div>`}`;
      host.querySelector('[data-retry]')?.addEventListener('click', async () => { state.running = true; draw(); try { const res = await retryBatch(app, state.batch, state.results, x => { state.results = x; draw(); }); state.results = res.results; state.batch = res.batch; } catch (e) { app.toast(e.message, true); } state.running = false; draw(); onDone?.(); });
      host.querySelector('[data-creds]')?.addEventListener('click', () => credentials(app, creds));
      host.querySelector('[data-report]')?.addEventListener('click', () => download(`rapport-import-${stamp()}.csv`, IMP.toCsv([['Ligne', 'Nom', 'Résultat', 'Motif'], ...r.filter(x => x.status !== 'ok').map(x => [x.row_no, x.full_name || '', x.status === 'skipped' ? 'Écartée (doublon)' : 'Échec', x.error || ''])])));
    };
    return draw;
  }

  /* ---------- Page ---------- */
  EXT.pages.staff = {
    title: 'Gestion du personnel',
    async render(host, app) {
      if (!isBoss()) { host.innerHTML = X.head('Gestion du personnel', 'Réservé au super administrateur et aux administrateurs.'); return; }
      const st = { tab: 'list', q: '', role: '', dept: '', site: '', status: '', page: 0 };
      let rows = [], sites = [], roles = [];
      host.innerHTML = X.head('Gestion du personnel', 'Les collaborateurs, leurs comptes d’accès, leurs rôles et leurs sites. Les comptes sont créés ici, sans passer par Supabase.',
        `<button type="button" class="btn primary" id="psAdd"><i class="fa-solid fa-user-plus"></i> Ajouter un employé</button>
         <button type="button" class="btn light" id="psImport"><i class="fa-solid fa-file-import"></i> Importer des employés</button>
         <button type="button" class="btn light" id="psBulk"><i class="fa-solid fa-users-gear"></i> Créer les comptes en masse</button>
         <button type="button" class="btn light" id="psExport"><i class="fa-solid fa-file-export"></i> Exporter la liste</button>`)
        + '<div id="psKpis"></div>'
        + `<div class="pm-tabs" role="tablist"><button type="button" role="tab" class="on" aria-selected="true" data-tab="list">Collaborateurs</button><button type="button" role="tab" aria-selected="false" data-tab="roles">Rôles</button><button type="button" role="tab" aria-selected="false" data-tab="imports">Historique des imports</button></div>
        <section class="card" id="psList"><div class="tm-tools ps-tools">
            <label class="search-wrap"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input class="search-input" id="psSearch" type="search" placeholder="Nom, matricule, téléphone, poste…" aria-label="Rechercher un collaborateur"></label>
            <select id="psRole" aria-label="Rôle"></select><select id="psDept" aria-label="Département"></select><select id="psSite" aria-label="Site"></select>
            <select id="psStatus" aria-label="Statut"><option value="">Tous les statuts</option><option value="active">Compte actif</option><option value="suspended">Suspendu</option><option value="disabled">Désactivé</option><option value="pending">En attente</option><option value="none">Sans accès</option><option value="left">Parti</option></select></div>
          <div id="psRows"><div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i></div></div></section>
        <section class="card hidden" id="psRoles"></section><section class="card hidden" id="psImports"></section>`;
      const $ = s => host.querySelector(s);

      async function load() {
        const [dir, si, ro] = await Promise.all([app.sb.rpc('get_staff_directory'), app.sb.from('stock_locations').select('id,name,is_active').order('name'), app.sb.from('staff_roles').select('code,label,description,base_role,is_system,sort_order').order('sort_order').order('label')]);
        if (dir.error) { $('#psRows').innerHTML = `<p class="muted">${esc(X.explain(dir.error))}</p>`; return; }
        rows = dir.data || []; sites = si.data || []; roles = ro.data || [];
        if (roles.length) await R().load(app.sb).catch(() => {});
        fillFilters(); draw(); drawRoles();
      }
      function fillFilters() {
        const keep = (id, html) => { const el = $(id); const v = el.value; el.innerHTML = html; el.value = v; };
        keep('#psRole', '<option value="">Tous les rôles</option>' + roles.map(r => `<option value="${esc(r.code)}">${esc(r.label)}</option>`).join(''));
        const depts = [...new Set(rows.map(r => r.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
        keep('#psDept', '<option value="">Tous les départements</option>' + depts.map(d => `<option>${esc(d)}</option>`).join(''));
        keep('#psSite', '<option value="">Tous les sites</option>' + sites.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join(''));
      }
      const filtered = () => {
        const q = IMP.strip(st.q); const qd = st.q.replace(/\D/g, '');
        return rows.filter(r => (!q || IMP.strip(`${r.full_name} ${r.matricule || ''} ${r.job_title || ''} ${r.login || ''} ${r.email || ''}`).includes(q) || (qd.length >= 3 && String(r.phone || '').replace(/\D/g, '').includes(qd)))
          && (!st.role || r.job_role === st.role) && (!st.dept || r.department === st.dept) && (!st.site || r.site_id === st.site)
          && (!st.status || (st.status === 'left' ? r.work_status === 'left' : accState(r) === st.status)));
      };
      function draw() {
        const emp = rows.filter(r => r.employee_id && r.work_status !== 'left'); const acc = rows.filter(r => r.user_id);
        $('#psKpis').innerHTML = X.kpis([['fa-users', 'Employés', emp.length, 'en poste', 'k-green'], ['fa-circle-check', 'Comptes actifs', acc.filter(r => r.account_status === 'active').length, 'peuvent se connecter', 'k-blue'],
          ['fa-user-lock', 'Suspendus', acc.filter(r => r.account_status === 'suspended').length, 'connexion bloquée', 'k-amber'], ['fa-user-slash', 'Sans accès', emp.filter(r => !r.user_id || r.account_status === 'disabled').length, 'pas de compte actif', 'k-pink'],
          ['fa-id-card', 'Comptes créés', acc.length, 'au total', 'k-green']]);
        const list = filtered(); const pages = Math.max(1, Math.ceil(list.length / PAGE)); st.page = Math.min(st.page, pages - 1);
        const view = list.slice(st.page * PAGE, st.page * PAGE + PAGE); const me = app.state.user?.id;
        $('#psRows').innerHTML = !list.length ? '<div class="empty"><span class="empty-ico"><i class="fa-solid fa-id-badge"></i></span><b>Aucun collaborateur ne correspond</b><small>Ajoutez un employé ou importez une liste (CSV ou Excel).</small></div>'
          : `<div class="table-card"><div class="table-wrap"><table class="cards-m ps-table"><thead><tr><th scope="col">Collaborateur</th><th scope="col">Poste</th><th scope="col">Site</th><th scope="col">Rôle</th><th scope="col">Téléphone</th><th scope="col">Accès</th><th scope="col">Dernière connexion</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
            ${view.map(r => { const s = accState(r); const [lab, cls] = ACC[s];
              const av = r.photo_url ? `<img src="${esc(r.photo_url)}" alt="" loading="lazy">` : esc(app.initials(r.full_name || '?'));
              return `<tr data-k="${esc(r.employee_id || r.user_id)}"><td data-label="Collaborateur"><span class="ps-who"><span class="tm-av">${av}</span><span><b>${esc(r.full_name || 'Non renseigné')}${r.user_id === me ? ' <em>(vous)</em>' : ''}</b><small>${esc(r.matricule || 'Compte sans fiche employé')}${r.login ? ' · ' + esc(r.login) : ''}</small></span></span></td>
                <td data-label="Poste">${esc(r.job_title || '')}${r.department ? `<small class="ps-sub">${esc(r.department)}</small>` : ''}${r.work_status && r.work_status !== 'active' ? `<small class="ps-sub">${esc(WORK[r.work_status])}</small>` : ''}</td>
                <td data-label="Site">${esc(r.site_name || '')}</td><td data-label="Rôle">${r.user_id ? esc(R().label(r.job_role || r.role)) : '<span class="muted">Aucun</span>'}</td>
                <td data-label="Téléphone">${esc(r.phone || '')}</td><td data-label="Accès"><span class="pill ${cls}" ${s === 'active' ? 'data-s="active"' : ''}>${lab}</span>${r.must_change_password && s === 'active' ? '<small class="ps-sub">mot de passe provisoire</small>' : ''}</td>
                <td data-label="Dernière connexion">${r.user_id ? esc(fdt(r.last_sign_in_at)) : ''}</td>
                <td class="ps-act"><button type="button" class="icon-action" data-menu aria-label="Actions pour ${esc(r.full_name || '')}"><i class="fa-solid fa-ellipsis"></i></button></td></tr>`; }).join('')}
            </tbody></table></div>${pages > 1 ? `<div class="ps-pager"><button type="button" class="btn light sm" data-pg="-1" ${st.page ? '' : 'disabled'}>Précédent</button><span>Page ${st.page + 1} / ${pages} · ${list.length} collaborateurs</span><button type="button" class="btn light sm" data-pg="1" ${st.page < pages - 1 ? '' : 'disabled'}>Suivant</button></div>` : ''}</div>`;
        $('#psRows').querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { st.page += +b.dataset.pg; draw(); });
        $('#psRows').querySelectorAll('[data-menu]').forEach(b => b.onclick = () => { const k = b.closest('tr').dataset.k; rowMenu(rows.find(r => (r.employee_id || r.user_id) === k), b); });
      }

      /* ----- Menu d'actions d'une ligne ----- */
      function rowMenu(r, btn) {
        document.querySelector('.ps-menu')?.remove();
        const me = r.user_id && r.user_id === app.state.user?.id;
        const locked = me || (!isOwner() && ['owner', 'admin'].includes(r.role));
        const s = accState(r);
        const items = [['edit', 'fa-pen', 'Modifier la fiche', !!r.employee_id || !locked]];
        if (!r.user_id && r.employee_id && r.work_status !== 'left') items.push(['account', 'fa-user-plus', 'Créer son compte d’accès', true]);
        if (r.user_id && !locked) {
          items.push(['pw', 'fa-key', 'Réinitialiser le mot de passe', s !== 'disabled']);
          if (s === 'active') items.push(['suspend', 'fa-user-lock', 'Suspendre le compte', true]);
          if (s !== 'active') items.push(['activate', 'fa-user-check', s === 'disabled' ? 'Réactiver l’accès' : 'Réactiver le compte', true]);
          if (s !== 'disabled') items.push(['disable', 'fa-user-slash', 'Désactiver (départ de l’entreprise)', true, 'bad']);
        }
        if (!r.employee_id && r.user_id) items.push(['newfile', 'fa-id-card', 'Créer sa fiche employé', true]);
        const m = document.createElement('div'); m.className = 'ps-menu'; m.setAttribute('role', 'menu');
        m.innerHTML = items.filter(i => i[3]).map(([k, ico, l, , c]) => `<button type="button" role="menuitem" data-a="${k}" class="${c || ''}"><i class="fa-solid ${ico}"></i> ${esc(l)}</button>`).join('') || '<p class="muted small">Aucune action : utilisez « Mon profil » pour votre compte.</p>';
        document.body.append(m); const b = btn.getBoundingClientRect();
        m.style.top = Math.min(innerHeight - m.offsetHeight - 8, b.bottom + 4) + 'px'; m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, b.right - m.offsetWidth)) + 'px';
        m.querySelector('button')?.focus();
        const close = () => { m.remove(); document.removeEventListener('mousedown', out, true); };
        const out = e => { if (!m.contains(e.target)) close(); }; setTimeout(() => document.addEventListener('mousedown', out, true));
        m.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); btn.focus(); } });
        m.querySelectorAll('[data-a]').forEach(x => x.onclick = () => { close(); act(x.dataset.a, r); });
      }
      async function act(a, r) {
        try {
          if (a === 'edit') return form(r);
          if (a === 'newfile') return form({ ...r, employee_id: null, _fromAccount: true });
          if (a === 'account') return bulkAccounts([r]);
          if (a === 'pw') { if (!confirm(`Créer un nouveau mot de passe provisoire pour ${r.full_name} ?\nL’ancien ne fonctionnera plus.`)) return; const res = await invoke(app, { action: 'reset_password', user_id: r.user_id }); credentials(app, [{ ...r, password: res.password }], 'Nouveau mot de passe provisoire'); load(); return; }
          if (a === 'activate') { await invoke(app, { action: 'set_status', user_id: r.user_id, status: 'active' }); app.toast(`${r.full_name} peut de nouveau se connecter.`); return load(); }
          if (a === 'suspend' || a === 'disable') return statusForm(r, a === 'suspend' ? 'suspended' : 'disabled');
        } catch (e) { app.toast(e.message, true); }
      }
      function statusForm(r, status) {
        const dis = status === 'disabled';
        const m = X.modal(dis ? `Désactiver l’accès de ${r.full_name}` : `Suspendre ${r.full_name}`, `<p>${dis ? 'Pour un départ de l’entreprise : la connexion est bloquée, la fiche passe en « Parti ». Tout l’historique (ventes, caisse…) est conservé.' : 'La connexion est bloquée immédiatement, même sur un appareil déjà connecté. Vous pourrez réactiver le compte à tout moment.'}</p>
          <label class="field">Motif (facultatif, gardé dans le journal)<textarea name="reason" maxlength="300" rows="2"></textarea></label>`,
          `<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid ${dis ? 'fa-user-slash' : 'fa-user-lock'}"></i> ${dis ? 'Désactiver' : 'Suspendre'}</button>`, { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const b = m.el.querySelector('[type=submit]'); b.disabled = true;
          try { await invoke(app, { action: 'set_status', user_id: r.user_id, status, reason: m.el.elements.reason.value }); m.close(); app.toast(dis ? `Accès de ${r.full_name} désactivé.` : `${r.full_name} est suspendu.`); load(); } catch (err) { b.disabled = false; app.toast(err.message, true); } };
      }

      /* ----- Fiche (ajout / modification) ----- */
      const roleOptions = cur => roles.filter(r => r.base_role !== 'owner' && (isOwner() || r.base_role !== 'admin' || r.code === cur)).map(r => `<option value="${esc(r.code)}" ${r.code === cur ? 'selected' : ''}>${esc(r.label)}</option>`).join('');
      function form(r = null) {
        const add = !r || !r.employee_id; const hasAcc = !!r?.user_id;
        const v = k => esc(r?.[k] ?? '');
        const depts = [...new Set(rows.map(x => x.department).filter(Boolean))];
        const roleLocked = hasAcc && (r.user_id === app.state.user?.id || (!isOwner() && ['owner', 'admin'].includes(r.role)));
        const m = X.modal(add ? (r?._fromAccount ? `Fiche employé de ${r.full_name}` : 'Ajouter un employé') : `Modifier ${r.full_name}`, `<div class="form-grid">
            <div class="field full-span ps-photo"><span class="tm-av" id="psAv">${r?.employee_photo || r?.photo_url ? `<img src="${esc(r.employee_photo || r.photo_url)}" alt="">` : '<i class="fa-solid fa-user"></i>'}</span>
              <label class="btn light sm"><i class="fa-solid fa-camera"></i> Photo<input type="file" accept="image/png,image/jpeg,image/webp" id="psPhoto" hidden></label><input type="hidden" name="photo_url" value="${esc(r?.employee_photo || '')}"><small class="muted">JPG, PNG ou WEBP, recadrée automatiquement.</small></div>
            <label class="field">Nom<input name="last_name" required maxlength="60" value="${v('last_name') || (add && r?._fromAccount ? esc(String(r.full_name).split(' ').slice(1).join(' ')) : '')}" autocomplete="off"></label>
            <label class="field">Prénom<input name="first_name" required maxlength="60" value="${v('first_name') || (add && r?._fromAccount ? esc(String(r.full_name).split(' ')[0]) : '')}" autocomplete="off"></label>
            <label class="field">Téléphone<input name="phone" type="tel" value="${v('phone')}" placeholder="+242 06 …" autocomplete="off"></label>
            <label class="field">E-mail <small class="muted">(facultatif)</small><input name="email" type="email" value="${esc(r?.employee_id ? r?.email || '' : '')}" autocomplete="off"></label>
            <label class="field">Poste<input name="job_title" maxlength="80" value="${v('job_title')}" placeholder="Caissière, cuisinier…"></label>
            <label class="field">Département<input name="department" maxlength="80" list="psDepts" value="${v('department')}"><datalist id="psDepts">${depts.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>
            <label class="field">Site<select name="site_id"><option value="">Non affecté</option>${sites.map(s => `<option value="${s.id}" ${s.id === r?.site_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
            <label class="field">Type de contrat<select name="contract_type"><option value="">Non renseigné</option>${Object.entries(CONTRACTS).map(([k, l]) => `<option value="${k}" ${k === r?.contract_type ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field">Date d’embauche<input name="hired_at" type="date" value="${v('hired_at')}"></label>
            <label class="field">Statut professionnel<select name="work_status">${Object.entries(WORK).map(([k, l]) => `<option value="${k}" ${k === (r?.work_status || 'active') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field">Matricule<input name="matricule" maxlength="30" value="${v('matricule')}" placeholder="Automatique (LSM-0001…)" ${add ? '' : 'readonly'}></label>
            <label class="field">Salaire mensuel (FCFA)<input name="monthly_salary" type="number" min="0" step="1" value="${r?.monthly_salary ?? ''}"></label>
            <label class="field full-span">Observations<textarea name="notes" rows="2" maxlength="1000">${v('notes')}</textarea></label>
            ${hasAcc ? `<label class="field">Rôle dans l’application${roleLocked ? `<input value="${esc(R().label(r.job_role))}" readonly>` : `<select name="role">${roleOptions(r.job_role)}</select>`}</label>`
              : add && !r?._fromAccount ? `<label class="field full-span ps-check"><input type="checkbox" name="with_account" checked> <span><b>Créer son accès à l’application</b><small>Identifiant et mot de passe provisoire générés automatiquement.</small></span></label>
                <label class="field" id="psRoleF">Rôle dans l’application<select name="role">${roleOptions('agent')}</select></label>` : ''}
          </div><p class="muted small" id="psRoleHelp"></p>`,
          `<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> ${add ? 'Enregistrer' : 'Enregistrer les modifications'}</button>`, { form: true, wide: true });
        const f = m.el; const help = () => { const c = f.elements.role?.value; const ro = roles.find(x => x.code === c); f.querySelector('#psRoleHelp').textContent = ro ? `${ro.label} : ${ro.description || ''}` : ''; };
        f.elements.role?.addEventListener('change', help); help();
        f.elements.with_account?.addEventListener('change', e => { f.querySelector('#psRoleF').classList.toggle('hidden', !e.target.checked); });
        f.querySelector('#psPhoto').onchange = async e => {
          const file = e.target.files?.[0]; if (!file) return;
          try { const url = await uploadPhoto(app, file); f.elements.photo_url.value = url; f.querySelector('#psAv').innerHTML = `<img src="${esc(url)}" alt="">`; } catch (err) { app.toast(err.message, true); }
        };
        f.onsubmit = async e => {
          e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const b = f.querySelector('[type=submit]'); b.disabled = true;
          const full_name = `${d.first_name.trim()} ${d.last_name.trim()}`.trim();
          const emp = { first_name: d.first_name.trim(), last_name: d.last_name.trim(), full_name, phone: d.phone.trim() || null, email: d.email.trim() || null, job_title: d.job_title.trim() || null, department: d.department.trim() || null,
            site_id: d.site_id || null, contract_type: d.contract_type || null, hired_at: d.hired_at || null, work_status: d.work_status, notes: d.notes.trim() || null, photo_url: d.photo_url || null };
          if (d.monthly_salary !== '') emp.monthly_salary = Number(d.monthly_salary);
          try {
            if (add) {
              const withAcc = !!d.with_account;
              const payload = { ...emp, site: emp.site_id, role: d.role || 'agent', matricule: d.matricule.trim() || null };
              if (withAcc) {
                const res = await invoke(app, { action: 'create', ...payload });
                if (emp.photo_url) await app.sb.from('employees').update({ photo_url: emp.photo_url }).eq('id', res.employee_id);
                m.close(); app.toast(`${full_name} ajouté avec son accès.`); credentials(app, [{ ...res, phone: emp.phone }]);
              } else {
                const res = await invoke(app, { action: 'bulk_create', source: 'form', rows: [{ row_no: 1, ...payload, create_account: false }] });
                const x = res.results[0]; if (x.status !== 'ok') throw new Error(x.error);
                if (emp.photo_url || r?._fromAccount) await app.sb.from('employees').update({ photo_url: emp.photo_url, ...(r?._fromAccount ? { profile_id: r.user_id } : {}) }).eq('id', x.employee_id);
                m.close(); app.toast(`Fiche de ${full_name} enregistrée.`);
              }
            } else {
              const { error } = await app.sb.from('employees').update(emp).eq('id', r.employee_id); if (error) throw new Error(X.explain(error));
              if (hasAcc && !roleLocked) {
                if (d.role && d.role !== r.job_role) { const { error: re } = await app.sb.rpc('set_team_member', { p_user: r.user_id, p_role: d.role, p_active: null, p_name: full_name }); if (re) throw new Error(X.explain(re)); }
                if (full_name !== r.full_name || (emp.phone || '') !== (r.phone || '')) await invoke(app, { action: 'update', user_id: r.user_id, full_name, phone: emp.phone || '' });
              }
              m.close(); app.toast('Fiche enregistrée.');
            }
            load();
          } catch (err) { b.disabled = false; app.toast(err.message, true); }
        };
      }

      /* ----- Import CSV / Excel ----- */
      function importDialog() {
        const m = X.modal('Importer des employés', `<div class="ps-drop" id="psDrop"><i class="fa-solid fa-file-excel"></i><p><b>Choisissez un fichier Excel (.xlsx) ou CSV</b><br><span class="muted">Une ligne par collaborateur. Colonnes reconnues : Nom, Prénom, Téléphone, E-mail, Poste, Département, Site, Rôle, Type de contrat, Date d’embauche, Matricule, Observations.</span></p>
            <label class="btn primary"><i class="fa-solid fa-folder-open"></i> Choisir le fichier<input type="file" id="psFile" accept=".csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
            <button type="button" class="btn light sm" id="psTpl"><i class="fa-solid fa-download"></i> Télécharger le modèle</button></div><div id="psPrev"></div>`, '<button type="button" class="btn light" data-close>Fermer</button>', { wide: true, sub: 'Rien n’est créé avant votre confirmation. Les doublons sont écartés automatiquement.' });
        m.el.querySelector('#psTpl').onclick = () => download('modele-import-personnel.csv', IMP.template());
        const drop = m.el.querySelector('#psDrop');
        drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('over'));
        drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files?.[0]; if (f) read(f); });
        m.el.querySelector('#psFile').onchange = e => { const f = e.target.files?.[0]; if (f) read(f); };
        async function read(file) {
          const prev = m.el.querySelector('#psPrev'); prev.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Lecture du fichier…</div>';
          let parsed; try { parsed = await IMP.readFile(file); } catch (e) { prev.innerHTML = `<p class="ps-warn">${esc(e.message)}</p>`; return; }
          if (!parsed.records.length) { prev.innerHTML = '<p class="ps-warn">Aucune ligne reconnue : vérifiez que la première ligne contient les titres des colonnes (Nom, Prénom…).</p>'; return; }
          const list = IMP.validate(parsed.records, { existing: rows.map(r => ({ matricule: r.matricule, email: r.email, login_email: r.login_email, phone: r.phone })), roles, sites });
          const ok = list.filter(x => x._ok), bad = list.filter(x => x._errors.length), dup = list.filter(x => !x._errors.length && x._dups.length);
          prev.innerHTML = `<div class="ps-res-kpis"><span class="pill" data-s="active">${ok.length} prête${ok.length > 1 ? 's' : ''}</span><span class="pill warn">${dup.length} doublon${dup.length > 1 ? 's' : ''}</span><span class="pill off">${bad.length} à corriger</span>${parsed.unknown.length ? `<span class="muted small">Colonnes ignorées : ${esc(parsed.unknown.join(', '))}</span>` : ''}</div>
            <div class="table-card"><div class="table-wrap ps-prev"><table class="cards-m"><thead><tr><th>Ligne</th><th>Nom</th><th>Téléphone</th><th>Poste</th><th>Rôle</th><th>Contrôle</th></tr></thead><tbody>
            ${list.slice(0, 300).map(x => `<tr class="${x._ok ? '' : x._errors.length ? 'ps-bad' : 'ps-dup'}"><td data-label="Ligne">${x.row_no}</td><td data-label="Nom"><b>${esc(x._name)}</b></td><td data-label="Téléphone">${esc(x.phone || '')}</td><td data-label="Poste">${esc(x.job_title || '')}</td><td data-label="Rôle">${esc(R().label(x.role || 'agent'))}</td><td data-label="Contrôle">${x._ok ? '<span class="pill" data-s="active">OK</span>' : esc([...x._errors, ...x._dups].join(' ; '))}</td></tr>`).join('')}</tbody></table></div></div>
            ${list.length > 300 ? `<p class="muted small">Aperçu des 300 premières lignes sur ${list.length}.</p>` : ''}
            <label class="ps-check"><input type="checkbox" id="psWithAcc" checked> <span><b>Créer aussi les comptes d’accès</b><small>Identifiants et mots de passe provisoires générés ; rôle « Agent » si la colonne Rôle est vide.</small></span></label>
            <div class="actions"><button type="button" class="btn primary" id="psGo" ${ok.length ? '' : 'disabled'}><i class="fa-solid fa-file-import"></i> Importer ${ok.length} collaborateur${ok.length > 1 ? 's' : ''}</button>${bad.length || dup.length ? '<button type="button" class="btn light" id="psBadCsv"><i class="fa-solid fa-file-csv"></i> Lignes écartées (CSV)</button>' : ''}</div><div id="psRun"></div>`;
          prev.querySelector('#psBadCsv')?.addEventListener('click', () => download(`lignes-a-corriger-${stamp()}.csv`, IMP.toCsv([['Ligne', 'Nom', 'Motif'], ...list.filter(x => !x._ok).map(x => [x.row_no, x._name, [...x._errors, ...x._dups].join(' ; ')])])));
          prev.querySelector('#psGo').onclick = async () => {
            const withAcc = prev.querySelector('#psWithAcc').checked; prev.querySelector('#psGo').disabled = true;
            const send = ok.map(({ _name, _errors, _dups, _ok, ...rest }) => ({ ...rest, create_account: withAcc }));
            const state = { total: send.length, results: [], running: true, batch: null };
            const draw = resultView(app, prev.querySelector('#psRun'), state, { onDone: load }); draw();
            const res = await runBatches(app, send, { source: 'import', file_name: file.name, onProgress: x => { state.results = [...x]; draw(); } });
            state.batch = res.batch; state.results = res.results; state.running = false; draw(); load();
            const n = res.results.filter(x => x.status === 'ok').length, e = res.results.filter(x => x.status === 'error').length;
            app.toast(e ? `${n} importé${n > 1 ? 's' : ''}, ${e} en échec : utilisez « Reprendre uniquement les échecs ».` : `${n} collaborateur${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}.`, !!e && !n);
          };
        }
      }

      /* ----- Création des comptes en masse (fiches sans accès) ----- */
      function bulkAccounts(preset) {
        const cands = (preset || rows.filter(r => r.employee_id && !r.user_id && r.work_status !== 'left'));
        if (!cands.length) { app.toast('Tous les employés en poste ont déjà un compte. Importez une liste ou ajoutez un employé.'); return; }
        const m = X.modal(preset ? `Créer le compte de ${preset[0].full_name}` : 'Créer les comptes en masse', `<p class="muted">${cands.length} employé${cands.length > 1 ? 's' : ''} sans accès. Cochez ceux qui doivent se connecter et choisissez leur rôle. Envoi par lots de ${CHUNK}, sans limite de nombre.</p>
          <div class="tm-tools"><label class="ps-check"><input type="checkbox" id="psAll" checked> <span><b>Tout cocher</b></span></label><label class="field">Rôle pour toute la sélection<select id="psRoleAll"><option value="">Garder le choix de chaque ligne</option>${roleOptions('')}</select></label></div>
          <div class="ps-bulk">${cands.map(r => `<div data-id="${r.employee_id}"><label><input type="checkbox" checked> <b>${esc(r.full_name)}</b><small>${esc([r.matricule, r.job_title, r.site_name].filter(Boolean).join(' · '))}</small></label><select aria-label="Rôle de ${esc(r.full_name)}">${roleOptions(guessRole(r))}</select></div>`).join('')}</div><div id="psRun"></div>`,
          `<button type="button" class="btn light" data-close>Fermer</button><button type="button" class="btn primary" id="psGo"><i class="fa-solid fa-users-gear"></i> Créer les comptes</button>`, { wide: true });
        const el = m.el; const boxes = () => [...el.querySelectorAll('.ps-bulk [data-id]')];
        const count = () => { const n = boxes().filter(b => b.querySelector('input').checked).length; el.querySelector('#psGo').innerHTML = `<i class="fa-solid fa-users-gear"></i> Créer ${n} compte${n > 1 ? 's' : ''}`; el.querySelector('#psGo').disabled = !n; };
        el.querySelector('#psAll').onchange = e => { boxes().forEach(b => { b.querySelector('input').checked = e.target.checked; }); count(); };
        el.querySelector('#psRoleAll').onchange = e => { if (e.target.value) boxes().forEach(b => { b.querySelector('select').value = e.target.value; }); };
        boxes().forEach(b => b.querySelector('input').onchange = count); count();
        el.querySelector('#psGo').onclick = async () => {
          const sel = boxes().filter(b => b.querySelector('input').checked); el.querySelector('#psGo').disabled = true;
          const send = sel.map((b, i) => { const r = cands.find(x => x.employee_id === b.dataset.id); return { row_no: i + 1, employee_id: r.employee_id, full_name: r.full_name, first_name: r.first_name, last_name: r.last_name, email: r.email, phone: r.phone, role: b.querySelector('select').value, create_account: true }; });
          el.querySelector('.ps-bulk').classList.add('hidden');
          const state = { total: send.length, results: [], running: true, batch: null };
          const draw = resultView(app, el.querySelector('#psRun'), state, { onDone: load }); draw();
          const res = await runBatches(app, send, { source: 'bulk', onProgress: x => { state.results = [...x]; draw(); } });
          state.batch = res.batch; state.results = res.results; state.running = false; draw(); load();
          const ok = res.results.filter(x => x.status === 'ok' && x.password);
          if (ok.length) credentials(app, ok.map(x => ({ ...x, phone: cands.find(c => c.employee_id === x.employee_id)?.phone })));
        };
      }
      function guessRole(r) { const t = IMP.strip(r.job_title || ''); const by = [['cuisin', 'cook'], ['caiss', 'cashier'], ['vend', 'cashier'], ['livr', 'driver'], ['gerant', 'manager'], ['responsable', 'site_manager'], ['compta', 'accountant'], ['stock', 'stock_manager'], ['magasin', 'stock_manager']].find(([k]) => t.includes(k)); return by ? by[1] : 'agent'; }

      /* ----- Rôles ----- */
      function drawRoles() {
        const box = $('#psRoles'); const used = c => rows.filter(r => r.job_role === c && r.user_id).length;
        box.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-user-shield"></i> Rôles et niveaux d’accès</h3><span class="actions">${isOwner() ? '<button type="button" class="btn primary sm" id="psRoleAdd"><i class="fa-solid fa-plus"></i> Nouveau rôle</button>' : ''}<button type="button" class="btn light sm" id="psPerm"><i class="fa-solid fa-user-lock"></i> Écrans visibles par rôle</button></span></div>
          <p class="muted small">Chaque rôle repose sur un niveau d’accès de la base (ce qu’il peut lire et modifier). Les écrans visibles se règlent dans « Droits par rôle ». ${isOwner() ? '' : 'Seul le super administrateur peut créer ou modifier un rôle.'}</p>
          <div class="ps-roles">${roles.map(r => `<div><span><b>${esc(r.label)}</b>${r.is_system ? '' : ' <span class="pill info">personnalisé</span>'}<small>${esc(r.description || '')}</small><small class="ps-sub">Niveau : ${esc(r.base_role === 'owner' ? 'Tous les droits' : r.base_role === 'admin' ? 'Administration' : BASE_LABEL[r.base_role])} · ${used(r.code)} compte${used(r.code) > 1 ? 's' : ''}</small></span>
            ${isOwner() && r.code !== 'owner' ? `<span class="ps-role-act"><button type="button" class="icon-action" data-redit="${esc(r.code)}" aria-label="Modifier le rôle ${esc(r.label)}"><i class="fa-solid fa-pen"></i></button>${r.is_system ? '' : `<button type="button" class="icon-action" data-rdel="${esc(r.code)}" aria-label="Supprimer le rôle ${esc(r.label)}"><i class="fa-solid fa-trash"></i></button>`}</span>` : ''}</div>`).join('')}</div>`;
        box.querySelector('#psPerm').onclick = () => app.navigate('permissions');
        box.querySelector('#psRoleAdd')?.addEventListener('click', () => roleForm());
        box.querySelectorAll('[data-redit]').forEach(b => b.onclick = () => roleForm(roles.find(r => r.code === b.dataset.redit)));
        box.querySelectorAll('[data-rdel]').forEach(b => b.onclick = async () => { const r = roles.find(x => x.code === b.dataset.rdel); if (!confirm(`Supprimer le rôle « ${r.label} » ?`)) return; const { error } = await app.sb.rpc('delete_staff_role', { p_code: r.code }); if (error) return app.toast(X.explain(error), true); app.toast('Rôle supprimé.'); load(); });
      }
      function roleForm(r = null) {
        const sysAdmin = r && ['owner', 'admin'].includes(r.base_role);
        const m = X.modal(r ? `Modifier le rôle « ${r.label} »` : 'Nouveau rôle', `<div class="form-grid"><label class="field">Nom du rôle<input name="label" required minlength="2" maxlength="60" value="${esc(r?.label || '')}" placeholder="Pâtissier, Serveur…"></label>
            <label class="field">Niveau d’accès<select name="base_role" ${sysAdmin ? 'disabled' : ''}>${sysAdmin ? `<option>${r.base_role === 'owner' ? 'Tous les droits' : 'Administration'}</option>` : Object.entries(BASE_LABEL).map(([k, l]) => `<option value="${k}" ${k === (r?.base_role || 'employee') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
            <label class="field full-span">Description<input name="description" maxlength="300" value="${esc(r?.description || '')}"></label></div>
            <p class="muted small">${r ? 'Changer le niveau d’accès s’applique tout de suite à tous les comptes de ce rôle.' : 'Le nouveau rôle reprend les écrans visibles de son niveau d’accès ; ajustez-les ensuite dans « Droits par rôle ».'}</p>`,
          '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> Enregistrer</button>', { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(m.el));
          const { error } = await app.sb.rpc('save_staff_role', { p_code: r?.code || '', p_label: d.label, p_description: d.description, p_base_role: sysAdmin ? r.base_role : d.base_role });
          if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Rôle enregistré.'); load(); };
      }

      /* ----- Historique des imports ----- */
      async function drawImports() {
        const box = $('#psImports'); box.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i></div>';
        const { data: b, error } = await app.sb.from('staff_import_batches').select('id,created_at,source,file_name,total,created_by').order('created_at', { ascending: false }).limit(30);
        if (error) { box.innerHTML = `<p class="muted">${esc(X.explain(error))}</p>`; return; }
        const ids = (b || []).map(x => x.id); const { data: rws } = ids.length ? await app.sb.from('staff_import_rows').select('batch_id,status').in('batch_id', ids) : { data: [] };
        const cnt = (id, s) => (rws || []).filter(x => x.batch_id === id && x.status === s).length;
        const SRC = { import: 'Import de fichier', bulk: 'Création en masse', form: 'Fiche ajoutée', retry: 'Reprise' };
        box.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-clock-rotate-left"></i> Imports et créations en masse</h3></div>` + (!b?.length ? '<p class="muted">Aucun import pour le moment.</p>'
          : `<div class="ps-imports">${b.map(x => `<div><span><b>${esc(SRC[x.source] || x.source)}${x.file_name ? ' · ' + esc(x.file_name) : ''}</b><small>${esc(fdt(x.created_at))}</small></span><span class="ps-res-kpis"><span class="pill" data-s="active">${cnt(x.id, 'ok')} créés</span><span class="pill warn">${cnt(x.id, 'skipped')} doublons</span><span class="pill off">${cnt(x.id, 'error') + cnt(x.id, 'pending')} échecs</span></span>${cnt(x.id, 'error') + cnt(x.id, 'pending') ? `<button type="button" class="btn light sm" data-retry="${x.id}"><i class="fa-solid fa-rotate-right"></i> Reprendre les échecs</button>` : ''}</div>`).join('')}</div>`);
        box.querySelectorAll('[data-retry]').forEach(btn => btn.onclick = async () => {
          btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Reprise…';
          try { const res = await retryBatch(app, btn.dataset.retry, [], () => {}); const ok = res.results.filter(x => x.status === 'ok' && x.password); app.toast(`${ok.length} compte${ok.length > 1 ? 's' : ''} créé${ok.length > 1 ? 's' : ''} lors de la reprise.`); if (ok.length) credentials(app, ok); }
          catch (e) { app.toast(e.message, true); }
          drawImports(); load();
        });
      }

      /* ----- Export ----- */
      function exportList() {
        const list = filtered();
        download(`personnel-${stamp()}.csv`, IMP.toCsv([['Matricule', 'Nom', 'Prénom', 'Nom complet', 'Téléphone', 'E-mail', 'Identifiant', 'Poste', 'Département', 'Site', 'Rôle', 'Type de contrat', 'Date d’embauche', 'Statut professionnel', 'Accès', 'Dernière connexion'],
          ...list.map(r => [r.matricule || '', r.last_name || '', r.first_name || '', r.full_name || '', r.phone || '', r.email || '', r.login || '', r.job_title || '', r.department || '', r.site_name || '', r.user_id ? R().label(r.job_role) : '', CONTRACTS[r.contract_type] || '', r.hired_at ? fdate(r.hired_at) : '', WORK[r.work_status] || '', ACC[accState(r)][0], r.last_sign_in_at ? fdt(r.last_sign_in_at) : ''])]));
        app.toast(`${list.length} collaborateur${list.length > 1 ? 's' : ''} exporté${list.length > 1 ? 's' : ''}.`);
      }

      host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
        host.querySelectorAll('[data-tab]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
        st.tab = b.dataset.tab; $('#psList').classList.toggle('hidden', st.tab !== 'list'); $('#psRoles').classList.toggle('hidden', st.tab !== 'roles'); $('#psImports').classList.toggle('hidden', st.tab !== 'imports');
        if (st.tab === 'imports') drawImports();
      });
      $('#psSearch').oninput = e => { st.q = e.target.value; st.page = 0; draw(); };
      [['#psRole', 'role'], ['#psDept', 'dept'], ['#psSite', 'site'], ['#psStatus', 'status']].forEach(([id, k]) => { $(id).onchange = e => { st[k] = e.target.value; st.page = 0; draw(); }; });
      $('#psAdd').onclick = () => form();
      $('#psImport').onclick = importDialog;
      $('#psBulk').onclick = () => bulkAccounts();
      $('#psExport').onclick = exportList;
      await load();
    }
  };

  /* ---------- Photo d'un collaborateur : recadrée en JPEG 600 px, bucket public existant ---------- */
  async function uploadPhoto(app, file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('Choisissez une image PNG, JPG ou WEBP de 8 Mo maximum.');
    const img = await createImageBitmap(file); const side = Math.min(img.width, img.height); const size = Math.min(600, side);
    const c = document.createElement('canvas'); c.width = c.height = size;
    c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    const path = `${app.state.user.id}/personnel-${crypto.randomUUID()}.jpg`;
    const { error } = await app.sb.storage.from('myra-products').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw new Error('Envoi de la photo impossible : ' + error.message);
    return app.sb.storage.from('myra-products').getPublicUrl(path).data.publicUrl;
  }

  /* ---------- Première connexion avec un mot de passe provisoire : choisir le sien ---------- */
  let asked = false;
  document.addEventListener('myra:perm', () => {
    const app = A(); const p = app?.state?.profile;
    if (asked || !p?.must_change_password || !navigator.onLine) return; asked = true;
    setTimeout(() => {
      const m = X.modal('Choisissez votre mot de passe', `<p>Vous vous connectez avec un mot de passe provisoire. Pour la sécurité de l’entreprise, choisissez maintenant votre propre mot de passe.</p>
        <div class="form-grid"><label class="field">Nouveau mot de passe<input name="pw" type="password" required minlength="8" autocomplete="new-password"></label>
        <label class="field">Confirmer<input name="pw2" type="password" required minlength="8" autocomplete="new-password"></label></div>
        <p class="muted small">8 caractères minimum, avec au moins une lettre et un chiffre. Ne le communiquez à personne.</p>`,
        '<button type="button" class="btn light" id="psLater">Plus tard</button><button class="btn primary" type="submit"><i class="fa-solid fa-lock"></i> Enregistrer</button>', { form: true });
      m.el.querySelector('#psLater').onclick = () => { m.close(); app.toast('Pensez à changer votre mot de passe provisoire (Mon profil › Sécurité).'); };
      m.el.onsubmit = async e => {
        e.preventDefault(); const { pw, pw2 } = Object.fromEntries(new FormData(m.el));
        if (pw !== pw2) return app.toast('Les deux mots de passe ne sont pas identiques.', true);
        if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return app.toast('8 caractères minimum, avec au moins une lettre et un chiffre.', true);
        const b = m.el.querySelector('[type=submit]'); b.disabled = true;
        const { error } = await app.sb.auth.updateUser({ password: pw });
        if (error) { b.disabled = false; return app.toast(/different|same/i.test(error.message) ? 'Choisissez un mot de passe différent du mot de passe provisoire.' : error.message, true); }
        await app.sb.rpc('clear_must_change_password'); p.must_change_password = false; m.close(); app.toast('Mot de passe enregistré.');
      };
    }, 600);
  });
})();
