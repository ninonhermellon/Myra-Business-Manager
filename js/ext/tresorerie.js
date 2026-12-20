/* LSM Business Manager V41, Trésorerie complète, bénéfice réel du mois, sauvegardes automatiques */
(() => {
  const X = window.MyraX, { EXT, A, esc, money } = X;
  const TYPE = { cash: ['Espèces', 'fa-money-bill-wave', 'i-green'], mobile_money: ['Mobile Money', 'fa-mobile-screen', 'i-amber'], bank: ['Banque', 'fa-building-columns', 'i-blue'], prepaid_card: ['Carte prépayée', 'fa-credit-card', 'i-blue'] };
  const SRC = { payment: 'Encaissement de vente', expense: 'Dépense', payment_out: 'Paiement fournisseur', refund: 'Remboursement client', contribution: 'Apport', withdrawal: 'Retrait', transfer: 'Transfert', adjustment: 'Rapprochement', sale: 'Vente' };
  const role = () => A()?.state?.profile?.role;
  const canMove = () => ['owner', 'admin', 'accountant'].includes(role());
  const isBoss = () => ['owner', 'admin'].includes(role());
  const sign = n => (n < 0 ? '− ' : '') + money(Math.abs(n));
  const monthName = m => new Date(m + '-15').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  Object.assign(EXT.labels, { mobile_money: 'Mobile Money', bank: 'Banque', prepaid_card: 'Carte prépayée' });
  X.menu('SUIVI FINANCIER', [['treasury', 'Trésorerie', 'fa-vault'], ['profit', 'Bénéfice réel', 'fa-chart-pie']]);
  X.menu('ADMINISTRATION', [['backups', 'Sauvegardes', 'fa-cloud-arrow-up']]);

  /* ---------- Trésorerie (V82 : une carte par compte) ----------
     Chaque compte a sa carte avec son solde. La Caisse principale est affichée par défaut,
     aux couleurs des Saveurs de Myra ; MTN MoMo en noir, jaune et bleu ; Airtel Money en rouge et blanc.
     Toucher une carte affiche son détail (chiffres de l'exercice, actions, mouvements du compte).
     Seuls les chiffres enregistrés sont affichés : rien n'est estimé. */
  const HIDE_KEY = 'myra_fin_hide';
  const hiddenAmt = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (_) { return false; } };
  const cleanTxt = s => String(s || '').replace(/\s*&\s*/g, ' et ').replace(/\s+/g, ' ').trim();
  const brandOf = a => {
    const k = (cleanTxt(a.name) + ' ' + cleanTxt(a.provider)).toLowerCase();
    if (/mtn|momo/.test(k)) return 'mtn';
    if (/airtel/.test(k)) return 'airtel';
    if (a.account_type === 'prepaid_card') return 'prepaid';
    if (a.account_type === 'bank') return 'bank';
    return 'cash';
  };
  /* V83 : opérateur d'un compte, pour regrouper les comptes d'un même mode de paiement (compte par défaut). */
  const groupOf = a => a.account_type === 'mobile_money' ? 'mm-' + (brandOf(a) === 'mtn' ? 'mtn' : brandOf(a) === 'airtel' ? 'airtel' : 'autre') : a.account_type;
  const NETWORK = { visa: ['Visa', 'fa-cc-visa'], mastercard: ['Mastercard', 'fa-cc-mastercard'], other: ['Carte', 'fa-credit-card'] };
  const fmtPhone = v => { const d = String(v || '').replace(/[^0-9+]/g, ''); const m = d.match(/^(\+242)?(0\d)(\d{3})(\d{2})(\d{2})$/); return m ? (m[1] ? m[1] + ' ' : '') + `${m[2]} ${m[3]} ${m[4]} ${m[5]}` : String(v || '').trim(); };
  const ident = a => a.account_type === 'mobile_money' ? fmtPhone(a.phone_number) : ['prepaid_card', 'bank'].includes(a.account_type) && a.account_last4 ? '•••• ' + a.account_last4 : '';
  const isMain = (a, list) => a.account_type === 'cash' && (/princip/i.test(a.name || '') || list.filter(x => x.account_type === 'cash')[0]?.id === a.id);
  const LOGO = {
    main: '<img class="tc-logo tc-logo-myra" src="assets/brand/logo-blanc.png" alt="Les Saveurs de Myra" width="56" height="56" decoding="async">',
    mtn: '<img class="tc-logo tc-logo-momo" src="assets/comptes/momo-mtn.png" alt="MoMo de MTN" width="48" height="48" decoding="async">',
    airtel: '<img class="tc-logo tc-logo-airtel" src="assets/comptes/airtel-money-blanc.png" alt="Airtel Money" width="36" height="48" decoding="async">',
    bank: '<span class="tc-logo tc-logo-ico"><i class="fa-solid fa-building-columns" aria-hidden="true"></i></span>',
    cash: '<span class="tc-logo tc-logo-ico"><i class="fa-solid fa-money-bill-wave" aria-hidden="true"></i></span>'
  };
  const logoFor = (a, b) => b === 'prepaid' ? `<span class="tc-logo tc-logo-net"><i class="${a.card_network && a.card_network !== 'other' ? 'fa-brands' : 'fa-solid'} ${(NETWORK[a.card_network] || NETWORK.other)[1]}" aria-hidden="true"></i></span>` : LOGO[b];
  const shortDate = d => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

  EXT.pages.treasury = {
    title: 'Trésorerie',
    async render(host, app) {
      const st = { account: '', days: 30, type: '', sel: '', init: false };
      host.innerHTML = X.head('Trésorerie', 'Une carte par compte avec son solde. Touchez une carte pour voir son détail et le modifier, puis un mouvement pour voir la vente ou la dépense qui l’a créé.',
        (canMove() ? '<button type="button" class="btn light" id="trMove"><i class="fa-solid fa-right-left"></i> Apport, retrait, transfert</button>' : '') + (isBoss() ? '<button type="button" class="btn primary" id="trNew"><i class="fa-solid fa-plus"></i> Nouveau compte</button>' : ''))
        + `<div class="tc-root${hiddenAmt() ? ' is-hidden' : ''}" id="tcRoot">
            <div id="trFy"></div>
            <section class="tc-wallet" aria-labelledby="tcWalletT">
              <div class="tc-wallet-head"><div><h3 id="tcWalletT">Vos comptes</h3><p id="tcTotal" class="tc-total"></p></div>
                <button type="button" class="tc-eye" id="tcEye"></button></div>
              <div class="tc-cards" id="trAccounts" role="group" aria-label="Cartes des comptes"></div>
              <div class="tc-dots" id="tcDots" aria-hidden="true"></div>
            </section>
            <section class="tc-detail" id="tcDetail" aria-live="polite" tabindex="-1"></section>
            <section class="card tc-moves"><div class="card-head"><h3 id="tcMovesT"><i class="fa-solid fa-list"></i> Mouvements</h3><button type="button" class="btn light sm" id="trCsv"><i class="fa-solid fa-file-csv"></i> CSV</button></div>
              <div class="tm-tools"><select id="trAcc" aria-label="Compte"><option value="">Tous les comptes</option></select>
              <select id="trDays" aria-label="Période"><option value="7">7 jours</option><option value="30" selected>30 jours</option><option value="90">90 jours</option><option value="365">12 mois</option></select>
              <select id="trType" aria-label="Type"><option value="">Tous les types</option>${Object.entries(SRC).filter(([k]) => k !== 'sale').map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
              <div id="trList"></div></section>
          </div>`;
      const root = host.querySelector('#tcRoot');
      let accounts = [], tx = [], fy = null, yearTx = [], counts = {};
      /* V68 : exercice en cours (solde reporté, entrées et sorties depuis le 1er janvier) */
      async function loadFy() { try { fy = await X.fiscalYear(app); host.querySelector('#trFy').innerHTML = X.fiscalStrip(fy); } catch (_) { fy = null; } }
      const year = new Date().getFullYear();
      const eye = () => { const h = hiddenAmt(); const b = host.querySelector('#tcEye'); root.classList.toggle('is-hidden', h); b.setAttribute('aria-pressed', String(h)); b.title = h ? 'Afficher les montants' : 'Masquer les montants'; b.setAttribute('aria-label', b.title); b.innerHTML = `<i class="fa-solid ${h ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i>`; };
      host.querySelector('#tcEye').onclick = () => { try { localStorage.setItem(HIDE_KEY, hiddenAmt() ? '0' : '1'); } catch (_) { } eye(); };
      eye();
      const ordered = () => { const main = accounts.find(a => isMain(a, accounts)); const rank = a => a === main ? 0 : !a.is_active ? 9 : brandOf(a) === 'mtn' ? 1 : brandOf(a) === 'airtel' ? 2 : brandOf(a) === 'prepaid' ? 3 : 4; return accounts.slice().sort((a, b) => rank(a) - rank(b) || (b.is_default ? 1 : 0) - (a.is_default ? 1 : 0)); };
      function card(a) {
        const main = isMain(a, accounts), b = main ? 'main' : brandOf(a), t = TYPE[a.account_type] || TYPE.cash, bal = Number(a.current_balance || 0);
        const twins = accounts.filter(x => x.is_active && groupOf(x) === groupOf(a)).length > 1;
        const sub = main ? 'Compte principal' : twins && a.is_default ? 'Par défaut' : b === 'mtn' ? 'MTN MoMo' : b === 'airtel' ? 'Airtel Money' : b === 'prepaid' ? (NETWORK[a.card_network] || NETWORK.other)[0] : (cleanTxt(a.provider) || t[0]);
        const id = ident(a);
        return `<button type="button" class="tc-card tc-${b}${b === 'prepaid' ? ' tc-net-' + (a.card_network || 'other') : ''}${a.is_active ? '' : ' off'}" data-id="${a.id}" aria-pressed="${a.id === st.sel}" aria-label="${esc(cleanTxt(a.name))}, solde ${esc(sign(bal))}">
          <span class="tc-deco" aria-hidden="true"></span>
          <span class="tc-top"><span class="tc-kind">${esc(t[0])}${id ? `<em class="tc-id">${esc(id)}</em>` : ''}</span>${logoFor(a, b)}</span>
          <span class="tc-mid"><span class="tc-lbl">Solde disponible</span><b class="tc-bal tc-amt">${sign(bal)}</b></span>
          <span class="tc-bot"><span class="tc-acc"><small>Compte</small><span>${esc(cleanTxt(a.name))}</span></span><span class="tc-sub">${a.is_active ? esc(sub) : 'Inactif'}</span></span>
        </button>`;
      }
      function drawCards() {
        const box = host.querySelector('#trAccounts'), list = ordered();
        box.innerHTML = list.length ? list.map(card).join('') : '<p class="muted">Aucun compte enregistré.</p>';
        const dots = host.querySelector('#tcDots'); dots.innerHTML = list.length > 1 ? list.map(a => `<i class="${a.id === st.sel ? 'on' : ''}"></i>`).join('') : '';
        box.querySelectorAll('.tc-card').forEach(el => el.onclick = () => { if (el.dataset.id === st.sel) { host.querySelector('#tcDetail').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; } select(el.dataset.id, true); });
      }
      function center(id, smooth) { const box = host.querySelector('#trAccounts'), el = box.querySelector(`[data-id="${id}"]`); if (!el || box.scrollWidth <= box.clientWidth + 2) return; box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' }); }
      function select(id, smooth) {
        st.sel = id; st.account = id; host.querySelector('#trAcc').value = id;
        drawCards(); center(id, smooth); drawDetail(); loadTx();
      }
      /* Sur téléphone, faire glisser les cartes change le compte affiché. */
      let scrollT = 0;
      host.querySelector('#trAccounts').addEventListener('scroll', () => { clearTimeout(scrollT); scrollT = setTimeout(() => {
        const box = host.querySelector('#trAccounts'); if (box.scrollWidth <= box.clientWidth + 2) return;
        /* Le compte choisi reste affiché tant que sa carte est bien visible (clic sur ordinateur, dernière carte). */
        const cur = box.querySelector(`[data-id="${st.sel}"]`);
        if (cur) { const vis = Math.min(cur.offsetLeft + cur.offsetWidth, box.scrollLeft + box.clientWidth) - Math.max(cur.offsetLeft, box.scrollLeft); if (vis >= cur.offsetWidth * 0.6) return; }
        const mid = box.scrollLeft + box.clientWidth / 2; let best = null, bd = 1e9;
        box.querySelectorAll('.tc-card').forEach(el => { const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = el; } });
        if (best && best.dataset.id !== st.sel) { st.sel = best.dataset.id; st.account = st.sel; host.querySelector('#trAcc').value = st.sel;
          box.querySelectorAll('.tc-card').forEach(el => { const on = el.dataset.id === st.sel; el.setAttribute('aria-pressed', String(on)); });
          host.querySelectorAll('#tcDots i').forEach((d, i) => d.classList.toggle('on', ordered()[i]?.id === st.sel));
          drawDetail(); loadTx(); }
      }, 140); }, { passive: true });
      /* Quel compte du même opérateur ou du même type reçoit les paiements. */
      function recv(a) {
        const grp = accounts.filter(x => x.is_active && groupOf(x) === groupOf(a));
        const first = grp.find(x => x.is_default) || grp.slice().sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)))[0];
        return first && first.id === a.id ? 'Oui, compte par défaut' : `Non, ils vont sur ${cleanTxt(first?.name || '')}`;
      }
      function drawDetail() {
        const box = host.querySelector('#tcDetail'), a = accounts.find(x => x.id === st.sel);
        if (!a) { box.innerHTML = ''; return; }
        const main = isMain(a, accounts), b = main ? 'main' : brandOf(a), t = TYPE[a.account_type] || TYPE.cash, bal = Number(a.current_balance || 0);
        const mine = yearTx.filter(x => x.cash_account_id === a.id);
        const inn = mine.filter(x => x.direction === 'in').reduce((n, x) => n + Number(x.amount), 0), out = mine.filter(x => x.direction === 'out').reduce((n, x) => n + Number(x.amount), 0);
        const last = mine[0], lastRec = mine.find(x => x.source_type === 'adjustment');
        const prov = cleanTxt(a.provider), twins = accounts.filter(x => x.is_active && groupOf(x) === groupOf(a)).length > 1;
        const infos = [
          a.account_type === 'mobile_money' ? ['Numéro de téléphone', fmtPhone(a.phone_number) || 'Non renseigné'] : null,
          a.account_type === 'prepaid_card' ? ['Carte', `${(NETWORK[a.card_network] || NETWORK.other)[0]}${a.account_last4 ? ', se termine par ' + a.account_last4 : ''}`] : null,
          a.account_type === 'bank' && a.account_last4 ? ['Numéro de compte', 'Se termine par ' + a.account_last4] : null,
          ['prepaid_card', 'bank'].includes(a.account_type) && prov ? [a.account_type === 'bank' ? 'Banque' : 'Émetteur', prov] : null,
          twins ? ['Reçoit les paiements', recv(a)] : null
        ].filter(Boolean);
        box.innerHTML = `<div class="tc-d-head"><span class="tc-chip tc-${b}${b === 'prepaid' ? ' tc-net-' + (a.card_network || 'other') : ''}">${logoFor(a, b)}</span><div><h3>${esc(cleanTxt(a.name))}</h3><p>${esc(t[0])}${prov && !main && a.account_type === 'mobile_money' ? ', ' + esc(prov) : ''}${main ? ', compte par défaut des ventes' : ''}</p></div>${a.is_active ? '<span class="tc-state on">Actif</span>' : '<span class="tc-state">Inactif</span>'}</div>
          ${infos.length ? `<dl class="tc-d-ids">${infos.map(r => `<div><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></div>`).join('')}</dl>` : ''}
          <div class="tc-d-bal"><span>Solde actuel</span><b class="tc-amt${bal < 0 ? ' neg' : ''}">${sign(bal)}</b></div>
          ${bal < 0 ? '<p class="tc-warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Solde négatif : enregistrez un apport ou faites un rapprochement.</p>' : ''}
          <div class="tc-d-stats">
            <div><span>Entrées ${year}</span><b class="tc-amt${inn > 0 ? ' in' : ''}">${money(inn)}</b></div>
            <div><span>Sorties ${year}</span><b class="tc-amt${out > 0 ? ' out' : ''}">${money(out)}</b></div>
            <div><span>Mouvements ${year}</span><b>${mine.length}</b></div>
            <div><span>Solde de départ</span><b class="tc-amt">${sign(Number(a.opening_balance || 0))}</b></div>
          </div>
          <dl class="tc-d-info">
            <div><dt>Dernier mouvement</dt><dd>${last ? esc(shortDate(last.transaction_date)) : 'Aucun en ' + year}</dd></div>
            <div><dt>Dernier rapprochement</dt><dd>${lastRec ? esc(shortDate(lastRec.transaction_date)) : 'Aucun en ' + year}</dd></div>
            <div><dt>Compte ouvert le</dt><dd>${esc(shortDate(a.created_at))}</dd></div>
          </dl>
          <div class="tc-d-acts">${a.is_active && canMove() ? `<button type="button" class="tc-act" data-act="contribution"><span><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></span>Apport</button><button type="button" class="tc-act" data-act="withdrawal"><span><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></span>Retrait</button><button type="button" class="tc-act" data-act="transfer"><span><i class="fa-solid fa-right-left" aria-hidden="true"></i></span>Transfert</button><button type="button" class="tc-act tc-act-main" data-act="reconcile"><span><i class="fa-solid fa-scale-balanced" aria-hidden="true"></i></span>Rapprocher</button>` : ''}</div>
          ${isBoss() ? `<div class="tc-d-manage"><button type="button" class="btn light sm" data-edit><i class="fa-solid fa-pen" aria-hidden="true"></i> Modifier</button>${main ? '' : `<button type="button" class="btn light sm" data-toggle><i class="fa-solid ${a.is_active ? 'fa-power-off' : 'fa-circle-check'}" aria-hidden="true"></i> ${a.is_active ? 'Désactiver' : 'Activer'}</button><button type="button" class="btn light sm tc-del" data-del><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Supprimer</button>`}</div>` : ''}`;
        box.querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => btn.dataset.act === 'reconcile' ? reconcile(a) : move(btn.dataset.act, a));
        box.querySelector('[data-edit]')?.addEventListener('click', () => accountForm(a));
        box.querySelector('[data-del]')?.addEventListener('click', () => removeAccount(a));
        box.querySelector('[data-toggle]')?.addEventListener('click', async () => { const { error } = await app.sb.from('cash_accounts').update({ is_active: !a.is_active }).eq('id', a.id); if (error) return app.toast(X.explain(error), true); app.toast(a.is_active ? 'Compte désactivé.' : 'Compte activé : les paiements de ce type y arriveront désormais.'); refresh(); });
      }
      async function loadAccounts() {
        const [r1, r2, r3] = await Promise.all([app.sb.from('cash_accounts').select('*').order('created_at'),
          app.sb.from('cash_transactions').select('cash_account_id,direction,amount,source_type,transaction_date').gte('transaction_date', new Date(year, 0, 1).toISOString()).order('transaction_date', { ascending: false }).limit(5000),
          app.sb.from('cash_transactions').select('cash_account_id').limit(20000)]);
        if (r1.error) return X.errorPanel(host.querySelector('#trAccounts'), r1.error);
        accounts = r1.data || []; yearTx = r2.error ? [] : (r2.data || []);
        counts = {}; if (r3.error) counts = null; else (r3.data || []).forEach(t => { counts[t.cash_account_id] = (counts[t.cash_account_id] || 0) + 1; });
        const act = accounts.filter(a => a.is_active), total = act.reduce((n, a) => n + Number(a.current_balance || 0), 0);
        host.querySelector('#tcTotal').innerHTML = `Total <b class="tc-amt${total < 0 ? ' neg' : ''}">${sign(total)}</b>, ${act.length} compte${act.length > 1 ? 's' : ''} actif${act.length > 1 ? 's' : ''}`;
        const sel = host.querySelector('#trAcc'); sel.innerHTML = '<option value="">Tous les comptes</option>' + accounts.map(a => `<option value="${a.id}">${esc(cleanTxt(a.name))}</option>`).join('');
        if (!accounts.some(a => a.id === st.sel)) st.sel = (accounts.find(a => isMain(a, accounts)) || ordered()[0])?.id || '';
        if (!st.init) { st.account = st.sel; st.init = true; } else if (st.account && !accounts.some(a => a.id === st.account)) st.account = st.sel;
        sel.value = st.account;
        drawCards(); requestAnimationFrame(() => center(st.sel, false)); drawDetail();
      }
      async function loadTx() {
        const box = host.querySelector('#trList'); X.loading(box);
        let q = app.sb.from('cash_transactions').select('*').gte('transaction_date', new Date(Date.now() - st.days * 864e5).toISOString()).order('transaction_date', { ascending: false }).limit(500);
        if (st.account) q = q.eq('cash_account_id', st.account); if (st.type) q = q.eq('source_type', st.type);
        const seq = (loadTx.seq = (loadTx.seq || 0) + 1);
        const { data, error } = await q; if (seq !== loadTx.seq) return; if (error) return X.errorPanel(box, error);
        const accT = accounts.find(a => a.id === st.account); host.querySelector('#tcMovesT').innerHTML = `<i class="fa-solid fa-list"></i> Mouvements, ${accT ? esc(cleanTxt(accT.name)) : 'tous les comptes'}`;
        tx = data || []; const inn = tx.filter(t => t.direction === 'in').reduce((n, t) => n + Number(t.amount), 0), out = tx.filter(t => t.direction === 'out').reduce((n, t) => n + Number(t.amount), 0);
        box.innerHTML = `<div class="tr-sum"><span class="txt-ok">Entrées ${money(inn)}</span><span class="txt-bad">Sorties ${money(out)}</span><b>Solde de la période ${sign(inn - out)}</b></div>`
          + (tx.length ? tx.map(t => { const a = accounts.find(x => x.id === t.cash_account_id); const cancel = isBoss() && ['contribution', 'withdrawal', 'transfer', 'adjustment'].includes(t.source_type);
            return `<div class="ac-row tc-mv" role="button" tabindex="0" data-i="${tx.indexOf(t)}" aria-label="Voir le détail du mouvement"><span class="ac-ico ${t.direction === 'in' ? 'ok' : 'bad'}"><i class="fa-solid ${t.direction === 'in' ? 'fa-arrow-down' : 'fa-arrow-up'}"></i></span><div class="ac-body"><div><b>${esc(SRC[t.source_type] || t.source_type || 'Mouvement')}</b>, ${esc(a?.name || '')}</div><small class="muted">${esc(t.description || '')}</small></div>
              <span class="tr-amt ${t.direction === 'in' ? 'txt-ok' : 'txt-bad'}">${t.direction === 'in' ? '+' : '−'} ${money(t.amount)}</span><time>${new Date(t.transaction_date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}</time>${cancel ? `<button type="button" class="btn light sm" data-cancel="${t.source_id}" title="Annuler ce mouvement" aria-label="Annuler"><i class="fa-solid fa-rotate-left"></i></button>` : ''}<i class="fa-solid fa-chevron-right tc-mv-go" aria-hidden="true"></i></div>`; }).join('')
            : '<p class="muted">Aucun mouvement sur cette période.</p>');
        const openMv = el => { const i = Number(el.dataset.i); if (window.MyraFinances?.openMovement) window.MyraFinances.openMovement(app, tx, i, accounts); };
        box.querySelectorAll('.tc-mv').forEach(el => { el.onclick = ev => { if (ev.target.closest('[data-cancel]')) return; openMv(el); }; el.onkeydown = ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === el) { ev.preventDefault(); openMv(el); } }; });
        box.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { if (!confirm('Annuler ce mouvement ? Les soldes seront corrigés.')) return; const { error: e } = await app.sb.rpc('cancel_cash_movement', { p_source: b.dataset.cancel }); if (e) return app.toast(X.explain(e), true); app.toast('Mouvement annulé.'); refresh(); });
      }
      function move(kind, acc) {
        const act = accounts.filter(a => a.is_active); const opts = sel => act.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${sign(Number(a.current_balance))})</option>`).join('');
        const T = { contribution: ['Apport', 'Argent que vous mettez dans l’activité (fonds de départ, apport personnel…)'], withdrawal: ['Retrait', 'Argent que vous sortez pour vous (rémunération du propriétaire, prélèvement…)'], transfer: ['Transfert', 'Déplacer de l’argent d’un compte à l’autre (ex. dépôt des espèces sur MoMo)'] };
        const m = X.modal('Mouvement de trésorerie', `<div class="form-grid"><label class="field full-span">Opération<select name="kind">${Object.entries(T).map(([k, v]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
            <p class="muted small full-span" id="mvHelp"></p>
            <label class="field">Compte<select name="account">${opts(acc?.id)}</select></label><label class="field" id="mvTo">Vers le compte<select name="to">${opts(act.find(a => a.id !== acc?.id)?.id)}</select></label>
            <label class="field">Montant (FCFA)<input name="amount" type="number" min="1" step="1" required inputmode="numeric"></label><label class="field">Date<input name="date" type="date" value="${X.today()}" max="${X.today()}"${fy && X.fiscalMinDate(fy) ? ` min="${X.fiscalMinDate(fy)}"` : ''}></label>
            <label class="field full-span">Motif<input name="note" maxlength="200" placeholder="Ex. : fonds de caisse de départ"></label></div>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true });
        const f = m.el.elements; const sync = () => { m.el.querySelector('#mvHelp').textContent = T[f.kind.value][1]; m.el.querySelector('#mvTo').hidden = f.kind.value !== 'transfer'; }; f.kind.onchange = sync; sync();
        m.el.onsubmit = async e => { e.preventDefault();
          const { error } = await app.sb.rpc('cash_movement', { p_kind: f.kind.value, p_account: f.account.value, p_amount: Number(f.amount.value), p_note: f.note.value || null, p_to_account: f.kind.value === 'transfer' ? f.to.value : null, p_date: f.date.value ? new Date(f.date.value + 'T12:00:00').toISOString() : null });
          if (error) return app.toast(X.explain(error), true); m.close(); app.toast(T[f.kind.value][0] + ' enregistré.'); refresh(); };
      }
      function reconcile(a) {
        const m = X.modal('Rapprochement, ' + a.name, `<p>Solde dans l’application : <b>${sign(Number(a.current_balance))}</b></p><label class="field">${a.account_type === 'mobile_money' ? 'Solde affiché par MTN (relevé ou *105#)' : a.account_type === 'bank' ? 'Solde du relevé bancaire' : 'Argent compté dans la caisse'} (FCFA)<input name="actual" type="number" step="1" required inputmode="numeric"></label>
          <label class="field">Remarque<input name="note" maxlength="300" placeholder="Ex. : comptage du soir, relevé MTN du 28/11"></label><p class="muted small" id="rcDiff"></p>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Mettre le solde à jour</button>', { form: true, sub: 'L’écart est enregistré comme ajustement, visible dans les mouvements.' });
        m.el.elements.actual.oninput = e => { const d = Number(e.target.value || 0) - Number(a.current_balance); m.el.querySelector('#rcDiff').textContent = e.target.value === '' ? '' : Math.abs(d) < 1 ? 'Le solde correspond : aucun écart.' : `Écart : ${d > 0 ? '+' : '−'} ${money(Math.abs(d))}`; };
        m.el.onsubmit = async e => { e.preventDefault(); const { data, error } = await app.sb.rpc('reconcile_cash_account', { p_account: a.id, p_actual: Number(m.el.elements.actual.value), p_note: m.el.elements.note.value || null });
          if (error) return app.toast(X.explain(error), true); m.close(); app.toast(Math.abs(Number(data.difference)) < 1 ? 'Rapprochement : aucun écart.' : `Solde corrigé (écart ${sign(Number(data.difference))}).`); refresh(); };
      }
      /* V83 : créer ou modifier un compte. Mobile Money : opérateur et numéro de téléphone.
         Carte prépayée : réseau et 4 derniers chiffres seulement (le numéro complet n'est jamais enregistré). */
      function accountForm(a) {
        const edit = !!a, main = edit && isMain(a, accounts), used = edit && counts && (counts[a.id] || 0) > 0;
        const op = edit && a.account_type === 'mobile_money' ? (brandOf(a) === 'mtn' ? 'mtn' : brandOf(a) === 'airtel' ? 'airtel' : 'other') : 'mtn';
        const typeOpts = [['cash', 'Espèces'], ['mobile_money', 'Mobile Money'], ['prepaid_card', 'Carte prépayée'], ['bank', 'Banque']];
        const lockType = main || used;
        const m = X.modal(edit ? 'Modifier le compte' : 'Nouveau compte', `<div class="form-grid tc-form">
            <label class="field full-span">Type de compte<select name="type"${lockType ? ' disabled' : ''}>${typeOpts.map(([k, l]) => `<option value="${k}"${(edit ? a.account_type : 'mobile_money') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>${lockType ? `<small class="muted">${main ? 'La Caisse principale reste un compte espèces.' : 'Le type ne change plus une fois que le compte a des mouvements.'}</small>` : ''}</label>
            <label class="field" data-for="mobile_money">Opérateur<select name="op"><option value="mtn"${op === 'mtn' ? ' selected' : ''}>MTN MoMo</option><option value="airtel"${op === 'airtel' ? ' selected' : ''}>Airtel Money</option><option value="other"${op === 'other' ? ' selected' : ''}>Autre opérateur</option></select></label>
            <label class="field" data-for="mobile_money">Numéro de téléphone<input name="phone" type="tel" inputmode="tel" maxlength="20" placeholder="Ex. : 06 123 45 67" value="${esc(edit ? a.phone_number || '' : '')}"></label>
            <label class="field" data-for="mobile_money" data-op="other">Nom de l’opérateur<input name="opname" maxlength="60" value="${esc(edit && op === 'other' ? cleanTxt(a.provider) : '')}"></label>
            <label class="field" data-for="prepaid_card">Réseau de la carte<select name="network"><option value="visa"${edit && a.card_network === 'visa' ? ' selected' : ''}>Visa</option><option value="mastercard"${edit && a.card_network === 'mastercard' ? ' selected' : ''}>Mastercard</option><option value="other"${edit && a.card_network === 'other' ? ' selected' : ''}>Autre réseau</option></select></label>
            <label class="field" data-for="prepaid_card bank"><span data-lbl4>4 derniers chiffres</span><input name="last4" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="1234" value="${esc(edit ? a.account_last4 || '' : '')}"></label>
            <label class="field" data-for="prepaid_card bank cash"><span data-lblprov>Émetteur</span><input name="provider" maxlength="60" value="${esc(edit && a.account_type !== 'mobile_money' ? cleanTxt(a.provider) : '')}"></label>
            <p class="muted small full-span" data-for="prepaid_card bank">Pour votre sécurité, seuls les 4 derniers chiffres sont gardés. Ne saisissez jamais le numéro complet ni le code de la carte.</p>
            <label class="field full-span">Nom du compte<input name="name" maxlength="80" ${main ? 'readonly' : ''} value="${esc(edit ? cleanTxt(a.name) : '')}" placeholder="Laissez vide pour un nom automatique"></label>
            <label class="tc-check-line full-span" data-for="mobile_money prepaid_card bank"><input type="checkbox" name="def"${edit && a.is_default ? ' checked' : ''}> <span>Compte par défaut pour recevoir les paiements de ce type</span></label>
          </div>`, `<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">${edit ? 'Enregistrer' : 'Créer le compte'}</button>`, { form: true });
        const f = m.el.elements;
        const sync = () => {
          const t = f.type.value;
          m.el.querySelectorAll('[data-for]').forEach(el => { el.hidden = !el.dataset.for.split(' ').includes(t); });
          m.el.querySelector('[data-op]').hidden = t !== 'mobile_money' || f.op.value !== 'other';
          f.phone.required = t === 'mobile_money'; f.last4.required = t === 'prepaid_card';
          m.el.querySelector('[data-lbl4]').textContent = t === 'bank' ? '4 derniers chiffres du compte (facultatif)' : '4 derniers chiffres de la carte';
          if (!main) f.name.placeholder = { mobile_money: 'Ex. : MTN MoMo boutique', prepaid_card: 'Ex. : Carte Visa achats', bank: 'Ex. : Compte courant', cash: 'Ex. : Caisse du marché' }[t] + ', ou laissez vide';
          m.el.querySelector('[data-lblprov]').textContent = t === 'bank' ? 'Banque' : t === 'cash' ? 'Lieu (facultatif)' : 'Émetteur de la carte (facultatif)';
        };
        f.type.onchange = sync; f.op.onchange = sync; sync();
        f.last4.oninput = () => { f.last4.value = f.last4.value.replace(/\D/g, '').slice(0, 4); };
        m.el.onsubmit = async e => {
          e.preventDefault();
          const t = f.type.value, opv = f.op.value;
          const phone = f.phone.value.trim().replace(/\s+/g, ' ');
          if (t === 'mobile_money' && !/^[+0-9 ]{6,20}$/.test(phone)) return app.toast('Saisissez un numéro de téléphone valide, par exemple 06 123 45 67.', true);
          if (t === 'prepaid_card' && !/^\d{4}$/.test(f.last4.value)) return app.toast('Saisissez les 4 derniers chiffres de la carte.', true);
          if (t === 'bank' && f.last4.value && !/^\d{4}$/.test(f.last4.value)) return app.toast('Saisissez 4 chiffres pour le numéro de compte, ou laissez vide.', true);
          if (t === 'mobile_money' && opv === 'other' && !f.opname.value.trim()) return app.toast('Indiquez le nom de l’opérateur.', true);
          const provider = t === 'mobile_money' ? (opv === 'mtn' ? 'MTN' : opv === 'airtel' ? 'Airtel' : f.opname.value.trim()) : (f.provider.value.trim() || null);
          const net = NETWORK[f.network.value] ? f.network.value : 'other';
          const auto = t === 'mobile_money' ? `${opv === 'mtn' ? 'MTN MoMo' : opv === 'airtel' ? 'Airtel Money' : provider} ${fmtPhone(phone)}` : t === 'prepaid_card' ? `Carte ${NETWORK[net][0]} ${f.last4.value}` : t === 'bank' ? `Banque ${provider || ''}`.trim() : 'Caisse';
          const name = main ? a.name : (f.name.value.trim() || auto);
          const row = { name, provider, account_type: lockType ? a.account_type : t,
            phone_number: t === 'mobile_money' ? phone : null,
            account_last4: ['prepaid_card', 'bank'].includes(t) && f.last4.value ? f.last4.value : null,
            card_network: t === 'prepaid_card' ? net : null,
            is_default: ['mobile_money', 'prepaid_card', 'bank'].includes(t) ? f.def.checked : false };
          const btn = m.el.querySelector('[type=submit]'); btn.disabled = true;
          let res = edit ? await app.sb.from('cash_accounts').update(row).eq('id', a.id).select('*').single()
            : await app.sb.from('cash_accounts').insert({ ...row, opening_balance: 0, current_balance: 0, is_active: true }).select('*').single();
          if (res.error) { btn.disabled = false; return app.toast(X.explain(res.error), true); }
          const saved = res.data;
          /* Un seul compte par défaut par opérateur ou par type de carte. */
          if (saved && saved.is_default) {
            const others = accounts.filter(x => x.id !== saved.id && x.is_default && groupOf(x) === groupOf(saved)).map(x => x.id);
            if (others.length) { const r = await app.sb.from('cash_accounts').update({ is_default: false }).in('id', others); if (r.error) app.toast(X.explain(r.error), true); }
          }
          m.close(); app.toast(edit ? 'Compte modifié.' : 'Compte créé. Utilisez « Apport » pour y mettre son solde de départ.');
          st.sel = saved?.id || st.sel; st.account = st.sel; refresh();
        };
      }
      function removeAccount(a) {
        const n = counts ? (counts[a.id] || 0) : null, bal = Number(a.current_balance || 0);
        if (n === null) return app.toast('Impossible de vérifier les mouvements de ce compte pour le moment. Réessayez avec Internet.', true);
        if (n > 0 || Math.abs(bal) >= 1) {
          const m = X.modal('Ce compte ne peut pas être supprimé', `<p>${esc(cleanTxt(a.name))} a ${n > 0 ? `${n} mouvement${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''}` : `un solde de ${esc(sign(bal))}`}. Le supprimer effacerait une partie de votre historique et fausserait vos comptes.</p><p class="muted">Vous pouvez le désactiver : il ne reçoit plus de paiements, mais son historique reste consultable.</p>`,
            `<button type="button" class="btn light" data-close>Fermer</button>${a.is_active ? '<button type="button" class="btn primary" data-off>Désactiver le compte</button>' : ''}`);
          m.el.querySelector('[data-off]')?.addEventListener('click', async () => { const { error } = await app.sb.from('cash_accounts').update({ is_active: false, is_default: false }).eq('id', a.id); if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Compte désactivé.'); refresh(); });
          return;
        }
        const m = X.modal('Supprimer ce compte ?', `<p>Le compte « ${esc(cleanTxt(a.name))} » n’a aucun mouvement et son solde est à 0 FCFA. Il sera supprimé définitivement.</p>`,
          '<button type="button" class="btn light" data-close>Annuler</button><button type="button" class="btn danger" data-yes>Supprimer définitivement</button>');
        m.el.querySelector('[data-yes]').addEventListener('click', async () => { const { error } = await app.sb.from('cash_accounts').delete().eq('id', a.id); if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Compte supprimé.'); st.sel = ''; refresh(); });
      }
      host.querySelector('#trNew')?.addEventListener('click', () => accountForm(null));
      host.querySelector('#trMove')?.addEventListener('click', () => move('contribution', accounts.find(a => a.id === st.sel && a.is_active) || accounts.find(a => a.is_active)));
      host.querySelector('#trAcc').onchange = e => { st.account = e.target.value; if (st.account && st.account !== st.sel) return select(st.account, true); loadTx(); };
      host.querySelector('#trDays').onchange = e => { st.days = +e.target.value; loadTx(); };
      host.querySelector('#trType').onchange = e => { st.type = e.target.value; loadTx(); };
      host.querySelector('#trCsv').onclick = () => app.exportCsv('tresorerie', tx.map(t => ({ date: t.transaction_date, compte: accounts.find(a => a.id === t.cash_account_id)?.name, sens: t.direction === 'in' ? 'entrée' : 'sortie', montant: t.amount, type: SRC[t.source_type] || t.source_type, libelle: t.description })));
      const refresh = async () => { await loadAccounts(); loadTx(); loadFy(); };
      refresh();
    }
  };

  /* ---------- Bénéfice réel ---------- */
  EXT.pages.profit = {
    title: 'Bénéfice réel',
    async render(host, app) {
      host.innerHTML = X.head('Bénéfice réel', 'Ce que l’activité vous rapporte vraiment : ventes − retours − coût des produits vendus − dépenses.', '<select id="pfMonths" aria-label="Période"><option value="6">6 mois</option><option value="12" selected>12 mois</option><option value="24">24 mois</option></select><button type="button" class="btn light" id="pfPrint"><i class="fa-solid fa-file-pdf"></i> PDF / Partager</button>') + '<div id="pfBody"></div>';
      const body = host.querySelector('#pfBody'); let rep = null, sel = null;
      const calc = m => { const exp = Object.values(m.expenses || {}).reduce((n, v) => n + Number(v), 0); const net_rev = Number(m.revenue) - Number(m.returns); const gross = net_rev - Number(m.cogs); return { ...m, exp, net_rev, gross, net: gross - exp, pct: net_rev ? (gross - exp) / net_rev * 100 : 0 }; };
      async function load() {
        X.loading(body);
        const { data, error } = await app.sb.rpc('get_profit_report', { p_months: Number(host.querySelector('#pfMonths').value) });
        if (error) return X.errorPanel(body, error);
        rep = data; const months = (data.months || []).map(calc); sel = sel && months.find(m => m.month === sel.month) || months[months.length - 1];
        const max = Math.max(1, ...months.map(m => Math.max(m.net_rev, Math.abs(m.net))));
        const W = 640, H = 220, bw = Math.max(8, Math.min(34, (W - 40) / months.length / 2.4)), step = (W - 40) / Math.max(1, months.length), base = 170, k = 150 / max;
        const chart = `<svg viewBox="0 0 ${W} ${H}" class="pf-chart" role="img" aria-label="Ventes et bénéfice par mois"><line x1="20" x2="${W - 10}" y1="${base}" y2="${base}" class="gl"/>${months.map((m, i) => { const x = 30 + i * step; const hr = m.net_rev * k, hn = Math.abs(m.net) * k;
            return `<g class="pf-m ${m.month === sel?.month ? 'on' : ''}" data-m="${m.month}" tabindex="0" role="button" aria-label="Voir ${new Date(m.month + '-15').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}"><rect x="${x - 4}" y="10" width="${Math.min(step, bw * 2 + 10)}" height="${H - 10}" class="hit"/><rect x="${x}" y="${base - hr}" width="${bw}" height="${hr}" class="r-rev" rx="3"><title>Ventes ${money(m.net_rev)}</title></rect><rect x="${x + bw + 2}" y="${m.net >= 0 ? base - hn : base}" width="${bw}" height="${hn}" class="${m.net >= 0 ? 'r-net' : 'r-loss'}" rx="3"><title>Bénéfice ${sign(m.net)}</title></rect><text x="${x + bw}" y="${H - 22}" text-anchor="middle" class="gt">${new Date(m.month + '-15').toLocaleDateString('fr-FR', { month: 'short' })}</text></g>`; }).join('')}</svg>
          <div class="pf-legend"><span><i class="r-rev"></i> Ventes nettes</span><span><i class="r-net"></i> Bénéfice</span><span><i class="r-loss"></i> Perte</span></div>`;
        const s = sel;
        body.innerHTML = X.kpis([['fa-sack-dollar', 'Ventes nettes, ' + monthName(s.month), money(s.net_rev), s.sales_count + (s.sales_count > 1 ? ' ventes' : ' vente') + (Number(s.returns) ? ', retours ' + money(s.returns) : ''), 'k-blue'],
            ['fa-boxes-stacked', 'Coût des produits vendus', money(s.cogs), data.cost_method === 'cogs' ? 'recettes / prix d’achat' : 'coûts non renseignés', 'k-amber'],
            ['fa-receipt', 'Dépenses', money(s.exp), Object.keys(s.expenses || {}).length + ' catégorie(s)', 'k-pink'],
            ['fa-chart-pie', 'Bénéfice net', sign(s.net), s.net_rev ? Math.round(s.pct) + ' % des ventes' : 'Non renseigné', s.net >= 0 ? 'k-green' : 'k-pink']])
          + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-chart-column"></i> Mois par mois</h3><span class="muted">Touchez un mois pour le détail</span></div>${chart}</section>
          <div class="ds-grid"><section class="card"><div class="card-head"><h3>Compte de résultat, ${esc(monthName(s.month))}</h3></div>
            <div class="cc-line"><span>Ventes</span><b>${money(s.revenue)}</b></div><div class="cc-line"><span>− Retours clients</span><b>${money(s.returns)}</b></div>
            <div class="cc-line"><span>− Coût des produits vendus</span><b>${money(s.cogs)}</b></div><div class="cc-line total"><span>= Marge brute</span><b>${sign(s.gross)}</b></div>
            ${Object.entries(s.expenses || {}).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<div class="cc-line"><span>− ${esc(c)}</span><b>${money(v)}</b></div>`).join('') || '<div class="cc-line"><span>− Dépenses</span><b>0 FCFA</b></div>'}
            <div class="cc-line total"><span>= Bénéfice net</span><b class="${s.net >= 0 ? 'txt-ok' : 'txt-bad'}">${sign(s.net)}</b></div>
            ${data.cost_method === 'cogs' && Number(s.stock_purchases) ? `<p class="muted small">Achats de matières premières du mois (${money(s.stock_purchases)}) : non déduits ici, car déjà comptés dans le coût des produits vendus.</p>` : ''}
            ${data.cost_method === 'cash' ? '<p class="muted small">Aucun coût de produit n’est renseigné : les achats de matières sont comptés dans les dépenses. Renseignez prix d’achat ou recettes (menu Rentabilité) pour un calcul plus juste.</p>' : ''}</section>
            <section class="card"><div class="card-head"><h3><i class="fa-solid fa-trophy"></i> Produits qui rapportent le plus</h3><span class="muted">3 derniers mois</span></div>${(data.top_products || []).map(p => `<div class="cc-line"><span>${esc(p.name)} <small class="muted">(${Number(p.quantity)} vendus)</small></span><b class="${p.profit >= 0 ? 'txt-ok' : 'txt-bad'}">${sign(Number(p.profit))}</b></div>`).join('') || '<p class="muted">Pas encore de ventes.</p>'}</section></div>
          <section class="card"><div class="table-wrap"><table class="cards-m"><thead><tr><th>Mois</th><th>Ventes nettes</th><th>Coût produits</th><th>Marge brute</th><th>Dépenses</th><th>Bénéfice net</th><th>Marge</th></tr></thead><tbody>${months.slice().reverse().map(m => `<tr><td data-label="Mois">${esc(monthName(m.month))}</td><td data-label="Ventes nettes">${money(m.net_rev)}</td><td data-label="Coût produits">${money(m.cogs)}</td><td data-label="Marge brute">${sign(m.gross)}</td><td data-label="Dépenses">${money(m.exp)}</td><td data-label="Bénéfice net"><b class="${m.net >= 0 ? 'txt-ok' : 'txt-bad'}">${sign(m.net)}</b></td><td data-label="Marge">${m.net_rev ? Math.round(m.pct) + ' %' : 'Non renseigné'}</td></tr>`).join('')}</tbody></table></div></section>`;
        body.querySelectorAll('.pf-m').forEach(g => { const pick = () => { sel = months.find(m => m.month === g.dataset.m); load(); }; g.addEventListener('click', pick); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }); });
        host.querySelector('#pfPrint').onclick = () => X.printDoc({ title: 'Bénéfice réel', kicker: 'Compte de résultat', subtitle: monthName(s.month), wide: true,
          blocks: [['Ventes nettes', money(s.net_rev)], ['Coût des produits vendus', money(s.cogs)], ['Marge brute', sign(s.gross)], ['Dépenses', money(s.exp)], ['Bénéfice net', sign(s.net)]],
          sections: [{ title: 'Mois par mois', table: { head: ['Mois', 'Ventes nettes', 'Coût produits', 'Dépenses', 'Bénéfice net'], align: ['', 'r', 'r', 'r', 'r'], rows: months.map(m => [monthName(m.month), money(m.net_rev), money(m.cogs), money(m.exp), sign(m.net)]) } },
            { title: 'Dépenses de ' + monthName(s.month), table: { head: ['Catégorie', 'Montant'], align: ['', 'r'], rows: Object.entries(s.expenses || {}).map(([c, v]) => [c, money(v)]) } }],
          pill: 'Bénéfice net, ' + sign(s.net) });
      }
      host.querySelector('#pfMonths').onchange = load;
      load();
    }
  };

  /* ---------- Sauvegardes ---------- */
  EXT.pages.backups = {
    title: 'Sauvegardes',
    async render(host, app) {
      if (!isBoss()) { host.innerHTML = X.head('Sauvegardes', 'Réservé au propriétaire et aux administrateurs.'); return; }
      host.innerHTML = X.head('Sauvegardes', 'Une copie complète de vos données est faite automatiquement chaque nuit (vers 2 h) et gardée 30 jours.', '<button type="button" class="btn primary" id="bkNow"><i class="fa-solid fa-cloud-arrow-up"></i> Sauvegarder maintenant</button>') + '<section class="card"><div id="bkList"></div></section>'
        + '<section class="card"><div class="card-head"><h3><i class="fa-solid fa-circle-info"></i> En cas de problème</h3></div><p class="muted">« Télécharger » enregistre la sauvegarde sur votre appareil (à garder sur une clé USB ou un drive). « Restaurer » (propriétaire uniquement) remet les lignes d’une table telles qu’elles étaient ce jour-là : ce qui a été supprimé revient, ce qui a été modifié reprend son ancienne valeur, et rien n’est effacé. Une sauvegarde de l’état actuel est faite juste avant, par sécurité.</p></section>';
      const box = host.querySelector('#bkList');
      const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(b / 1e3)) + ' Ko';
      async function load() {
        X.loading(box);
        const { data, error } = await app.sb.rpc('list_backups'); if (error) return X.errorPanel(box, error);
        box.innerHTML = (data || []).length ? data.map(b => { const rows = Object.values(b.counts || {}).reduce((n, v) => n + Number(v), 0);
          return `<div class="m-row" data-id="${b.id}"><span class="m-ico ${b.kind === 'auto' ? 'i-green' : 'i-blue'}"><i class="fa-solid ${b.kind === 'auto' ? 'fa-moon' : 'fa-hand-pointer'}"></i></span><span class="m-txt"><b>${new Date(b.created_at).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</b><small>${b.kind === 'auto' ? 'Automatique' : 'Manuelle'}, ${rows.toLocaleString('fr-FR')} enregistrements, ${size(b.size_bytes)}, ${b.counts?.sales ?? 0} ventes, ${b.counts?.customers ?? 0} clients</small></span>
            <button type="button" class="btn light sm" data-dl><i class="fa-solid fa-download"></i> Télécharger</button>${role() === 'owner' ? '<button type="button" class="btn light sm" data-restore><i class="fa-solid fa-clock-rotate-left"></i> Restaurer</button>' : ''}</div>`; }).join('')
          : '<p class="muted">Aucune sauvegarde pour le moment : la première sera faite cette nuit, ou maintenant avec le bouton ci-dessus.</p>';
        box.querySelectorAll('[data-id]').forEach(el => { const b = data.find(x => x.id === el.dataset.id);
          el.querySelector('[data-dl]').onclick = async e => { const btn = e.currentTarget; btn.disabled = true; const { data: full, error: er } = await app.sb.rpc('get_backup', { p_id: b.id }); btn.disabled = false; if (er) return app.toast(X.explain(er), true);
            const url = URL.createObjectURL(new Blob([JSON.stringify(full)], { type: 'application/json' })); const a = Object.assign(document.createElement('a'), { href: url, download: `lsm-sauvegarde-${b.created_at.slice(0, 10)}.json` }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
          el.querySelector('[data-restore]')?.addEventListener('click', () => {
            const T = { customers: 'Clients', products: 'Produits', sales: 'Ventes', sale_items: 'Lignes de vente', payments: 'Paiements', expenses: 'Dépenses', customer_orders: 'Commandes', customer_order_items: 'Lignes de commande', suppliers: 'Fournisseurs', raw_materials: 'Matières premières', recipes: 'Recettes', promo_campaigns: 'Promotions', delivery_zones: 'Zones de livraison', company_settings: 'Entreprise', shop_settings: 'Boutique',
              /* V64 (audit) : tables ajoutées à la sauvegarde de nuit */
              business_goals: 'Objectifs', sales_targets: 'Objectifs de vente', cash_reconciliations: 'Contrôles de caisse', catering_events: 'Traiteur', customer_prices: 'Prix par client', volume_prices: 'Prix par quantité', expense_budgets: 'Budgets de dépenses', recurring_expenses: 'Dépenses récurrentes', inventory_sessions: 'Inventaires', inventory_lines: 'Lignes d’inventaire', stock_locations: 'Lieux de stock', location_stock: 'Stock par lieu', stock_transfers: 'Transferts de stock', payment_schedules: 'Échéanciers', referral_rewards: 'Parrainage', message_campaigns: 'Campagnes de messages', preorder_batches: 'Fournées', preorder_batch_items: 'Produits des fournées', role_permissions: 'Droits par rôle', user_ui_prefs: 'Préférences d’affichage' };
            const m = X.modal('Restaurer depuis la sauvegarde', `<p>Sauvegarde du <b>${new Date(b.created_at).toLocaleString('fr-FR')}</b>.</p><label class="field">Que voulez-vous remettre ?<select name="t">${Object.entries(T).map(([k, l]) => `<option value="${k}">${l} (${b.counts?.[k] ?? 0})</option>`).join('')}</select></label><p class="muted small">Les lignes supprimées depuis reviennent et les lignes modifiées reprennent leur valeur de ce jour-là. Rien n’est effacé.</p>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Restaurer</button>', { form: true });
            m.el.onsubmit = async e => { e.preventDefault(); if (!confirm('Confirmer la restauration ?')) return; const { data: n, error: er } = await app.sb.rpc('restore_backup_table', { p_id: b.id, p_table: m.el.elements.t.value }); if (er) return app.toast(X.explain(er), true); m.close(); app.toast(`${n} ligne(s) restaurée(s).`); load(); };
          });
        });
      }
      host.querySelector('#bkNow').onclick = async e => { const b = e.currentTarget; b.disabled = true; const { error } = await app.sb.rpc('run_backup_now'); b.disabled = false; if (error) return app.toast(X.explain(error), true); app.toast('Sauvegarde faite.'); load(); };
      load();
    }
  };
})();
