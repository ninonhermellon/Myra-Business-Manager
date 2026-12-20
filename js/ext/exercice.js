/* LSM Business Manager V68, exercice comptable OHADA (du 1er janvier au 31 décembre).
   Chaque 1er janvier à 00 h 01 (Brazzaville), la base clôture et verrouille l'exercice qui s'achève, puis ouvre le nouveau :
   les totaux repartent de zéro et le solde de chaque compte est reporté. Le bouton « Clôturer » ne sert que si la clôture de nuit a échoué. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, fdate } = X;
  const role = () => A()?.state?.profile?.role;
  const sign = n => (Number(n) < 0 ? '− ' : '') + money(Math.abs(Number(n || 0)));
  const ST = { open: ['En cours', 'on'], closing: ['En clôture', 'off'], closed: ['Clôturé', 'lock'] };
  const TYPE = { cash: 'Espèces', mobile_money: 'Mobile Money', bank: 'Banque', prepaid_card: 'Carte prépayée' };
  const day = y => `31/12/${y}`;

  X.menu('SUIVI FINANCIER', [['fiscal', 'Exercices comptables', 'fa-calendar-check']]);

  /* Lecture d'un exercice (année en cours si rien n'est précisé), partagée avec Trésorerie et Finances. */
  X.fiscalYear = async (app, year) => {
    const { data, error } = await app.sb.rpc('get_fiscal_year', year ? { p_year: year } : {});
    if (error) throw error;
    return data;
  };
  /* Première date encore modifiable : 1er janvier du plus ancien exercice non clôturé. */
  X.fiscalMinDate = fy => { const open = (fy?.years || []).filter(y => y.status !== 'closed').map(y => y.year); return open.length ? `${Math.min(...open)}-01-01` : ''; };

  /* Bandeau court pour la Trésorerie et les Finances. */
  X.fiscalStrip = fy => {
    if (!fy) return '';
    const prev = fy.year - 1; const closingPrev = (fy.years || []).find(y => y.year === prev && y.status === 'closing');
    return `<p class="ext-alert info fy-strip" role="note"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i><span><b>Exercice ${fy.year}, depuis le 1er janvier</b>`
      + `<small>Solde reporté de ${prev} : ${sign(fy.carried_total)}. Entrées ${money(fy.in_total)}, sorties ${money(fy.out_total)}.${closingPrev ? ` L’exercice ${prev} attend sa clôture définitive.` : ''}</small></span>`
      + `<button type="button" class="btn light sm" data-fy-open>Voir l’exercice</button></p>`;
  };
  document.addEventListener('click', e => { if (e.target.closest('[data-fy-open]')) A()?.navigate('fiscal'); });

  /* V91 : liste de contrôle avant la clôture. Lecture seule : chaque ligne dit ce qui manque et ouvre l'écran où le faire.
     Rien n'est modifié ici. */
  async function closingChecks(app, y, box) {
    if (!box) return;
    box.innerHTML = '<section class="card fy-checks"><p class="muted">Vérification des pièces de l’exercice…</p></section>';
    const from = `${y}-01-01`, to = `${y}-12-31`, sb = app.sb;
    const q = await Promise.all([
      sb.from('sales').select('sale_date').neq('status', 'cancelled').gte('sale_date', from).lte('sale_date', to + 'T23:59:59').order('sale_date', { ascending: false }).limit(1),
      sb.from('expenses').select('receipt_url').gte('expense_date', from).lte('expense_date', to).limit(5000),
      sb.from('sales').select('total,amount_paid,status').in('status', ['draft', 'confirmed', 'partially_paid']).gte('sale_date', from).lte('sale_date', to + 'T23:59:59'),
      sb.from('customer_orders').select('id', { count: 'exact', head: true }).not('status', 'in', '(delivered,cancelled,converted)'),
      sb.from('inventory_sessions').select('status,applied_at,created_at').order('created_at', { ascending: false }).limit(20)]);
    const failed = q.find(r => r.error);
    if (failed) { box.innerHTML = `<section class="card fy-checks"><p class="muted">La liste de contrôle n’a pas pu être lue : ${esc(X.explain(failed.error))}</p></section>`; return; }
    const [last, exp, open, orders, inv] = q.map(r => r), noReceipt = { count: (exp.data || []).filter(e => !String(e.receipt_url || '').trim()).length };
    const lastDay = last.data?.[0]?.sale_date, daysSince = lastDay ? Math.floor((Date.now() - new Date(lastDay).getTime()) / 864e5) : null;
    const due = (open.data || []).reduce((n, r) => n + Math.max(0, Number(r.total || 0) - Number(r.amount_paid || 0)), 0);
    const drafts = (open.data || []).filter(r => r.status === 'draft').length, unpaid = (open.data || []).length - drafts;
    const sess = inv.data || [], invOpen = sess.some(s => s.status === 'open'), invDec = sess.some(s => s.status === 'applied' && String(s.applied_at || '') >= `${y}-12-01`);
    const rows = [
      [daysSince != null && daysSince <= 7, 'Ventes saisies', lastDay ? `Dernière vente saisie le ${esc(fdate(lastDay))}${daysSince > 7 ? ' : saisissez les ventes faites depuis, s’il y en a.' : '.'}` : `Aucune vente saisie en ${y}.`, 'sales', 'Ventes'],
      [!noReceipt.count, 'Reçus des dépenses', noReceipt.count ? `${noReceipt.count} dépense${noReceipt.count > 1 ? 's' : ''} de ${y} sans photo du reçu : joignez les photos que vous avez.` : 'Toutes les dépenses ont leur reçu.', 'expenses', 'Dépenses'],
      [!unpaid && !drafts, 'Ventes soldées', unpaid || drafts ? [unpaid && `${unpaid} vente${unpaid > 1 ? 's' : ''} pas entièrement payée${unpaid > 1 ? 's' : ''} (${money(due)} à encaisser)`, drafts && `${drafts} vente${drafts > 1 ? 's' : ''} en brouillon`].filter(Boolean).join(', ') + '.' : 'Aucune vente en attente de paiement.', 'sales', 'Ventes'],
      [!orders.count, 'Commandes en cours', orders.count ? `${orders.count} commande${orders.count > 1 ? 's' : ''} ni livrée${orders.count > 1 ? 's' : ''} ni annulée${orders.count > 1 ? 's' : ''} : mettez-les à jour.` : 'Aucune commande en attente.', 'commandes', 'Commandes'],
      [invDec && !invOpen, 'Inventaire de fin d’année', invOpen ? 'Un inventaire est ouvert : terminez le comptage puis appliquez-le, ou annulez-le.' : invDec ? 'Inventaire de décembre appliqué.' : 'Comptez vos pots et appliquez un inventaire avant le 31 décembre.', 'inventory', 'Inventaire']];
    const todo = rows.filter(r => !r[0]).length;
    box.innerHTML = `<section class="card fy-checks"><div class="card-head"><h3><i class="fa-solid fa-list-check"></i> Avant la clôture du ${day(y)}</h3><span class="tm-state ${todo ? 'off' : 'on'}">${todo ? todo + ' à faire' : 'Tout est prêt'}</span></div>
      <ul class="fy-check-list">${rows.map(([ok, t, d, page, btn]) => `<li class="${ok ? 'ok' : 'todo'}"><i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-circle-exclamation'}" aria-hidden="true"></i><span><b>${esc(t)}</b><small>${d}</small></span>${ok ? '' : `<button type="button" class="btn light sm" data-go="${page}">${esc(btn)}</button>`}</li>`).join('')}</ul>
      <p class="muted small">Cette liste ne modifie rien : elle relit vos données à chaque ouverture de la page.</p></section>`;
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => (app.navigate || A()?.navigate)?.(b.dataset.go));
  }

  EXT.pages.fiscal = {
    title: 'Exercices comptables',
    async render(host, app, st = { year: null }) {
      host.innerHTML = X.head('Exercices comptables', 'Un exercice va du 1er janvier au 31 décembre (OHADA). Chaque 1er janvier à minuit, l’année écoulée est clôturée et verrouillée, puis le nouvel exercice s’ouvre : les totaux repartent de zéro et le solde de chaque compte est reporté.',
        '<select class="ext-month" id="fyYear" aria-label="Exercice"></select><button type="button" class="btn light" id="fyPdf"><i class="fa-solid fa-file-pdf"></i> PDF / Partager</button>') + '<div id="fyBody"></div>';
      const body = host.querySelector('#fyBody'); X.loading(body);
      let fy;
      try { fy = await X.fiscalYear(app, st.year); } catch (err) { return X.errorPanel(body, err); }
      const sel = host.querySelector('#fyYear');
      sel.innerHTML = (fy.years || []).map(y => `<option value="${y.year}" ${y.year === fy.year ? 'selected' : ''}>Exercice ${y.year}, ${ST[y.status][0].toLowerCase()}</option>`).join('');
      sel.onchange = () => EXT.pages.fiscal.render(host, app, { year: Number(sel.value) });

      const y = fy.year, s = ST[fy.status] || ST.open, accounts = fy.accounts || [], t = fy.totals || {};
      const endLabel = fy.status === 'open' ? 'aujourd’hui' : 'au ' + day(y);
      const notice = fy.status === 'open'
        ? `<p class="ext-alert info"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><span><b>Exercice ${y} en cours</b><small>Le 1er janvier ${y + 1} à minuit, l’exercice ${y} sera clôturé et verrouillé automatiquement, sauf si un inventaire est encore ouvert ou une vente en brouillon : il passera alors « en clôture » et vous le verrouillerez ici d’un bouton, une fois ce point réglé. L’exercice ${y + 1} s’ouvrira avec le solde de chaque compte au ${day(y)}. Saisissez toutes les pièces datées de ${y} avant cette heure là : ensuite, une correction se fera sur ${y + 1}.</small></span></p>`
        : fy.status === 'closing'
          ? `<p class="ext-alert warn"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i><span><b>Exercice ${y} en clôture</b><small>La clôture automatique de minuit attend : un inventaire ouvert ou une vente en brouillon la bloque encore, voir la liste plus bas. Les opérations datées de ${y} restent modifiables jusqu’à ce que vous clôturiez l’exercice.</small></span>${fy.can_close ? `<button type="button" class="btn primary sm" id="fyClose"><i class="fa-solid fa-lock"></i> Clôturer ${y}</button>` : ''}</p>`
          : `<p class="ext-alert info"><i class="fa-solid fa-lock" aria-hidden="true"></i><span><b>Exercice ${y} clôturé${fy.closed_at ? ' le ' + fdate(fy.closed_at) : ''}${fy.closed_by ? ' par ' + esc(fy.closed_by) : ' automatiquement'}</b><small>Ses chiffres sont figés. Plus aucune opération datée de ${y} ne peut être ajoutée, modifiée ou supprimée ; une correction se fait sur l’exercice en cours.</small></span></p>`;

      body.innerHTML = notice + (fy.status === 'open' || fy.status === 'closing' ? '<div id="fyChecks"></div>' : '')
        + X.kpis([['fa-arrow-right-to-bracket', 'Solde reporté au 1er janvier', sign(fy.carried_total), y > 2026 ? 'report à nouveau de ' + (y - 1) : 'premier exercice suivi', 'k-blue'],
          ['fa-arrow-down', 'Entrées de l’exercice', money(fy.in_total), 'tous comptes', 'k-green'],
          ['fa-arrow-up', 'Sorties de l’exercice', money(fy.out_total), 'tous comptes', 'k-amber'],
          ['fa-vault', 'Solde ' + endLabel, sign(fy.balance_total), fy.status === 'open' ? 'trésorerie actuelle' : 'reporté sur ' + (y + 1), Number(fy.balance_total) < 0 ? 'k-pink' : 'k-green']])
        + X.kpis([['fa-cash-register', 'Ventes de l’exercice', money(t.sales), (t.sales_count || 0) + ((t.sales_count || 0) > 1 ? ' ventes' : ' vente'), 'k-blue'],
          ['fa-receipt', 'Dépenses de l’exercice', money(t.expenses), (t.expenses_count || 0) + ((t.expenses_count || 0) > 1 ? ' dépenses' : ' dépense'), 'k-amber'],
          ['fa-hand-holding-dollar', 'Reste dû par les clients', money(fy.receivables), fy.status === 'open' ? 'aujourd’hui, toutes années' : 'au ' + day(y) + ', encaissable ensuite', 'k-pink'],
          ...(fy.result == null ? [] : [['fa-scale-balanced', Number(fy.result) >= 0 ? 'Bénéfice comptable' : 'Perte comptable', money(Math.abs(Number(fy.result))), 'produits moins charges', Number(fy.result) >= 0 ? 'k-green' : 'k-pink']])])
        + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-wallet"></i> Comptes</h3><span class="tm-state ${s[1]}">${s[0]}</span></div>`
        + X.table(['Compte', 'Solde de départ', 'Entrées', 'Sorties', 'Solde ' + endLabel], accounts.map(a => `<tr><td data-role="title"><b>${esc(a.name)}</b> <small class="muted">${esc(TYPE[a.type] || '')}</small></td><td class="num" data-label="Solde de départ">${sign(Number(a.carried) + Number(a.opening || 0))}</td><td class="num" data-label="Entrées">${money(a.in)}</td><td class="num" data-label="Sorties">${money(a.out)}</td><td class="num" data-label="Solde"><b>${sign(a.balance)}</b></td></tr>`), 'Aucun compte de trésorerie.')
        + '</section>'
        + `<p class="muted small">Rien n’est effacé d’un exercice à l’autre : l’historique reste consultable ici, dans Trésorerie et dans Comptabilité (période « Exercice ${y} »). Les ventes à crédit d’un exercice restent encaissables l’année suivante, et les factures sont numérotées par année.</p>`;

      if (fy.status === 'open' || fy.status === 'closing') closingChecks(app, y, body.querySelector('#fyChecks'));
      host.querySelector('#fyPdf').onclick = () => X.printDoc({ title: 'Exercice ' + y, kicker: 'Exercice comptable', subtitle: `Du 01/01/${y} au ${day(y)}, ${s[0].toLowerCase()}`, wide: true,
        blocks: [['Solde reporté', sign(fy.carried_total)], ['Entrées', money(fy.in_total)], ['Sorties', money(fy.out_total)], ['Solde ' + endLabel, sign(fy.balance_total)]],
        sections: [{ title: 'Comptes', table: { head: ['Compte', 'Solde de départ', 'Entrées', 'Sorties', 'Solde'], align: ['', 'r', 'r', 'r', 'r'], rows: accounts.map(a => [a.name, sign(Number(a.carried) + Number(a.opening || 0)), money(a.in), money(a.out), sign(a.balance)]) } },
          { title: 'Activité', table: { head: ['Élément', 'Montant'], align: ['', 'r'], rows: [['Ventes (' + (t.sales_count || 0) + ')', money(t.sales)], ['Encaissements', money(t.collected)], ['Dépenses (' + (t.expenses_count || 0) + ')', money(t.expenses)], ['Retours clients', money(t.returns)], ['Reste dû par les clients', money(fy.receivables)], ...(fy.result == null ? [] : [['Résultat comptable', sign(fy.result)]])] } }],
        pill: 'Solde ' + endLabel + ', ' + sign(fy.balance_total) });

      host.querySelector('#fyClose')?.addEventListener('click', () => {
        const m = X.modal('Clôturer l’exercice ' + y, `<p>Après la clôture définitive :</p><ul class="fy-list"><li>plus aucune opération datée de ${y} ne pourra être ajoutée, modifiée ou supprimée ;</li><li>le solde de chaque compte au ${day(y)} (${sign(fy.balance_total)} au total) est figé et devient le report à nouveau de ${y + 1} ;</li><li>les ventes à crédit de ${y} restent encaissables en ${y + 1}.</li></ul><p class="muted small">Vérifiez avant que toutes les pièces de ${y} sont saisies et que la caisse a été comptée au ${day(y)}.</p>`,
          `<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-lock"></i> Clôturer ${y}</button>`, { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const b = m.el.querySelector('[type=submit]'); b.disabled = true;
          const { error } = await app.sb.rpc('close_fiscal_year', { p_year: y }); b.disabled = false;
          if (error) return app.toast(X.explain(error), true);
          m.close(); app.toast(`Exercice ${y} clôturé. Son solde est reporté sur ${y + 1}.`); EXT.pages.fiscal.render(host, app, { year: y }); };
      });
    }
  };
})();
