/* LSM Business Manager V81 : rubrique Finances présentée comme une appli bancaire.
   Carte de solde, boutons ronds, comptes en défilement, chiffres clés, graphique d'évolution
   (semaine, mois, trimestre, année), dépenses par catégorie avec anneaux, activité récente et reçu détaillé.
   Lecture seule : uniquement les données déjà enregistrées (comptes, mouvements de caisse, encaissements,
   dépenses, ventes, devis). Aucun chiffre n'est estimé : ce qui n'existe pas en base n'est pas affiché. */
(() => {
  const HIDE_KEY = 'myra_fin_hide', RANGE_KEY = 'myra_fin_range';
  const C_IN = '#1E7B34', C_OUT = '#E49B12';
  const ACC_ICON = { cash: 'fa-money-bill-wave', mobile_money: 'fa-mobile-screen-button', bank: 'fa-building-columns', prepaid_card: 'fa-credit-card' };
  const ACC_TYPE = { cash: 'Espèces', mobile_money: 'Mobile Money', bank: 'Banque', prepaid_card: 'Carte prépayée' };
  const METHOD = { cash: 'Espèces', mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', bank_transfer: 'Virement bancaire', card: 'Carte bancaire', cheque: 'Chèque', cash_on_delivery: 'Paiement à la livraison', other: 'Autre' };
  const CAT_ICON = [[/mati[eè]re|emballage/i, 'fa-jar'], [/transport|livraison/i, 'fa-truck-fast'], [/internet|t[ée]l[ée]phone/i, 'fa-wifi'], [/communication|marketing/i, 'fa-bullhorn'], [/mat[ée]riel|entretien/i, 'fa-blender'], [/loyer|charge/i, 'fa-house'], [/salaire|prime/i, 'fa-user-tie'], [/imp[oô]t|taxe/i, 'fa-landmark'], [/./, 'fa-receipt']];
  const SRC = {
    payment: ['Encaissement', 'fa-arrow-down', 'in'],
    expense: ['Dépense', 'fa-arrow-up', 'out'],
    contribution: ['Apport personnel', 'fa-hand-holding-dollar', 'in'],
    adjustment: ['Écart de caisse', 'fa-scale-balanced', ''],
    transfer: ['Virement entre comptes', 'fa-right-left', ''],
    refund: ['Remboursement', 'fa-rotate-left', 'out'],
    withdrawal: ['Retrait', 'fa-hand-holding-dollar', 'out'],
    payment_out: ['Paiement fournisseur', 'fa-truck', 'out']
  };
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  /* Les catégories enregistrées avec « & » s'affichent avec « et ». */
  const clean = s => String(s || '').replace(/\s*&\s*/g, ' et ').replace(/\s+/g, ' ').trim();
  const num = v => Number(v || 0);
  const amt = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Math.abs(num(n))));
  const fcfa = n => amt(n) + ' FCFA';
  /* V95 : plus de signe moins devant les sorties, la couleur et le libellé disent déjà le sens */
  const signed = (n, dir) => (dir === 'in' ? '+ ' : (dir !== 'out' && num(n) < 0 ? '− ' : '')) + fcfa(n);
  const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const longDate = d => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase());
  const hm = d => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
  const txDate = t => new Date(t.transaction_date || t.created_at);
  const catIcon = name => CAT_ICON.find(([re]) => re.test(name || ''))[1];
  const hidden = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (_) { return false; } };

  async function load(app) {
    const q = {
      cash_accounts: () => app.sb.from('cash_accounts').select('*').order('created_at', { ascending: true }),
      cash_transactions: () => app.sb.from('cash_transactions').select('*').order('transaction_date', { ascending: false }),
      payments: () => app.sb.from('payments').select('*').order('created_at', { ascending: false }),
      expenses: () => app.sb.from('expenses').select('*').order('created_at', { ascending: false }),
      expense_categories: () => app.sb.from('expense_categories').select('*'),
      sales: () => app.sb.from('sales').select('id,sale_number,status,total,amount_paid,sale_date,created_at,customer_id,customers(full_name,company_name)'),
      quotes: () => app.sb.from('quotes').select('id,status,total')
    };
    const keys = Object.keys(q);
    const res = await Promise.all(keys.map(k => app.fetchAll(q[k]).catch(error => ({ error }))));
    const data = {}; let offline = false;
    keys.forEach((k, i) => {
      const r = res[i];
      if (r && !r.error) { data[k] = r.data || []; app.writeOffline('finance:' + k, data[k]); }
      else { data[k] = app.readOffline('finance:' + k) || []; offline = true; }
    });
    return { data, offline };
  }

  function model(data) {
    const now = new Date(), fy = now.getFullYear(), fyStart = new Date(fy, 0, 1);
    const accById = Object.fromEntries(data.cash_accounts.map(a => [a.id, a]));
    const catById = Object.fromEntries(data.expense_categories.map(c => [c.id, c]));
    const payById = Object.fromEntries(data.payments.map(p => [p.id, p]));
    const expById = Object.fromEntries(data.expenses.map(e => [e.id, e]));
    const saleById = Object.fromEntries(data.sales.map(s => [s.id, s]));
    const custName = s => s?.customers?.full_name || s?.customers?.company_name || '';
    /* Mouvements : les virements internes ne sont ni des entrées ni des sorties de l'activité. */
    const tx = data.cash_transactions.map(t => {
      const d = txDate(t); const src = SRC[t.source_type] || [clean(t.description) || 'Mouvement', 'fa-circle-dot', ''];
      const dir = t.direction === 'in' ? 'in' : 'out';
      let title = src[0], sub = '', icon = src[1], kind = t.source_type, ref = '', extra = {};
      if (t.source_type === 'payment') {
        const p = payById[t.source_id]; const s = p ? saleById[p.sale_id] : null;
        title = custName(s) || 'Vente au comptoir'; sub = 'Vente encaissée'; ref = s?.sale_number || p?.reference || '';
        extra = { payment: p, sale: s };
      } else if (t.source_type === 'expense') {
        const e = expById[t.source_id]; const c = e ? catById[e.category_id] : null;
        title = clean(e?.description) || 'Dépense'; sub = c ? clean(c.name) : 'Dépense sans catégorie'; ref = e?.expense_number || '';
        icon = catIcon(c?.name); extra = { expense: e, category: c };
      } else if (t.source_type === 'contribution') { sub = 'Argent apporté par vous'; }
      else if (t.source_type === 'adjustment') { sub = dir === 'in' ? 'Correction en plus' : 'Correction en moins'; }
      else if (t.source_type === 'transfer') { sub = dir === 'in' ? 'Arrivée sur ce compte' : 'Départ de ce compte'; }
      return { t, d, dir, title, sub, icon, kind, ref, account: accById[t.cash_account_id], amount: num(t.amount), extra };
    }).sort((a, b) => b.d - a.d);
    const flow = tx.filter(x => x.kind !== 'transfer');
    const fyFlow = flow.filter(x => x.d >= fyStart);
    const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
    const salesIn = x => x.dir === 'in' && x.kind === 'payment';
    const accounts = data.cash_accounts.filter(a => a.is_active !== false || num(a.current_balance) !== 0);
    const balance = sum(accounts, a => num(a.current_balance));
    const fySales = data.sales.filter(s => !['draft', 'cancelled'].includes(s.status) && new Date(s.sale_date || s.created_at) >= fyStart);
    const fyExp = data.expenses.filter(e => String(e.expense_date || '').slice(0, 4) === String(fy));
    const byCat = {};
    fyExp.forEach(e => { const c = catById[e.category_id]; const k = c ? c.id : '_none'; (byCat[k] = byCat[k] || { name: c ? clean(c.name) : 'Sans catégorie', total: 0, n: 0 }); byCat[k].total += num(e.amount); byCat[k].n++; });
    const expTotal = sum(fyExp, e => num(e.amount));
    const cats = Object.values(byCat).filter(c => c.total > 0).sort((a, b) => b.total - a.total).map(c => ({ ...c, share: expTotal ? c.total / expTotal : 0 }));
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      now, fy, fyStart, accounts, balance, tx, flow,
      fyIn: sum(fyFlow.filter(x => x.dir === 'in'), x => x.amount),
      fyOut: sum(fyFlow.filter(x => x.dir === 'out'), x => x.amount),
      fySalesIn: sum(fyFlow.filter(salesIn), x => x.amount),
      monthSalesIn: sum(flow.filter(x => salesIn(x) && x.d >= monthStart), x => x.amount),
      salesBilled: sum(fySales, s => num(s.total)), salesPaid: sum(fySales, s => Math.min(num(s.amount_paid), num(s.total))),
      due: sum(data.sales.filter(s => ['confirmed', 'partially_paid'].includes(s.status)), s => Math.max(0, num(s.total) - num(s.amount_paid))),
      expTotal, cats,
      quotes: data.quotes
    };
  }

  /* Graphique : séries d'entrées et de sorties par tranche de temps. */
  const RANGES = { semaine: 'Semaine', mois: 'Mois', trimestre: 'Trimestre', annee: 'Année' };
  function buckets(m, range) {
    const today = dayStart(m.now); const out = [];
    if (range === 'semaine') for (let i = 6; i >= 0; i--) { const s = addDays(today, -i); out.push({ s, e: addDays(s, 1), lab: s.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''), full: longDate(s) }); }
    else if (range === 'mois') for (let i = 29; i >= 0; i--) { const s = addDays(today, -i); out.push({ s, e: addDays(s, 1), lab: `${s.getDate()} ${MONTHS[s.getMonth()]}`, full: longDate(s) }); }
    else if (range === 'trimestre') { const mon = addDays(today, -((today.getDay() + 6) % 7)); for (let i = 12; i >= 0; i--) { const s = addDays(mon, -7 * i); out.push({ s, e: addDays(s, 7), lab: `${s.getDate()} ${MONTHS[s.getMonth()]}`, full: `Semaine du ${s.getDate()} ${MONTHS[s.getMonth()]} ${s.getFullYear()}` }); } }
    else for (let k = 0; k <= m.now.getMonth(); k++) { const s = new Date(m.fy, k, 1); out.push({ s, e: new Date(m.fy, k + 1, 1), lab: MONTHS[k], full: s.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase()) }); }
    let ci = 0, co = 0;
    out.forEach(b => { const f = m.flow.filter(x => x.d >= b.s && x.d < b.e); b.in = f.filter(x => x.dir === 'in').reduce((a, x) => a + x.amount, 0); b.out = f.filter(x => x.dir === 'out').reduce((a, x) => a + x.amount, 0); ci += b.in; co += b.out; b.cin = ci; b.cout = co; });
    return out;
  }
  /* Courbe lissée qui ne dépasse pas les points (monotone). */
  function smooth(pts) {
    if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
    const n = pts.length, dx = [], dy = [], m = [], t = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; dy[i] = pts[i + 1][1] - pts[i][1]; m[i] = dy[i] / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += ` C${pts[i][0] + h},${pts[i][1] + h * t[i]} ${pts[i + 1][0] - h},${pts[i + 1][1] - h * t[i + 1]} ${pts[i + 1][0]},${pts[i + 1][1]}`; }
    return d;
  }
  function chartSvg(bs) {
    const W = 640, H = 200, L = 6, R = 6, T = 14, B = 2;
    const max = Math.max(1, ...bs.map(b => Math.max(b.cin, b.cout)));
    const step = bs.length > 1 ? (W - L - R) / (bs.length - 1) : 0;
    const x = i => L + i * step, y = v => T + (H - T - B) * (1 - v / max);
    const pIn = bs.map((b, i) => [x(i), y(b.cin)]), pOut = bs.map((b, i) => [x(i), y(b.cout)]);
    const lineIn = smooth(pIn), lineOut = smooth(pOut);
    const area = lineIn + ` L${x(bs.length - 1)},${H - B} L${x(0)},${H - B} Z`;
    const every = bs.length > 14 ? Math.ceil(bs.length / 6) : 1;
    const labels = bs.map((b, i) => (i % every === 0 || i === bs.length - 1) && !(i !== bs.length - 1 && bs.length - 1 - i < every / 2) ? `<span class="${i === 0 ? 'first' : i === bs.length - 1 ? 'last' : ''}" style="left:${(x(i) / W * 100).toFixed(3)}%">${b.lab}</span>` : '').join('');
    const grid = [0.25, 0.5, 0.75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}"/>`).join('');
    return `<svg class="fn-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Entrées et sorties cumulées sur la période">
      <defs><linearGradient id="fnGrad" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${C_IN}" stop-opacity=".28"/><stop offset="1" stop-color="${C_IN}" stop-opacity="0"/></linearGradient></defs>
      <g class="fn-gl">${grid}<line class="base" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/></g>
      <path d="${area}" fill="url(#fnGrad)"/>
      <path d="${lineIn}" fill="none" stroke="${C_IN}" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <path d="${lineOut}" fill="none" stroke="${C_OUT}" stroke-width="2.2" stroke-dasharray="6 5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    </svg><div class="fn-xlab" aria-hidden="true">${labels}</div>`;
  }

  function ring(share, label) {
    const p = Math.max(0, Math.min(1, share)), r = 21, c = 2 * Math.PI * r;
    return `<span class="fn-ring" role="img" aria-label="${label}"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="${r}" class="bg"/><circle cx="26" cy="26" r="${r}" class="fg" stroke-dasharray="${(c * p).toFixed(2)} ${c.toFixed(2)}"/></svg><b>${Math.round(p * 100)} %</b></span>`;
  }

  function rowHtml(x, i) {
    const tone = x.dir === 'in' ? 'in' : 'out';
    return `<button type="button" class="fn-act" data-fn-tx="${i}">
      <span class="fn-act-ico ${tone}${x.kind === 'expense' ? ' cat' : ''}"><i class="fa-solid ${x.icon}" aria-hidden="true"></i></span>
      <span class="fn-act-txt"><b>${esc(x.title)}</b><small>${esc(longDate(x.d))}</small></span>
      <span class="fn-act-amt"><b class="fn-amt ${tone}">${signed(x.amount, tone)}</b><small>${esc(x.sub)}</small></span>
    </button>`;
  }
  let esc = v => String(v ?? '');

  async function render(host, app) {
    esc = app.esc;
    const state = { range: (() => { try { return RANGES[localStorage.getItem(RANGE_KEY)] ? localStorage.getItem(RANGE_KEY) : 'mois'; } catch (_) { return 'mois'; } })(), all: false, catsAll: false };
    const cached = app.readOffline('finance:cash_transactions');
    if (!cached) host.innerHTML = '<div class="loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Chargement de vos finances…</div>';
    const { data, offline } = await load(app);
    if (app.state.page !== 'finances') return;
    const m = model(data);
    const can = p => app.canSee(p);
    const actions = [
      ['pay', 'fa-arrow-down', 'Encaisser', can('payments') || can('finances')],
      ['expense', 'fa-arrow-up', 'Dépense', can('expenses')],
      ['cash_accounts', 'fa-wallet', 'Comptes', can('cash_accounts')],
      ['quotes', 'fa-file-signature', 'Devis', can('quotes')],
      ['sales', 'fa-chart-column', 'Rapports', can('sales')]
    ].filter(a => a[3]);
    const updated = new Date();
    const rate = m.salesBilled ? m.salesPaid / m.salesBilled : null;
    const cover = m.fyOut ? m.fySalesIn / m.fyOut : null;
    const qDone = m.quotes.filter(q => ['accepted', 'converted'].includes(q.status)).length;

    host.innerHTML = `<div class="fn-root${hidden() ? ' is-hidden' : ''}">
      <div class="fn-head"><div><h2>Finances</h2><p>L’argent qui entre, l’argent qui sort, et où il se trouve.</p></div></div>
      <div class="fn-grid">
        <div class="fn-main">
          <section class="fn-hero" aria-label="Solde de vos comptes">
            <div class="fn-hero-top"><span>Solde de vos comptes</span><button type="button" class="fn-eye" data-fn="eye" aria-pressed="${hidden()}" title="${hidden() ? 'Afficher les montants' : 'Masquer les montants'}"><i class="fa-solid ${hidden() ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i></button></div>
            <div class="fn-hero-amt"><b class="fn-amt">${amt(m.balance)}</b><span>FCFA</span></div>
            <div class="fn-hero-flows">
              <span><i class="fa-solid fa-arrow-down" aria-hidden="true"></i> Entrées ${m.fy} <b class="fn-amt">${fcfa(m.fyIn)}</b></span>
              <span><i class="fa-solid fa-arrow-up" aria-hidden="true"></i> Sorties ${m.fy} <b class="fn-amt">${fcfa(m.fyOut)}</b></span>
            </div>
            <div class="fn-hero-acts">${actions.map(a => `<button type="button" data-fn-go="${a[0]}"><span><i class="fa-solid ${a[1]}" aria-hidden="true"></i></span>${a[2]}</button>`).join('')}</div>
            <p class="fn-hero-foot">${offline ? 'Hors connexion : dernières données de cet appareil' : `Exercice ${m.fy}, actualisé à ${hm(updated)}`}</p>
          </section>
          <div id="finFy"></div>

          <section class="fn-sec fn-sec-acc" aria-labelledby="fnAccT">
            <div class="fn-sec-head"><h3 id="fnAccT">Vos comptes</h3>${can('cash_accounts') ? '<button type="button" class="fn-link" data-fn-go="cash_accounts">Tout voir</button>' : ''}</div>
            <div class="fn-scroll" tabindex="0" aria-label="Comptes, faites défiler">${m.accounts.length ? m.accounts.map(a => `<button type="button" class="fn-acc" data-fn-go="cash_accounts">
              <span class="fn-acc-ico"><i class="fa-solid ${ACC_ICON[a.account_type] || 'fa-wallet'}" aria-hidden="true"></i></span>
              <span class="fn-acc-name">${esc(clean(a.name))}</span><small>${esc(ACC_TYPE[a.account_type] || clean(a.provider) || 'Compte')}</small>
              <b class="fn-amt">${fcfa(a.current_balance)}</b>
              ${m.balance > 0 && num(a.current_balance) > 0 ? `<em>${Math.round(num(a.current_balance) / m.balance * 100)} % du solde</em>` : ''}
            </button>`).join('') : '<p class="fn-empty">Aucun compte enregistré.</p>'}</div>
          </section>

          <div class="fn-pills">
            <div><span>Ventes encaissées ce mois</span><b class="fn-amt">${fcfa(m.monthSalesIn)}</b></div>
            <div><span>Dépenses de l’exercice</span><b class="fn-amt">${fcfa(m.expTotal)}</b></div>
            <div><span>Reste à encaisser</span><b class="fn-amt${m.due ? ' warn' : ''}">${fcfa(m.due)}</b></div>
          </div>

          <section class="fn-sec fn-chart" aria-labelledby="fnChT">
            <div class="fn-sec-head"><h3 id="fnChT">Évolution</h3><small class="fn-sec-note">Cumul sur la période</small></div>
            <div class="fn-seg" role="tablist" aria-label="Période">${Object.entries(RANGES).map(([k, v]) => `<button type="button" role="tab" data-fn-range="${k}" aria-selected="${k === state.range}">${v}</button>`).join('')}</div>
            <div class="fn-chart-sum" id="fnChSum"></div>
            <div class="fn-chart-box" id="fnCh"></div>
            <div class="fn-legend"><span><i class="in"></i>Entrées</span><span><i class="out"></i>Sorties</span><button type="button" class="fn-link" data-fn="table" aria-expanded="false">Voir en tableau</button></div>
            <div class="fn-table" id="fnTable" hidden></div>
          </section>
        </div>

        <div class="fn-side">
          <section class="fn-sec fn-activity" aria-labelledby="fnActT">
            <div class="fn-sec-head"><h3 id="fnActT">Activité</h3>${m.tx.length > 8 ? '<button type="button" class="fn-link" data-fn="all">Tout voir</button>' : ''}</div>
            <div class="fn-acts" id="fnActs"></div>
          </section>

          <section class="fn-sec fn-sec-cat" aria-labelledby="fnCatT">
            <div class="fn-sec-head"><h3 id="fnCatT">Où va l’argent en ${m.fy}</h3>${m.cats.length > 4 ? '<button type="button" class="fn-link" data-fn="cats">Tout voir</button>' : ''}</div>
            <div class="fn-cats" id="fnCats"></div>
          </section>

          ${rate !== null || cover !== null || m.quotes.length ? `<section class="fn-sec fn-sec-ind" aria-labelledby="fnIndT">
            <div class="fn-sec-head"><h3 id="fnIndT">Indicateurs ${m.fy}</h3></div>
            <div class="fn-cats">
              ${rate !== null ? `<div class="fn-cat">${ring(rate, 'Part des ventes encaissées')}<span>Ventes encaissées</span><b class="fn-amt">${fcfa(m.salesPaid)}</b><small>sur ${fcfa(m.salesBilled)} vendus</small></div>` : ''}
              ${cover !== null ? `<div class="fn-cat">${ring(Math.min(cover, 1), 'Sorties couvertes par les ventes')}<span>Sorties couvertes par les ventes</span><b class="fn-amt">${fcfa(m.fySalesIn)}</b><small>pour ${fcfa(m.fyOut)} sortis${cover > 1 ? `, soit ${Math.round(cover * 100)} %` : ''}</small></div>` : ''}
              ${m.quotes.length ? `<div class="fn-cat">${ring(qDone / m.quotes.length, 'Devis acceptés')}<span>Devis acceptés</span><b>${qDone} sur ${m.quotes.length}</b><small>Tous les devis</small></div>` : ''}
            </div>
          </section>` : ''}
        </div>
      </div>
    </div>`;

    const root = host.querySelector('.fn-root');
    const drawActs = () => {
      const list = m.tx.slice(0, state.all ? 60 : 8);
      host.querySelector('#fnActs').innerHTML = list.length ? list.map((x, i) => rowHtml(x, i)).join('') + (state.all && m.tx.length > 60 ? '<p class="fn-empty">Les 60 derniers mouvements. Le reste est dans Encaissements et Dépenses.</p>' : '') : '<p class="fn-empty">Aucun mouvement d’argent enregistré.</p>';
      const b = host.querySelector('[data-fn=all]'); if (b) b.textContent = state.all ? 'Réduire' : 'Tout voir';
    };
    const drawCats = () => {
      const list = state.catsAll ? m.cats : m.cats.slice(0, 4);
      host.querySelector('#fnCats').innerHTML = list.length ? list.map(c => `<div class="fn-cat">${ring(c.share, 'Part de ' + c.name)}<span>${esc(c.name)}</span><b class="fn-amt">${fcfa(c.total)}</b><small>${c.n} dépense${c.n > 1 ? 's' : ''}</small></div>`).join('') : `<p class="fn-empty">Aucune dépense en ${m.fy}.</p>`;
      const b = host.querySelector('[data-fn=cats]'); if (b) b.textContent = state.catsAll ? 'Réduire' : 'Tout voir';
    };
    const drawChart = () => {
      const bs = buckets(m, state.range);
      const tin = bs.reduce((a, b) => a + b.in, 0), tout = bs.reduce((a, b) => a + b.out, 0), net = tin - tout;
      host.querySelector('#fnChSum').innerHTML = `<div><span>Entrées</span><b class="fn-amt">${fcfa(tin)}</b></div><div><span>Sorties</span><b class="fn-amt">${fcfa(tout)}</b></div><div><span>Écart</span><b class="fn-amt ${net > 0 ? 'in' : net < 0 ? 'out' : ''}">${signed(net, net > 0 ? 'in' : net < 0 ? 'out' : '')}</b></div>`;
      const box = host.querySelector('#fnCh');
      box.innerHTML = (tin || tout ? '' : '<p class="fn-chart-none">Aucun mouvement sur cette période.</p>') + chartSvg(bs) + '<div class="fn-cross" hidden></div><div class="fn-tip" hidden></div>';
      host.querySelectorAll('[data-fn-range]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.fnRange === state.range)));
      host.querySelector('#fnTable').innerHTML = `<table><thead><tr><th scope="col">Période</th><th scope="col">Entrées</th><th scope="col">Sorties</th><th scope="col">Cumul entrées</th><th scope="col">Cumul sorties</th></tr></thead><tbody>${bs.map(b => `<tr><th scope="row">${esc(b.full)}</th><td class="fn-amt">${fcfa(b.in)}</td><td class="fn-amt">${fcfa(b.out)}</td><td class="fn-amt">${fcfa(b.cin)}</td><td class="fn-amt">${fcfa(b.cout)}</td></tr>`).join('')}</tbody></table>`;
      /* Survol ou toucher : ligne verticale et bulle avec les montants de la tranche. */
      const tip = box.querySelector('.fn-tip'), cross = box.querySelector('.fn-cross');
      const show = clientX => {
        const r = box.getBoundingClientRect(); const rel = Math.max(0, Math.min(1, (clientX - r.left - r.width * 6 / 640) / (r.width * 628 / 640)));
        const i = Math.round(rel * (bs.length - 1)); const b = bs[i]; const px = (6 + i * (bs.length > 1 ? 628 / (bs.length - 1) : 0)) / 640 * r.width;
        cross.hidden = false; cross.style.left = px + 'px';
        tip.hidden = false; tip.innerHTML = `<small>${esc(b.full)}</small><span><i class="in"></i>Entrées <b class="fn-amt">${fcfa(b.in)}</b></span><span><i class="out"></i>Sorties <b class="fn-amt">${fcfa(b.out)}</b></span><em>Cumul : ${fcfa(b.cin)} entrés, ${fcfa(b.cout)} sortis</em>`;
        const tw = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(r.width - tw, px - tw / 2)) + 'px';
      };
      box.onpointermove = e => show(e.clientX); box.onpointerdown = e => show(e.clientX);
      box.onpointerleave = e => { if (e.pointerType === 'mouse') { tip.hidden = true; cross.hidden = true; } };
    };
    drawActs(); drawCats(); drawChart();

    root.addEventListener('click', e => {
      const go = e.target.closest('[data-fn-go]'); if (go) {
        const p = go.dataset.fnGo;
        if (p === 'pay') return app.openPaymentWorkflow();
        if (p === 'expense') return app.openForm('expenses');
        return app.navigate(p);
      }
      const r = e.target.closest('[data-fn-range]'); if (r) { state.range = r.dataset.fnRange; try { localStorage.setItem(RANGE_KEY, state.range); } catch (_) { } return drawChart(); }
      const t = e.target.closest('[data-fn-tx]'); if (t) return receipt(app, m.tx, Number(t.dataset.fnTx));
      const f = e.target.closest('[data-fn]'); if (!f) return;
      if (f.dataset.fn === 'eye') { const h = !root.classList.contains('is-hidden'); root.classList.toggle('is-hidden', h); try { localStorage.setItem(HIDE_KEY, h ? '1' : '0'); } catch (_) { } f.setAttribute('aria-pressed', String(h)); f.title = h ? 'Afficher les montants' : 'Masquer les montants'; f.innerHTML = `<i class="fa-solid ${h ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i>`; }
      if (f.dataset.fn === 'all') { state.all = !state.all; drawActs(); }
      if (f.dataset.fn === 'cats') { state.catsAll = !state.catsAll; drawCats(); }
      if (f.dataset.fn === 'table') { const tb = host.querySelector('#fnTable'); tb.hidden = !tb.hidden; f.setAttribute('aria-expanded', String(!tb.hidden)); f.textContent = tb.hidden ? 'Voir en tableau' : 'Masquer le tableau'; }
    });
    root.querySelector('.fn-seg').addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; const keys = Object.keys(RANGES); const i = keys.indexOf(state.range) + (e.key === 'ArrowRight' ? 1 : -1);
      if (i < 0 || i >= keys.length) return; state.range = keys[i]; drawChart(); root.querySelector(`[data-fn-range="${state.range}"]`).focus();
    });
    if (window.MyraX?.fiscalYear && navigator.onLine) window.MyraX.fiscalYear(app).then(fy => { const el = host.querySelector('#finFy'); if (el) el.innerHTML = window.MyraX.fiscalStrip(fy); }).catch(() => { });
  }

  /* Reçu détaillé d'un mouvement, façon ticket. */
  function receipt(app, items, index) {
    const x = items[index]; if (!x) return;
    const root = document.getElementById('modalRoot');
    const p = x.extra.payment, s = x.extra.sale, e = x.extra.expense;
    const head = x.kind === 'payment' ? 'Encaissement enregistré' : x.kind === 'expense' ? 'Dépense enregistrée' : x.kind === 'contribution' ? 'Apport enregistré' : x.kind === 'transfer' ? 'Virement enregistré' : 'Mouvement enregistré';
    const method = p?.payment_method || e?.payment_method;
    const rows = [
      x.kind === 'payment' ? ['Date et heure', `${longDate(x.d)} à ${hm(x.d)}`] : ['Date', longDate(x.d)],
      ['Sens', x.dir === 'in' ? 'Entrée d’argent' : 'Sortie d’argent'],
      ['Compte', x.account ? clean(x.account.name) : ''],
      ['Mode de paiement', method ? (METHOD[method] || method) : ''],
      ['Catégorie', x.kind === 'expense' ? x.sub : ''],
      ['Payé à', clean(e?.payee)],
      ['Référence', x.kind === 'payment' ? (p?.reference || '') : ''],
      ['Note', clean(p?.notes || e?.notes) || (['payment', 'expense'].includes(x.kind) ? '' : clean(x.t.description))]
    ].filter(r => r[1]);
    const tone = x.dir === 'in' ? 'in' : 'out';
    const acts = [];
    if (p && x.dir === 'in') acts.push(['print', 'fa-receipt', 'Imprimer le reçu']);
    if (s) acts.push(['sale', 'fa-arrow-up-right-from-square', 'Voir la vente']);
    if (e) acts.push(['exp', 'fa-arrow-up-right-from-square', 'Voir la dépense']);
    const nav = items.length > 1 ? `<div class="acd-nav"><button type="button" class="icon-action" data-rc="prev" ${index === 0 ? 'disabled' : ''} aria-label="Mouvement plus récent" title="Mouvement plus récent"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><span>${index + 1} sur ${items.length}</span><button type="button" class="icon-action" data-rc="next" ${index >= items.length - 1 ? 'disabled' : ''} aria-label="Mouvement plus ancien" title="Mouvement plus ancien"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button></div>` : '';
    root.innerHTML = `<div class="modal-backdrop fn-rc-backdrop"><section class="modal fn-rc" role="dialog" aria-modal="true" aria-labelledby="fnRcT">
      <button type="button" class="icon-action fn-rc-x" data-rc="close" aria-label="Fermer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      <div class="fn-ticket">
        <p class="fn-rc-ok ${tone}"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> ${head}</p>
        <h3 id="fnRcT">${esc(x.title)}</h3>
        ${x.ref ? `<p class="fn-rc-ref">N° ${esc(x.ref)}</p>` : ''}
        <div class="fn-perf" aria-hidden="true"></div>
        <dl>${rows.map(r => `<div><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></div>`).join('')}</dl>
        <div class="fn-perf" aria-hidden="true"></div>
        <div class="fn-rc-total"><span>Montant</span><b class="${tone}">${signed(x.amount, tone)}</b></div>
      </div>
      <div class="fn-rc-foot">${nav}<div class="fn-rc-acts"><button type="button" class="btn light" data-rc="close">Fermer</button>${acts.map((a, i) => `<button type="button" class="btn ${i === acts.length - 1 ? 'primary' : 'light'}" data-rc="${a[0]}"><i class="fa-solid ${a[1]}" aria-hidden="true"></i> ${a[2]}</button>`).join('')}</div></div>
    </section></div>`;
    const m = root.querySelector('.fn-rc'); const close = () => { root.innerHTML = ''; };
    root.querySelectorAll('[data-rc=close]').forEach(b => b.onclick = close);
    root.querySelector('[data-rc=prev]')?.addEventListener('click', () => receipt(app, items, index - 1));
    root.querySelector('[data-rc=next]')?.addEventListener('click', () => receipt(app, items, index + 1));
    root.querySelector('[data-rc=print]')?.addEventListener('click', () => app.printReceipt(p.id));
    root.querySelector('[data-rc=sale]')?.addEventListener('click', () => { close(); app.openSaleDetail(s.id); });
    root.querySelector('[data-rc=exp]')?.addEventListener('click', () => { close(); app.openRecordDetail('expenses', e.id, [e]); });
    m.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowLeft' && index > 0) { ev.preventDefault(); receipt(app, items, index - 1); }
      if (ev.key === 'ArrowRight' && index < items.length - 1) { ev.preventDefault(); receipt(app, items, index + 1); }
    });
    let y0 = null, dy = 0;
    m.addEventListener('touchstart', ev => { if (!matchMedia('(max-width: 760px)').matches) return; y0 = ev.touches[0].clientY; dy = 0; m.style.transition = 'none'; }, { passive: true });
    m.addEventListener('touchmove', ev => { if (y0 === null) return; dy = Math.max(0, ev.touches[0].clientY - y0); if (dy > 0) m.style.transform = `translateY(${dy}px)`; }, { passive: true });
    m.addEventListener('touchend', () => { if (y0 === null) return; y0 = null; m.style.transition = ''; if (dy > 110) { m.style.transform = 'translateY(100%)'; setTimeout(close, 180); } else m.style.transform = ''; });
    setTimeout(() => root.querySelector('.fn-rc-acts .btn.primary, .fn-rc-x')?.focus?.(), 50);
  }

  /* V83 : reçu d'un mouvement ouvert depuis la Trésorerie. On charge seulement les ventes,
     encaissements et dépenses liés aux mouvements affichés, puis on réutilise le même reçu. */
  async function openMovement(app, rows, index, accounts) {
    const row = rows[index]; if (!row) return;
    const ids = k => [...new Set(rows.filter(t => t.source_type === k && t.source_id).map(t => t.source_id))];
    const pick = async (q, list) => { if (!list.length) return []; const r = await q(list); return r.error ? [] : (r.data || []); };
    try {
      const [payments, expenses, cats] = await Promise.all([
        pick(l => app.sb.from('payments').select('*').in('id', l), ids('payment')),
        pick(l => app.sb.from('expenses').select('*').in('id', l), ids('expense')),
        app.sb.from('expense_categories').select('*').then(r => r.data || [], () => [])
      ]);
      const sales = await pick(l => app.sb.from('sales').select('id,sale_number,status,total,amount_paid,sale_date,created_at,customer_id,customers(full_name,company_name)').in('id', l), [...new Set(payments.map(p => p.sale_id).filter(Boolean))]);
      const items = model({ cash_accounts: accounts || [], cash_transactions: rows, payments, expenses, expense_categories: cats, sales, quotes: [] }).tx;
      const i = items.findIndex(x => x.t.id === row.id);
      receipt(app, items, i < 0 ? 0 : i);
    } catch (err) { app.toast?.('Détail du mouvement indisponible pour le moment.', true); }
  }

  window.MyraFinances = { render, openMovement, _test: { model, buckets, clean, signed } };
})();
