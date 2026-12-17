/* LSM Business Manager V48 (V84 : plan comptable SYSCOHADA révisé complet ; V85 : nouvelle présentation, mêmes fonctions), Comptabilité (SYSCOHADA) et rapprochement des relevés MoMo / Airtel / banque.
   Les écritures sont calculées automatiquement à partir des ventes, encaissements, dépenses, achats, paie et mouvements de caisse. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate, iso, today, monthStart } = X;
  X.menu('SUIVI FINANCIER', [['accounting', 'Comptabilité', 'fa-book'], ['reconciliation', 'Rapprochement des relevés', 'fa-list-check']]);

  X.whenReady(app => {
    X.addField(app, 'company_settings', ['tax_id', 'NIU (numéro d’identification unique)', 'text']);
    X.addField(app, 'company_settings', ['rccm', 'RCCM', 'text']);
    X.addField(app, 'company_settings', ['legal_mentions', 'Mentions légales en bas de facture', 'textarea']);
    // V64 (audit) : affichés sur la page publique /mentions-legales (« Non renseigné » tant qu'ils sont vides)
    X.addField(app, 'company_settings', ['legal_form', 'Forme juridique (ex. : entreprise individuelle, SARL)', 'text']);
    X.addField(app, 'company_settings', ['share_capital', 'Capital social (si société)', 'text']);
    X.addField(app, 'company_settings', ['publication_director', 'Directeur de la publication du site', 'text']);
    X.addField(app, 'expenses', ['vat_amount', 'Dont TVA récupérable (FCFA)', 'number'], 'Montant et règlement');
  });

  const fmt = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n || 0)));
  const JOURNALS = { VT: 'Ventes', AC: 'Achats', CA: 'Caisse', BQ: 'Banque et Mobile Money', OD: 'Opérations diverses', AN: 'À nouveau' };
  const csvCell = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function download(name, rows) {
    const blob = new Blob(['﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function periods() {
    const d = new Date(), y = d.getFullYear(), m = d.getMonth(); const s = (a, b) => [iso(a), iso(b)];
    return [['month', 'Ce mois', ...s(new Date(y, m, 1), new Date(y, m + 1, 0))], ['prev', 'Mois dernier', ...s(new Date(y, m - 1, 1), new Date(y, m, 0))],
      ['quarter', 'Ce trimestre', ...s(new Date(y, Math.floor(m / 3) * 3, 1), new Date(y, Math.floor(m / 3) * 3 + 3, 0))], ['year', 'Exercice ' + y, ...s(new Date(y, 0, 1), new Date(y, 11, 31))],
      ['lastyear', 'Exercice ' + (y - 1), ...s(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31))]];
  }
  const classOf = a => Number(String(a)[0]);
  // V84 : intitulés des 9 classes du SYSCOHADA révisé
  const CLASSES = { 1: 'Comptes de ressources durables', 2: 'Comptes d’actif immobilisé', 3: 'Comptes de stocks', 4: 'Comptes de tiers', 5: 'Comptes de trésorerie', 6: 'Comptes de charges des activités ordinaires', 7: 'Comptes de produits des activités ordinaires', 8: 'Comptes des autres charges et des autres produits', 9: 'Engagements hors bilan et comptabilité analytique de gestion' };
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // V85 : présentation seulement (pastille ronde par classe de compte, étiquette de journal, anneau de répartition)
  const ICO = { 1: 'fa-landmark', 2: 'fa-building', 3: 'fa-boxes-stacked', 4: 'fa-user-group', 5: 'fa-wallet', 6: 'fa-arrow-trend-down', 7: 'fa-arrow-trend-up', 8: 'fa-scale-balanced', 9: 'fa-chart-pie' };
  const av = c => `<span class="acx-av c${classOf(c)}" aria-hidden="true"><i class="fa-solid ${ICO[classOf(c)] || 'fa-book'}"></i></span>`;
  const tag = j => `<span class="acx-tag j-${esc(j)}" title="${esc(JOURNALS[j] || j)}">${esc(j)}</span>`;
  const monthLabel = d => { const t = new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
  const PALETTE = ['#033102', '#E49B12', '#5C9E4A', '#2F5E9E', '#C2410C', '#8A94A6', '#7A5AA8', '#1E7A66'];
  const donut = (title, entries, NAME) => { const list = entries.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]); const t = list.reduce((n, [, v]) => n + v, 0); if (list.length < 2 || !t) return '';
    let acc = 0; const stops = list.map(([, v], i) => { const a = acc / t * 100; acc += v; return `${PALETTE[i % PALETTE.length]} ${a.toFixed(2)}% ${(acc / t * 100).toFixed(2)}%`; }).join(', ');
    return `<section class="card acx-split"><div class="card-head"><h3>${esc(title)}</h3></div><div class="acx-split-body"><div class="acx-donut" style="background:conic-gradient(${stops})" role="img" aria-label="${esc(title)}"><span><b>${money(t)}</b><small>au total</small></span></div>
      <ul class="acx-legend">${list.map(([c, v], i) => `<li><i style="background:${PALETTE[i % PALETTE.length]}"></i><span class="acx-lg-name"><b>${esc(c)}</b> ${esc(NAME[c] || '')}</span><span class="acx-lg-val">${money(v)}<em>${Math.round(v / t * 100)} %</em></span></li>`).join('')}</ul></div></section>`; };
  // Liste déroulante groupée par compte à deux chiffres (les comptes à deux chiffres servent de titres, on ne saisit pas dessus)
  const accOptions = (accs, v, filter) => { const list = (accs || []).filter(a => a.code.length > 2 && (a.is_active || a.code === v) && (!filter || filter(a.code))); const head = Object.fromEntries((accs || []).filter(a => a.code.length === 2).map(a => [a.code, a.name]));
    const groups = {}; list.forEach(a => (groups[a.code.slice(0, 2)] = groups[a.code.slice(0, 2)] || []).push(a));
    return Object.keys(groups).sort().map(g => `<optgroup label="${g}, ${esc(head[g] || '')}">${groups[g].map(a => `<option value="${a.code}" ${a.code === v ? 'selected' : ''}>${a.code}, ${esc(a.name)}</option>`).join('')}</optgroup>`).join(''); };

  EXT.pages.accounting = {
    title: 'Comptabilité',
    async render(host, app, st = { tab: 'journal', p: 'month', from: null, to: null, acc: '' }) {
      const P = periods(); const cur = P.find(x => x[0] === st.p) || P[0]; const from = st.from || cur[2], to = st.to || cur[3];
      host.innerHTML = '<div class="acx">' + X.head('Comptabilité', 'Écritures calculées automatiquement à partir de vos ventes, encaissements, dépenses, achats, paie et caisse (plan comptable SYSCOHADA révisé). À transmettre à votre comptable.',
        `<select class="ext-month" id="acP" aria-label="Période">${P.map(p => `<option value="${p[0]}" ${p[0] === st.p && !st.from ? 'selected' : ''}>${p[1]}</option>`).join('')}<option value="custom" ${st.from ? 'selected' : ''}>Autre période…</option></select>
         <span class="v48-dates" ${st.from ? '' : 'hidden'}><input class="ext-month" type="date" id="acFrom" value="${from}" aria-label="Du"><input class="ext-month" type="date" id="acTo" value="${to}" aria-label="Au"></span>`)
        + `<div class="v48-tabs" role="tablist">${[['journal', 'Journal'], ['ledger', 'Grand livre'], ['balance', 'Balance'], ['result', 'Résultat et bilan'], ['vat', 'TVA'], ['entries', 'Écritures manuelles'], ['settings', 'Réglages']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" class="${k === st.tab ? 'on' : ''}" aria-selected="${k === st.tab}">${l}</button>`).join('')}</div><div id="acBody"></div></div>`;
      const go = patch => EXT.pages.accounting.render(host, app, { ...st, ...patch });
      host.querySelector('#acP').onchange = e => e.target.value === 'custom' ? go({ p: 'custom', from, to }) : go({ p: e.target.value, from: null, to: null });
      host.querySelectorAll('#acFrom,#acTo').forEach(i => i.onchange = () => go({ from: host.querySelector('#acFrom').value, to: host.querySelector('#acTo').value }));
      host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => go({ tab: b.dataset.tab }));
      const body = host.querySelector('#acBody'); X.loading(body);
      const [{ data: accs }, cs] = await Promise.all([app.sb.from('accounting_accounts').select('*').order('code'), app.sb.from('company_settings').select('*').order('created_at').limit(1).maybeSingle()]);
      const NAME = Object.fromEntries((accs || []).map(a => [a.code, a.name])); const company = cs.data || {};
      const period = `du ${fdate(from)} au ${fdate(to)}`;
      if (['journal', 'ledger', 'balance', 'result'].includes(st.tab)) {
        // V68 : le bilan part du 1er janvier de l'exercice (écritures « À nouveau » comprises) ; sur une période à cheval sur deux exercices, tout l'historique est repris.
        const exStart = to.slice(0, 4) + '-01-01'; const byExercice = st.tab === 'result' && from >= exStart;
        const { data: rows, error } = await app.sb.rpc('get_accounting_journal', { p_from: st.tab === 'result' ? (byExercice ? exStart : null) : from, p_to: to });
        if (error) return X.errorPanel(body, error);
        const inPeriod = (rows || []).filter(r => r.entry_date >= from && r.entry_date <= to);
        const D = inPeriod.reduce((n, r) => n + Number(r.debit), 0), C = inPeriod.reduce((n, r) => n + Number(r.credit), 0);
        if (st.tab === 'journal') {
          body.innerHTML = X.kpis([['fa-book', 'Lignes d’écriture', num(inPeriod.length), period, 'k-blue'], ['fa-arrow-down', 'Total débit', money(D), '', 'k-green'], ['fa-arrow-up', 'Total crédit', money(C), Math.abs(D - C) < 1 ? 'équilibré' : 'écart ' + money(D - C), Math.abs(D - C) < 1 ? 'k-green' : 'k-pink']])
            + `<div class="ext-inline v48-actions"><button type="button" class="btn light" id="acCsv"><i class="fa-solid fa-file-csv"></i> Export pour le comptable (CSV)</button><button type="button" class="btn light" id="acPdf"><i class="fa-solid fa-print"></i> Imprimer / PDF</button></div>`
            + X.table(['', 'Date', 'Journal', 'Pièce', 'Compte', 'Libellé', 'Débit', 'Crédit'], (() => { let m = ''; const out = []; inPeriod.slice(0, 800).forEach(r => { const k = String(r.entry_date).slice(0, 7);
              if (k !== m) { m = k; out.push(`<tr class="grp-row acx-grp"><td colspan="8">${esc(monthLabel(k + '-01'))}</td></tr>`); }
              out.push(`<tr class="acx-row"><td class="acx-ico">${av(r.account)}</td><td data-label="Date" class="acx-date">${fdate(r.entry_date)}</td><td data-label="Journal" class="acx-jr">${tag(r.journal)}</td><td data-label="Pièce" class="acx-pc">${esc(r.piece)}</td><td data-label="Compte" class="acx-acc"><b>${esc(r.account)}</b> <small class="muted">${esc(NAME[r.account] || '')}</small></td><td data-role="title" data-label="Libellé">${esc(r.label)}</td><td data-label="Débit" class="num acx-d">${Number(r.debit) ? fmt(r.debit) : ''}</td><td data-label="Crédit" class="num acx-c">${Number(r.credit) ? fmt(r.credit) : ''}</td></tr>`); });
              if (inPeriod.length) out.push(`<tr class="v48-total acx-foot"><td colspan="6"><b>Total de la période</b></td><td class="num" data-label="Débit"><b>${fmt(D)}</b></td><td class="num" data-label="Crédit"><b>${fmt(C)}</b></td></tr>`); return out; })())
            + (inPeriod.length > 800 ? '<p class="muted small">Affichage limité aux 800 premières lignes : l’export contient tout.</p>' : '');
          body.querySelector('#acCsv').onclick = () => download(`journal-${from}-${to}.csv`, [['Date', 'Journal', 'Pièce', 'Compte', 'Intitulé du compte', 'Libellé', 'Débit', 'Crédit'], ...inPeriod.map(r => [r.entry_date.split('-').reverse().join('/'), r.journal, r.piece, r.account, NAME[r.account] || '', r.label, String(r.debit).replace('.', ','), String(r.credit).replace('.', ',')])]);
          body.querySelector('#acPdf').onclick = () => X.printDoc({ title: 'Journal ' + period, kicker: 'Journal comptable', subtitle: period, wide: true, sections: [{ title: inPeriod.length + ' ligne(s)', table: { head: ['Date', 'Jnl', 'Pièce', 'Compte', 'Libellé', 'Débit', 'Crédit'], align: ['', '', '', '', '', 'r', 'r'], rows: inPeriod.map(r => [fdate(r.entry_date), r.journal, r.piece, r.account, r.label, Number(r.debit) ? fmt(r.debit) : '', Number(r.credit) ? fmt(r.credit) : '']) } }], totals: [['Total débit', money(D)], ['Total crédit', money(C)]] });
        } else if (st.tab === 'ledger') {
          const codes = [...new Set(inPeriod.map(r => r.account))].sort(); const sel = st.acc && codes.includes(st.acc) ? st.acc : '';
          const show = sel ? [sel] : codes;
          body.innerHTML = `<div class="ext-inline"><label class="field">Compte<select id="acAcc"><option value="">Tous les comptes</option>${codes.map(c => `<option value="${c}" ${c === sel ? 'selected' : ''}>${c}, ${esc(NAME[c] || '')}</option>`).join('')}</select></label></div>`
            + show.map(c => { let bal = 0; const lines = inPeriod.filter(r => r.account === c); return `<section class="card"><div class="card-head"><h3 class="acx-h">${av(c)}<span>${c}, ${esc(NAME[c] || 'Compte ' + c)}</span></h3><span>${lines.length} ligne(s)</span></div>`
              + X.table(['Date', 'Pièce', 'Libellé', 'Débit', 'Crédit', 'Solde'], lines.map(r => { bal += Number(r.debit) - Number(r.credit); return `<tr><td data-label="Date">${fdate(r.entry_date)}</td><td data-label="Pièce">${esc(r.piece)}</td><td data-role="title">${esc(r.label)}</td><td class="num" data-label="Débit">${Number(r.debit) ? fmt(r.debit) : ''}</td><td class="num" data-label="Crédit">${Number(r.credit) ? fmt(r.credit) : ''}</td><td class="num" data-label="Solde"><b>${fmt(bal)}</b></td></tr>`; })) + '</section>'; }).join('');
          body.querySelector('#acAcc').onchange = e => go({ acc: e.target.value });
        } else if (st.tab === 'balance') {
          const by = {}; inPeriod.forEach(r => { const b = by[r.account] = by[r.account] || { d: 0, c: 0 }; b.d += Number(r.debit); b.c += Number(r.credit); });
          const list = Object.entries(by).sort(([a], [b]) => a.localeCompare(b));
          body.innerHTML = `<div class="ext-inline v48-actions"><button type="button" class="btn light" id="acCsv"><i class="fa-solid fa-file-csv"></i> Export CSV</button><button type="button" class="btn light" id="acPdf"><i class="fa-solid fa-print"></i> Imprimer / PDF</button></div>`
            + X.table(['Compte', 'Intitulé', 'Débit', 'Crédit', 'Solde débiteur', 'Solde créditeur'], list.map(([c, b]) => `<tr><td data-label="Compte"><span class="acx-acc">${av(c)}<b>${c}</b></span></td><td data-role="title">${esc(NAME[c] || '')}</td><td class="num" data-label="Débit">${fmt(b.d)}</td><td class="num" data-label="Crédit">${fmt(b.c)}</td><td class="num" data-label="Solde débiteur">${b.d > b.c ? fmt(b.d - b.c) : ''}</td><td class="num" data-label="Solde créditeur">${b.c > b.d ? fmt(b.c - b.d) : ''}</td></tr>`).concat([`<tr class="v48-total"><td colspan="2"><b>Total</b></td><td class="num"><b>${fmt(D)}</b></td><td class="num"><b>${fmt(C)}</b></td><td></td><td></td></tr>`]));
          const rowsOut = list.map(([c, b]) => [c, NAME[c] || '', fmt(b.d), fmt(b.c), b.d > b.c ? fmt(b.d - b.c) : '', b.c > b.d ? fmt(b.c - b.d) : '']);
          body.querySelector('#acCsv').onclick = () => download(`balance-${from}-${to}.csv`, [['Compte', 'Intitulé', 'Débit', 'Crédit', 'Solde débiteur', 'Solde créditeur'], ...rowsOut]);
          body.querySelector('#acPdf').onclick = () => X.printDoc({ title: 'Balance ' + period, kicker: 'Balance des comptes', subtitle: period, wide: true, sections: [{ title: list.length + ' compte(s)', table: { head: ['Compte', 'Intitulé', 'Débit', 'Crédit', 'Solde D', 'Solde C'], align: ['', '', 'r', 'r', 'r', 'r'], rows: rowsOut } }] });
        } else {
          const all = rows || []; const sum = (f, cls) => f.filter(r => cls.includes(classOf(r.account))).reduce((n, r) => n + Number(r.credit) - Number(r.debit), 0);
          const res = inPeriod; const prod = {}, chg = {};
          res.forEach(r => { const k = classOf(r.account); if (k === 7) prod[r.account] = (prod[r.account] || 0) + Number(r.credit) - Number(r.debit); if (k === 6) chg[r.account] = (chg[r.account] || 0) + Number(r.debit) - Number(r.credit); });
          const TP = Object.values(prod).reduce((a, b) => a + b, 0), TC = Object.values(chg).reduce((a, b) => a + b, 0), R = TP - TC;
          const bal = {}; all.forEach(r => { bal[r.account] = (bal[r.account] || 0) + Number(r.debit) - Number(r.credit); });
          const resultAll = -sum(all, [6, 7]);
          const actif = [], passif = []; Object.entries(bal).sort(([a], [b]) => a.localeCompare(b)).forEach(([c, v]) => { const k = classOf(c); if (k >= 6 || Math.abs(v) < 1) return; if (k === 1) passif.push([c, -v]); else if (k === 2 || k === 3 || k === 5) (v >= 0 ? actif.push([c, v]) : passif.push([c, -v])); else (v >= 0 ? actif.push([c, v]) : passif.push([c, -v])); });
          passif.push(['RES', -resultAll]);
          const TA = actif.reduce((n, x) => n + x[1], 0), TPa = passif.reduce((n, x) => n + x[1], 0);
          const line = (c, v) => `<div class="m-row">${av(c === 'RES' ? '13' : c)}<span class="m-txt"><b>${c === 'RES' ? (byExercice ? 'Résultat de l’exercice' : 'Résultat cumulé') : c + ', ' + esc(NAME[c] || '')}</b></span><b>${money(v)}</b></div>`;
          body.innerHTML = X.kpis([['fa-arrow-trend-up', 'Produits', money(TP), period, 'k-green'], ['fa-arrow-trend-down', 'Charges', money(TC), period, 'k-amber'], ['fa-scale-balanced', R >= 0 ? 'Bénéfice' : 'Perte', money(Math.abs(R)), 'résultat comptable de la période', R >= 0 ? 'k-green' : 'k-pink']])
            + donut('Répartition des charges, ' + period, Object.entries(chg), NAME)
            + `<div class="ext-cards"><section class="card"><div class="card-head"><h3>Compte de résultat, ${esc(period)}</h3></div><h4 class="v48-sub">Produits</h4>${Object.entries(prod).map(([c, v]) => line(c, v)).join('') || '<p class="muted">Aucune donnée</p>'}<h4 class="v48-sub">Charges</h4>${Object.entries(chg).map(([c, v]) => line(c, v)).join('') || '<p class="muted">Aucune donnée</p>'}<div class="m-row v48-total"><span class="m-txt"><b>Résultat</b></span><b>${money(R)}</b></div></section>
              <section class="card"><div class="card-head"><h3>Bilan simplifié au ${fdate(to)}</h3></div><h4 class="v48-sub">Actif</h4>${actif.map(([c, v]) => line(c, v)).join('') || '<p class="muted">Aucune donnée</p>'}<div class="m-row v48-total"><span class="m-txt"><b>Total actif</b></span><b>${money(TA)}</b></div>
              <h4 class="v48-sub">Passif</h4>${passif.map(([c, v]) => line(c, v)).join('')}<div class="m-row v48-total"><span class="m-txt"><b>Total passif</b></span><b>${money(TPa)}</b></div>
              <p class="muted small">Bilan indicatif : il ne contient que ce qui est saisi dans l’application (ajoutez vos immobilisations, emprunts et capital en écritures manuelles). Les stocks ne sont pas valorisés ici.</p></section></div>
              <div class="ext-inline v48-actions"><button type="button" class="btn light" id="acPdf"><i class="fa-solid fa-print"></i> Imprimer / PDF</button></div>`;
          body.querySelector('#acPdf').onclick = () => X.printDoc({ title: 'Résultat ' + period, kicker: 'Compte de résultat et bilan simplifiés', subtitle: period, sections: [
            { title: 'Produits', table: { head: ['Compte', 'Montant'], align: ['', 'r'], rows: Object.entries(prod).map(([c, v]) => [c + ', ' + (NAME[c] || ''), money(v)]) } },
            { title: 'Charges', table: { head: ['Compte', 'Montant'], align: ['', 'r'], rows: Object.entries(chg).map(([c, v]) => [c + ', ' + (NAME[c] || ''), money(v)]) } },
            { title: 'Bilan : actif', table: { head: ['Compte', 'Montant'], align: ['', 'r'], rows: actif.map(([c, v]) => [c + ', ' + (NAME[c] || ''), money(v)]) } },
            { title: 'Bilan : passif', table: { head: ['Compte', 'Montant'], align: ['', 'r'], rows: passif.map(([c, v]) => [c === 'RES' ? (byExercice ? 'Résultat de l’exercice' : 'Résultat cumulé') : c + ', ' + (NAME[c] || ''), money(v)]) } }],
            pill: (R >= 0 ? 'Bénéfice, ' : 'Perte, ') + money(Math.abs(R)) });
        }
        return;
      }
      if (st.tab === 'vat') {
        const months = []; for (let d = new Date(from); d <= new Date(to); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push([iso(new Date(d.getFullYear(), d.getMonth(), 1)) < from ? from : iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) > to ? to : iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))]);
        const res = await Promise.all(months.map(([a, b]) => app.sb.rpc('get_vat_summary', { p_from: a, p_to: b })));
        const err = res.find(r => r.error); if (err) return X.errorPanel(body, err.error);
        body.innerHTML = (company.vat_registered ? `<p class="ext-alert info"><i class="fa-solid fa-circle-info"></i><span><b>TVA ${num(company.vat_rate)} %${Number(company.vat_extra_rate) ? ' + centimes additionnels ' + num(company.vat_extra_rate) + ' %' : ''}</b><small>Calculée sur vos prix (considérés TTC). TVA déductible : saisissez-la dans chaque dépense (champ « Dont TVA récupérable »).</small></span></p>`
            : `<p class="ext-alert warn"><i class="fa-solid fa-triangle-exclamation"></i><span><b>Entreprise non assujettie à la TVA</b><small>Si vous êtes assujettie, activez la TVA dans l’onglet Réglages (taux à confirmer avec votre comptable).</small></span></p>`)
          + X.table(['Mois', 'Ventes HT', 'TVA collectée', 'TVA déductible', 'TVA à reverser'], res.map((r, i) => `<tr><td data-role="title">${new Date(months[i][0]).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</td><td class="num" data-label="Ventes HT">${money(r.data.sales_ht)}</td><td class="num" data-label="Collectée">${money(r.data.collected)}</td><td class="num" data-label="Déductible">${money(r.data.deductible)}</td><td class="num" data-label="À reverser"><b>${money(r.data.due)}</b></td></tr>`));
        return;
      }
      if (st.tab === 'entries') {
        const { data: list, error } = await app.sb.from('accounting_entries').select('*').gte('entry_date', from).lte('entry_date', to).order('entry_date', { ascending: false });
        if (error) return X.errorPanel(body, error);
        body.innerHTML = `<div class="ext-inline v48-actions"><button type="button" class="btn primary" id="acNew"><i class="fa-solid fa-plus"></i> Nouvelle écriture</button></div>
          <p class="muted small">Pour ce que l’application ne connaît pas : capital, emprunt, achat de matériel (immobilisation), régularisations demandées par le comptable.</p>`
          + X.table(['Date', 'Journal', 'Libellé', 'Lignes', ''], (list || []).map(e => `<tr><td data-label="Date">${fdate(e.entry_date)}</td><td data-label="Journal">${esc(e.journal)}</td><td data-role="title">${esc(e.label)}</td><td data-label="Lignes">${e.lines.map(l => `${esc(l.account)} ${Number(l.debit) ? 'D ' + fmt(l.debit) : 'C ' + fmt(l.credit)}`).join(', ')}</td><td><button type="button" class="icon-action" data-del="${e.id}" aria-label="Supprimer"><i class="fa-solid fa-trash"></i></button></td></tr>`));
        body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Supprimer cette écriture ?')) return; const { error: e } = await app.sb.from('accounting_entries').delete().eq('id', b.dataset.del); if (e) return app.toast(X.explain(e), true); go({}); });
        body.querySelector('#acNew').onclick = () => {
          const usable = (accs || []).filter(a => a.is_active && a.code.length > 2); const known = new Set(usable.map(a => a.code));
          const dl = `<datalist id="acDl">${usable.map(a => `<option value="${a.code}">${a.code}, ${esc(a.name)}</option>`).join('')}</datalist>`;
          const lineHtml = () => `<div class="v48-line"><input data-a list="acDl" inputmode="numeric" autocomplete="off" placeholder="Compte (numéro ou intitulé)" aria-label="Compte"><input data-d type="number" min="0" step="1" placeholder="Débit" aria-label="Débit"><input data-c type="number" min="0" step="1" placeholder="Crédit" aria-label="Crédit"></div>`;
          const m = X.modal('Écriture manuelle', `<div class="form-grid"><label class="field">Date<input name="d" type="date" value="${today()}" required></label><label class="field">Journal<select name="j">${Object.entries(JOURNALS).map(([k, v]) => `<option value="${k}" ${k === 'OD' ? 'selected' : ''}>${k}, ${v}</option>`).join('')}</select></label><label class="field full-span">Libellé<input name="l" required maxlength="200" placeholder="Ex. Achat d’un congélateur"></label></div>
            ${dl}<div id="acLines">${lineHtml()}${lineHtml()}</div><button type="button" class="btn light sm" id="acAdd"><i class="fa-solid fa-plus"></i> Ligne</button><p id="acBal" class="muted"></p>`,
            '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true, wide: true });
          const check = () => { let d = 0, c = 0; m.el.querySelectorAll('.v48-line').forEach(r => { d += Number(r.querySelector('[data-d]').value || 0); c += Number(r.querySelector('[data-c]').value || 0); }); m.el.querySelector('#acBal').textContent = `Débit ${fmt(d)}, Crédit ${fmt(c)}${Math.abs(d - c) < 0.5 && d > 0 ? ', équilibrée' : ', doit être équilibrée'}`; return Math.abs(d - c) < 0.5 && d > 0; };
          m.el.addEventListener('input', check); m.el.querySelector('#acAdd').onclick = () => { m.el.querySelector('#acLines').insertAdjacentHTML('beforeend', lineHtml()); };
          m.el.onsubmit = async e => { e.preventDefault(); if (!check()) return app.toast('L’écriture doit être équilibrée (débit = crédit).', true);
            const codeOf = r => (String(r.querySelector('[data-a]').value).match(/^\s*(\d{3,8})/) || [])[1] || '';
            const bad = [...m.el.querySelectorAll('.v48-line')].filter(r => (Number(r.querySelector('[data-d]').value || 0) || Number(r.querySelector('[data-c]').value || 0)) && !known.has(codeOf(r)));
            if (bad.length) { bad[0].querySelector('[data-a]').focus(); return app.toast('Choisissez un compte du plan comptable pour chaque ligne.', true); }
            const lines = [...m.el.querySelectorAll('.v48-line')].map(r => ({ account: codeOf(r), debit: Number(r.querySelector('[data-d]').value || 0), credit: Number(r.querySelector('[data-c]').value || 0) })).filter(l => l.debit || l.credit);
            const f = m.el.elements; const { error: er } = await app.sb.from('accounting_entries').insert({ entry_date: f.d.value, journal: f.j.value, label: f.l.value.trim(), lines }); if (er) return app.toast(X.explain(er), true);
            m.close(); app.toast('Écriture enregistrée.'); go({}); };
        };
        return;
      }
      // Réglages
      const [{ data: cash }, { data: cats }] = await Promise.all([app.sb.from('cash_accounts').select('id,name,account_type,ledger_code').order('name'), app.sb.from('expense_categories').select('id,name,ledger_code').order('sort_order')]);
      const sel = (v, filter) => `<option value="">Choisir</option>${accOptions(accs, v, filter)}`;
      const official = (accs || []).filter(a => a.official).length, perso = (accs || []).length - official;
      body.innerHTML = `<p class="ext-alert warn"><i class="fa-solid fa-user-tie"></i><span><b>À valider avec votre comptable</b><small>Plan comptable SYSCOHADA révisé (Acte uniforme relatif au droit comptable, applicable depuis le 1er janvier 2018). Correspondances et taux de TVA pré-remplis : votre comptable peut les ajuster ici.</small></span></p>
        <section class="card"><div class="card-head"><h3><i class="fa-solid fa-landmark"></i> Identité fiscale et TVA</h3></div><form id="acTax" class="form-grid">
          <label class="field">NIU<input name="tax_id" value="${esc(company.tax_id || '')}" maxlength="40"></label><label class="field">RCCM<input name="rccm" value="${esc(company.rccm || '')}" maxlength="60"></label>
          <label class="field"><span><input type="checkbox" name="vat_registered" ${company.vat_registered ? 'checked' : ''}> Entreprise assujettie à la TVA</span></label>
          <label class="field">Taux de TVA (%)<input name="vat_rate" type="number" step="0.01" min="0" max="50" value="${company.vat_rate ?? 18}"></label>
          <label class="field">Centimes additionnels (% de la TVA)<input name="vat_extra_rate" type="number" step="0.01" min="0" max="50" value="${company.vat_extra_rate ?? 5}"></label>
          <label class="field">Forme juridique<input name="legal_form" value="${esc(company.legal_form || '')}" maxlength="80" placeholder="Ex. : entreprise individuelle, SARL"></label><label class="field">Capital social<input name="share_capital" value="${esc(company.share_capital || '')}" maxlength="60" placeholder="Si société"></label>
          <label class="field">Directeur de la publication du site<input name="publication_director" value="${esc(company.publication_director || '')}" maxlength="120"></label>
          <label class="field full-span">Mentions légales en bas de facture<textarea name="legal_mentions" rows="2">${esc(company.legal_mentions || '')}</textarea></label>
          <p class="hint full-span">NIU, RCCM, forme juridique, capital et directeur de la publication sont aussi affichés sur la page publique « Mentions légales » du site.</p>
          <div class="field"><button class="btn primary" type="submit">Enregistrer</button></div></form></section>
        <div class="ext-cards"><section class="card"><div class="card-head"><h3>Comptes de trésorerie</h3></div>${(cash || []).map(c => `<label class="field">${esc(c.name)}<select data-cash="${c.id}">${sel(c.ledger_code, x => x.startsWith('5'))}</select></label>`).join('')}</section>
          <section class="card"><div class="card-head"><h3>Catégories de dépenses</h3></div>${(cats || []).map(c => `<label class="field">${esc(c.name)}<select data-cat="${c.id}">${sel(c.ledger_code, x => x.startsWith('6'))}</select></label>`).join('')}</section></div>
        <section class="card v84-plan"><div class="card-head"><h3>Plan comptable SYSCOHADA révisé</h3><button type="button" class="btn light sm" id="acAccAdd"><i class="fa-solid fa-plus"></i> Compte</button></div>
          <p class="muted small">${num(official)} comptes officiels${perso ? ', ' + num(perso) + ' compte' + (perso > 1 ? 's' : '') + ' ajouté' + (perso > 1 ? 's' : '') + ' par vous' : ''}. Comptes en vigueur en République du Congo et dans les 17 États de l’OHADA.</p>
          <label class="field v84-search acx-in"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" id="acPlanQ" aria-label="Rechercher un compte" placeholder="Rechercher un numéro ou un intitulé, par exemple 5711 ou caisse" autocomplete="off"></label>
          <div id="acPlan">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => { const l = (accs || []).filter(a => classOf(a.code) === k); return `<details class="v84-class" data-k="${k}"><summary>${av(String(k))}<span class="acx-sum"><b>Classe ${k}</b><small>${esc(CLASSES[k])}</small></span><span class="acx-count">${num(l.length)}</span></summary><div class="v84-list">${l.map(a => `<div class="v84-acc lv${Math.min(a.code.length, 5)}" data-q="${esc(norm(a.code + ' ' + a.name))}"><b>${a.code}</b><span>${esc(a.name)}</span>${a.official ? '' : '<em>ajouté</em>'}</div>`).join('')}</div></details>`; }).join('')}</div>
          <p class="muted small" id="acPlanNone" hidden>Aucun compte ne correspond.</p></section>`;
      const planQ = body.querySelector('#acPlanQ'); planQ.oninput = () => { const t = norm(planQ.value.trim()); let any = 0;
        body.querySelectorAll('.v84-class').forEach(d => { let n = 0; d.querySelectorAll('.v84-acc').forEach(r => { const ok = !t || r.dataset.q.includes(t); r.hidden = !ok; if (ok) n++; }); d.hidden = t && !n; if (t) d.open = !!n; any += n; });
        body.querySelector('#acPlanNone').hidden = !t || any > 0; };
      body.querySelector('#acTax').onsubmit = async e => { e.preventDefault(); const f = e.target.elements;
        const { error: er } = await app.sb.from('company_settings').update({ tax_id: f.tax_id.value.trim() || null, rccm: f.rccm.value.trim() || null, legal_form: f.legal_form.value.trim() || null, share_capital: f.share_capital.value.trim() || null, publication_director: f.publication_director.value.trim() || null, vat_registered: f.vat_registered.checked, vat_rate: Number(f.vat_rate.value || 0), vat_extra_rate: Number(f.vat_extra_rate.value || 0), legal_mentions: f.legal_mentions.value.trim() || null, updated_at: new Date().toISOString() }).eq('id', company.id);
        if (er) return app.toast(X.explain(er), true); app.toast('Identité fiscale enregistrée : elle apparaît sur vos factures.'); };
      body.querySelectorAll('[data-cash]').forEach(s => s.onchange = async () => { const { error: er } = await app.sb.from('cash_accounts').update({ ledger_code: s.value || null }).eq('id', s.dataset.cash); app.toast(er ? X.explain(er) : 'Correspondance enregistrée.', !!er); });
      body.querySelectorAll('[data-cat]').forEach(s => s.onchange = async () => { const { error: er } = await app.sb.from('expense_categories').update({ ledger_code: s.value || null }).eq('id', s.dataset.cat); app.toast(er ? X.explain(er) : 'Correspondance enregistrée.', !!er); });
      body.querySelector('#acAccAdd').onclick = () => { const m = X.modal('Nouveau compte', '<div class="form-grid"><label class="field">Numéro<input name="c" required pattern="[1-9][0-9]{1,7}" placeholder="Ex. 6241"></label><label class="field full-span">Intitulé<input name="n" required maxlength="120"></label></div>', '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Ajouter</button>', { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const { error: er } = await app.sb.from('accounting_accounts').insert({ code: m.el.elements.c.value.trim(), name: m.el.elements.n.value.trim() }); if (er) return app.toast(X.explain(er), true); m.close(); go({}); }; };
    }
  };

  /* ---------- Rapprochement des relevés ---------- */
  const parseAmount = v => { let s = String(v ?? '').replace(/[\s  ]/g, '').replace(/FCFA|XAF/gi, ''); if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); const n = Number(s); return Number.isFinite(n) ? n : NaN; };
  const parseDate = v => { const s = String(v || '').trim(); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; } return null; };
  function parseCsv(text) {
    const first = text.split(/\r?\n/)[0] || ''; const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : (first.includes('\t') ? '\t' : ',');
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) { const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); if (row.some(x => x.trim())) rows.push(row); row = []; cur = ''; } else cur += ch; }
    row.push(cur); if (row.some(x => x.trim())) rows.push(row); return rows;
  }

  EXT.pages.reconciliation = {
    title: 'Rapprochement des relevés',
    async render(host, app, st = { acc: null, filter: 'unmatched' }) {
      X.loading(host);
      const { data: accounts, error } = await app.sb.from('cash_accounts').select('id,name,account_type,current_balance').eq('is_active', true).order('name');
      if (error) return X.errorPanel(host, error);
      const acc = (accounts || []).find(a => a.id === st.acc) || (accounts || []).find(a => a.account_type !== 'cash') || accounts?.[0];
      if (!acc) { host.innerHTML = X.head('Rapprochement des relevés', 'Aucun compte actif.'); return; }
      const { data: lines, error: e2 } = await app.sb.from('bank_statement_lines').select('*').eq('cash_account_id', acc.id).order('line_date', { ascending: false }).limit(2000);
      if (e2) return X.errorPanel(host, e2);
      const L = lines || []; const c = k => L.filter(l => l.status === k).length;
      const minD = L.length ? L.reduce((a, l) => l.line_date < a ? l.line_date : a, L[0].line_date) : null, maxD = L.length ? L.reduce((a, l) => l.line_date > a ? l.line_date : a, L[0].line_date) : null;
      let tx = []; if (minD) { const r = await app.sb.from('cash_transactions').select('id,transaction_date,direction,amount,description,source_type').eq('cash_account_id', acc.id).gte('transaction_date', minD).lte('transaction_date', maxD + 'T23:59:59').order('transaction_date'); tx = r.data || []; }
      const matchedTx = new Set(L.map(l => l.matched_transaction_id).filter(Boolean)); const orphan = tx.filter(t => !matchedTx.has(t.id));
      host.innerHTML = X.head('Rapprochement des relevés', 'Importez le relevé MTN MoMo, Airtel Money ou bancaire (fichier CSV) : chaque ligne est pointée avec les mouvements de l’application. Les écarts sautent aux yeux.',
          `<select class="ext-month" id="rcAcc" aria-label="Compte">${accounts.map(a => `<option value="${a.id}" ${a.id === acc.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select><button type="button" class="btn primary" id="rcImport"><i class="fa-solid fa-file-import"></i> Importer un relevé</button><input type="file" id="rcFile" accept=".csv,text/csv,text/plain" hidden>`)
        + X.kpis([['fa-list', 'Lignes du relevé', num(L.length), minD ? `du ${fdate(minD)} au ${fdate(maxD)}` : 'aucun relevé importé', 'k-blue'], ['fa-check', 'Pointées', num(c('matched')), 'retrouvées dans l’application', 'k-green'],
          ['fa-triangle-exclamation', 'À vérifier', num(c('unmatched')), 'sur le relevé mais pas dans l’application', c('unmatched') ? 'k-pink' : 'k-green'], ['fa-ghost', 'Absents du relevé', num(orphan.length), 'dans l’application mais pas sur le relevé', orphan.length ? 'k-amber' : 'k-green']])
        + `<div class="ext-inline v48-actions"><button type="button" class="btn light" id="rcAuto"><i class="fa-solid fa-wand-magic-sparkles"></i> Pointage automatique</button><div class="v48-tabs inline">${[['unmatched', 'À vérifier'], ['matched', 'Pointées'], ['ignored', 'Ignorées'], ['orphan', 'Absents du relevé']].map(([k, l]) => `<button type="button" data-f="${k}" class="${k === st.filter ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="rcList"></div>`;
      const go = patch => EXT.pages.reconciliation.render(host, app, { ...st, acc: acc.id, ...patch });
      host.querySelector('#rcAcc').onchange = e => go({ acc: e.target.value });
      host.querySelectorAll('[data-f]').forEach(b => b.onclick = () => go({ filter: b.dataset.f }));
      host.querySelector('#rcAuto').onclick = async () => { const { data, error: er } = await app.sb.rpc('auto_match_statement', { p_account: acc.id }); if (er) return app.toast(X.explain(er), true); app.toast(`${data} ligne(s) pointée(s) automatiquement.`); go({}); };
      const list = host.querySelector('#rcList');
      if (st.filter === 'orphan') list.innerHTML = X.table(['Date', 'Libellé', 'Montant'], orphan.map(t => `<tr><td data-label="Date">${fdate(t.transaction_date)}</td><td data-role="title">${esc(t.description || t.source_type)}</td><td class="num" data-label="Montant">${t.direction === 'in' ? '+' : '−'} ${money(t.amount)}</td></tr>`), 'Tous les mouvements de la période figurent sur le relevé.');
      else list.innerHTML = X.table(['Date', 'Référence', 'Libellé', 'Montant', ''], L.filter(l => l.status === st.filter).map(l => `<tr data-id="${l.id}"><td data-label="Date">${fdate(l.line_date)}</td><td data-label="Référence">${esc(l.reference || '')}</td><td data-role="title">${esc(l.description || '')}</td><td class="num" data-label="Montant"><b>${l.amount > 0 ? '+' : '−'} ${money(Math.abs(l.amount))}</b></td><td>${l.status === 'unmatched' ? '<button type="button" class="btn light sm" data-pick>Pointer</button> <button type="button" class="btn light sm" data-ign>Ignorer</button>' : '<button type="button" class="btn light sm" data-undo>Annuler</button>'}</td></tr>`), 'Rien ici.');
      list.querySelectorAll('[data-ign]').forEach(b => b.onclick = async () => { const { error: er } = await app.sb.rpc('match_statement_line', { p_line: b.closest('tr').dataset.id, p_transaction: null, p_ignore: true }); if (er) return app.toast(X.explain(er), true); go({}); });
      list.querySelectorAll('[data-undo]').forEach(b => b.onclick = async () => { const { error: er } = await app.sb.rpc('match_statement_line', { p_line: b.closest('tr').dataset.id, p_transaction: null, p_ignore: false }); if (er) return app.toast(X.explain(er), true); go({}); });
      list.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
        const l = L.find(x => x.id === b.closest('tr').dataset.id); const dir = l.amount > 0 ? 'in' : 'out';
        const cands = orphan.filter(t => t.direction === dir).sort((a, b2) => Math.abs(Number(a.amount) - Math.abs(l.amount)) - Math.abs(Number(b2.amount) - Math.abs(l.amount))).slice(0, 15);
        const m = X.modal('Pointer la ligne du ' + fdate(l.line_date), `<p><b>${l.amount > 0 ? '+' : '−'} ${money(Math.abs(l.amount))}</b>, ${esc(l.description || l.reference || '')}</p>${cands.length ? cands.map(t => `<button type="button" class="m-row v48-pick" data-tx="${t.id}"><span class="m-txt"><b>${esc(t.description || t.source_type)}</b><small>${fdate(t.transaction_date)}</small></span><b>${money(t.amount)}</b></button>`).join('') : '<p class="muted">Aucun mouvement correspondant dans l’application : enregistrez l’opération (dépense, encaissement…) puis revenez pointer.</p>'}`);
        m.el.querySelectorAll('[data-tx]').forEach(x => x.onclick = async () => { const { error: er } = await app.sb.rpc('match_statement_line', { p_line: l.id, p_transaction: x.dataset.tx, p_ignore: false }); if (er) return app.toast(X.explain(er), true); m.close(); go({}); });
      });
      const file = host.querySelector('#rcFile'); host.querySelector('#rcImport').onclick = () => file.click();
      file.onchange = async () => {
        const f = file.files?.[0]; file.value = ''; if (!f) return; const rows = parseCsv(await f.text()); if (rows.length < 2) return app.toast('Fichier vide ou illisible : enregistrez le relevé au format CSV.', true);
        const head = rows[0].map(h => h.trim()); const guess = re => head.findIndex(h => re.test(h.toLowerCase()));
        const saved = (() => { try { return JSON.parse(localStorage.getItem('myra_rc_map_' + acc.id) || 'null'); } catch (_) { return null; } })();
        const g = saved && saved.head === head.join('|') ? saved : { date: guess(/date/), amount: guess(/montant|amount/), debit: guess(/d[ée]bit|sortie|retrait/), credit: guess(/cr[ée]dit|entr[ée]e|d[ée]p[oô]t/), ref: guess(/r[ée]f|id|transaction/), label: guess(/libell|descr|motif|d[ée]tail/) };
        const opt = (k, allowNone) => `${allowNone ? '<option value="-1">aucune</option>' : ''}${head.map((h, i) => `<option value="${i}" ${g[k] === i ? 'selected' : ''}>${esc(h || 'Colonne ' + (i + 1))}</option>`).join('')}`;
        const m = X.modal('Importer le relevé, ' + acc.name, `<p class="muted">${rows.length - 1} ligne(s) lue(s). Indiquez à quoi correspondent les colonnes :</p><div class="form-grid">
          <label class="field">Date<select name="date">${opt('date')}</select></label><label class="field">Montant (+/−)<select name="amount">${opt('amount', true)}</select></label>
          <label class="field">… ou colonne Débit (sorties)<select name="debit">${opt('debit', true)}</select></label><label class="field">… et colonne Crédit (entrées)<select name="credit">${opt('credit', true)}</select></label>
          <label class="field">Référence<select name="ref">${opt('ref', true)}</select></label><label class="field">Libellé<select name="label">${opt('label', true)}</select></label></div><p id="rcPrev" class="muted"></p>`,
          '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Importer</button>', { form: true, wide: true });
        const build = () => { const F = m.el.elements; const ix = k => Number(F[k].value); const out = [];
          rows.slice(1).forEach(r => { const d = parseDate(r[ix('date')]); let a = ix('amount') >= 0 ? parseAmount(r[ix('amount')]) : (parseAmount(r[ix('credit')]) || 0) - (parseAmount(r[ix('debit')]) || 0);
            if (!d || !Number.isFinite(a) || !a) return; out.push({ cash_account_id: acc.id, line_date: d, amount: Math.round(a * 100) / 100, reference: ix('ref') >= 0 ? String(r[ix('ref')] || '').trim().slice(0, 80) || null : null, description: ix('label') >= 0 ? String(r[ix('label')] || '').trim().slice(0, 200) || null : null }); });
          m.el.querySelector('#rcPrev').textContent = `${out.length} ligne(s) valide(s), entrées ${money(out.filter(x => x.amount > 0).reduce((n, x) => n + x.amount, 0))}, sorties ${money(-out.filter(x => x.amount < 0).reduce((n, x) => n + x.amount, 0))}`; return out; };
        m.el.addEventListener('change', build); build();
        m.el.onsubmit = async e => { e.preventDefault(); const out = build(); if (!out.length) return app.toast('Aucune ligne valide : vérifiez les colonnes Date et Montant.', true);
          const F = m.el.elements; try { localStorage.setItem('myra_rc_map_' + acc.id, JSON.stringify({ head: head.join('|'), date: Number(F.date.value), amount: Number(F.amount.value), debit: Number(F.debit.value), credit: Number(F.credit.value), ref: Number(F.ref.value), label: Number(F.label.value) })); } catch (_) {}
          let added = 0, dup = 0;
          for (let i = 0; i < out.length; i += 200) { const chunk = out.slice(i, i + 200); const { error: er } = await app.sb.from('bank_statement_lines').insert(chunk);
            if (!er) { added += chunk.length; continue; }
            for (const one of chunk) { const { error: e1 } = await app.sb.from('bank_statement_lines').insert(one); if (!e1) added++; else if (e1.code === '23505') dup++; else return app.toast(X.explain(e1), true); } }
          await app.sb.rpc('auto_match_statement', { p_account: acc.id });
          m.close(); app.toast(`${added} ligne(s) importée(s)${dup ? `, ${dup} déjà présente(s)` : ''}. Pointage automatique effectué.`); go({ filter: 'unmatched' }); };
      };
    }
  };
})();
