/* LSM Business Manager V54, Paiements en ligne SasPay (MTN MoMo, Airtel Money, carte) : réglages, disponibilité chez SasPay,
   suivi de chaque paiement (n° de commande, identifiant SasPay, montant, moyen, date, statut, référence de transaction).
   Lecture : direction et comptabilité (règles d'accès de saspay_payments). Aucune écriture directe : un paiement n'est validé que
   par la fonction serveur myra-saspay après vérification auprès de SasPay (bouton « Vérifier » = nouvelle vérification). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, fdate } = X;
  X.menu('SUIVI FINANCIER', [['saspay', 'Paiements en ligne', 'fa-credit-card']]);
  const ST = { SUCCESS: ['Reçu', 'ok'], PENDING: ['En attente', 'info'], REVIEW: ['À vérifier', 'warn'], FAILED: ['Échoué', 'bad'], CANCELLED: ['Annulé', 'neutral'], EXPIRED: ['Expiré', 'neutral'] };
  const MT = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', card: 'Carte bancaire ou prépayée' };
  const dt = v => v ? new Date(v).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Non renseigné';
  const fn = async body => { const { data, error } = await A().sb.functions.invoke('myra-saspay', { body }); if (error) { let m = ''; try { m = (await error.context?.json())?.error; } catch (_) {} throw new Error(m || 'Service de paiement injoignable.'); } if (data?.error) throw new Error(data.error); return data; };

  EXT.pages.saspay = {
    title: 'Paiements en ligne',
    async render(host, app, filter = 'all') {
      X.loading(host);
      const [pay, shop, conf] = await Promise.all([
        app.sb.from('saspay_payments').select('id,session_id,transaction_id,transaction_reference,external_reference,order_id,link_id,method_requested,method,network_name,amount,currency,paid_currency,requested_amount,charged,net_amount,fees,status,status_detail,customer_name,customer_phone,paid_at,created_at,last_checked_at,customer_orders(order_number),payment_links(label)').order('created_at', { ascending: false }).limit(500),
        app.sb.from('shop_settings').select('saspay_enabled,saspay_methods').limit(1).maybeSingle(),
        fn({ action: 'config' }).catch(() => null)]);
      if (pay.error) return X.errorPanel(host, pay.error);
      const rows = pay.data || [], s = shop.data || {}, open = conf?.open || null;
      const month = new Date().toISOString().slice(0, 7);
      const ok = rows.filter(r => r.status === 'SUCCESS'), okMonth = ok.filter(r => String(r.paid_at || r.created_at).startsWith(month));
      const count = k => rows.filter(r => r.status === k).length;
      const list = rows.filter(r => filter === 'all' || (filter === 'failed' ? ['FAILED', 'CANCELLED', 'EXPIRED'].includes(r.status) : r.status === filter));
      const avail = k => open == null ? '<span class="tone neutral">Disponibilité inconnue</span>' : open[k] ? '<span class="tone ok">Ouvert chez SasPay</span>' : '<span class="tone warn">Pas encore ouvert chez SasPay</span>';
      const closedOn = (s.saspay_methods || []).filter(k => open && open[k] === false);
      host.innerHTML = X.head('Paiements en ligne', 'MTN MoMo, Airtel Money et carte par SasPay : chaque paiement est vérifié auprès de SasPay avant de passer la commande « payée ».',
        '<button type="button" class="btn light" id="spDiag"><i class="fa-solid fa-stethoscope"></i> Tester la connexion</button>')
        + X.kpis([['fa-circle-check', 'Reçus ce mois-ci', money(okMonth.reduce((n, r) => n + Number(r.amount), 0)), okMonth.length + ' paiement(s)', 'k-green'],
          ['fa-hourglass-half', 'En attente', String(count('PENDING')), 'vérifiés toutes les 3 minutes', 'k-blue'],
          ['fa-triangle-exclamation', 'À vérifier', String(count('REVIEW')), count('REVIEW') ? 'montant, devise ou double paiement' : 'rien à signaler', count('REVIEW') ? 'k-amber' : 'k-green'],
          ['fa-circle-xmark', 'Non aboutis', String(count('FAILED') + count('CANCELLED') + count('EXPIRED')), 'échoués, annulés ou expirés', 'k-blue']])
        + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-sliders"></i> Réglages</h3><span class="tone ${s.saspay_enabled ? 'ok' : 'bad'}">${s.saspay_enabled ? 'Activé' : 'Désactivé'}</span></div>
            <form id="spForm"><label class="m-row"><span class="m-txt"><b>Proposer le paiement en ligne</b><small>Sur la boutique, la page « Suivre ma commande » et les liens de paiement. Le paiement à la livraison et le code marchand restent proposés.</small></span><input type="checkbox" class="switch" name="on" ${s.saspay_enabled ? 'checked' : ''} aria-label="Proposer le paiement en ligne"></label>
            ${Object.entries(MT).map(([k, l]) => `<label class="m-row"><span class="m-txt"><b>${esc(l)}</b><small>${avail(k)}</small></span><input type="checkbox" name="m" value="${k}" ${(s.saspay_methods || []).includes(k) ? 'checked' : ''} aria-label="${esc(l)}"></label>`).join('')}
            <div class="m-row"><span class="m-txt"><b>Notifications SasPay (webhook)</b><small>${conf == null ? 'Fonction de paiement injoignable.' : conf.webhook ? 'Signées (secret configuré) : les paiements sont confirmés dès que SasPay les signale.' : 'Secret de signature non configuré : chaque notification reçue est revérifiée auprès de SasPay, et les paiements sont aussi vérifiés au retour du client et toutes les 3 minutes. « Tester la connexion » indique si le webhook existe chez SasPay.'}</small></span></div>
            ${closedOn.length ? `<div class="panel ext-alert"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${closedOn.map(k => esc(MT[k])).join(', ')} : coché mais pas encore ouvert sur votre compte SasPay. Les clients qui le choisissent sont invités à prendre un autre moyen. Demandez l’ouverture à SasPay.</div>` : ''}
            <div class="actions" style="margin-top:10px"><button type="submit" class="btn primary"><i class="fa-solid fa-floppy-disk"></i> Enregistrer</button></div></form></section>`
        + `<div class="v48-tabs" role="tablist">${[['all', 'Tous'], ['SUCCESS', 'Reçus'], ['PENDING', 'En attente'], ['REVIEW', 'À vérifier'], ['failed', 'Non aboutis']].map(([k, l]) => `<button type="button" data-f="${k}" class="${k === filter ? 'on' : ''}">${l}</button>`).join('')}</div>`
        + X.table(['Commande', 'Montant', 'Moyen', 'Date', 'Statut', 'Référence de transaction', ''], list.map(r => {
          const st = ST[r.status] || ST.PENDING; const sasId = r.transaction_id || r.session_id || '';
          const foreign = r.paid_currency && r.paid_currency !== 'XAF' && r.requested_amount != null;
          return `<tr data-id="${esc(r.id)}"><td data-role="title"><b>${esc(r.customer_orders?.order_number || r.payment_links?.label || 'Non renseigné')}</b><br><small class="muted">${esc(r.customer_name || '')}${r.customer_phone ? ', ' + esc(r.customer_phone) : ''}</small></td>
            <td data-label="Montant"><b>${money(r.amount)}</b>${foreign ? `<br><small class="muted">débité ${esc(String(r.requested_amount))} ${esc(r.paid_currency)}</small>` : ''}${r.net_amount != null && !foreign ? `<br><small class="muted">net ${money(r.net_amount)}</small>` : ''}</td>
            <td data-label="Moyen">${esc(MT[r.method || r.method_requested] || r.method_requested)}${r.network_name ? `<br><small class="muted">${esc(r.network_name)}</small>` : ''}</td>
            <td data-label="Date">${dt(r.paid_at || r.created_at)}</td>
            <td data-label="Statut"><span class="tone ${st[1]}" title="${esc(r.status_detail || '')}">${st[0]}</span>${r.status_detail && r.status !== 'SUCCESS' ? `<br><small class="muted">${esc(r.status_detail)}</small>` : ''}</td>
            <td data-label="Référence">${r.transaction_reference ? `<b>${esc(r.transaction_reference)}</b><br>` : ''}<small class="muted" title="${esc(sasId)}">ID SasPay ${esc(sasId.slice(0, 8) || 'Non renseigné')}…, ${esc(r.id)}</small></td>
            <td>${['PENDING', 'FAILED'].includes(r.status) ? '<button type="button" class="btn light sm" data-check><i class="fa-solid fa-rotate"></i> Vérifier</button>' : ''}</td></tr>`;
        }), s.saspay_enabled ? 'Aucun paiement en ligne ici pour le moment.' : 'Aucun paiement en ligne : activez-le dans les réglages ci-dessus.');
      const go = f => EXT.pages.saspay.render(host, app, f);
      host.querySelectorAll('[data-f]').forEach(b => b.onclick = () => go(b.dataset.f));
      host.querySelectorAll('[data-check]').forEach(b => b.onclick = async () => {
        b.disabled = true; b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i>';
        try { const r = await fn({ action: 'refresh', id: b.closest('tr').dataset.id }); app.toast('Statut vérifié auprès de SasPay : ' + (ST[r.status]?.[0] || r.status) + '.'); go(filter); }
        catch (e) { b.disabled = false; b.innerHTML = '<i class="fa-solid fa-rotate"></i> Vérifier'; app.toast(e.message, true); }
      });
      host.querySelector('#spForm').onsubmit = async e => {
        e.preventDefault(); const f = e.target; const methods = [...f.querySelectorAll('[name=m]:checked')].map(c => c.value);
        if (f.elements.on.checked && !methods.length) return app.toast('Cochez au moins un moyen de paiement en ligne.', true);
        const shut = methods.filter(k => open && open[k] === false);
        if (f.elements.on.checked && shut.length && !confirm(`${shut.map(k => MT[k]).join(', ')} n’est pas encore ouvert sur votre compte SasPay : les clients qui le choisiront seront invités à prendre un autre moyen. Enregistrer quand même ?`)) return;
        const { error } = await app.sb.from('shop_settings').update({ saspay_enabled: f.elements.on.checked, saspay_methods: methods, updated_at: new Date().toISOString() }).eq('id', true);
        if (error) return app.toast(X.explain(error), true);
        app.toast(f.elements.on.checked ? 'Paiement en ligne proposé aux clients.' : 'Paiement en ligne retiré.'); go(filter);
      };
      host.querySelector('#spDiag').onclick = async e => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const d = await fn({ action: 'diagnose' });
          const nets = (d.congo_networks || []).map(n => `<li><b>${esc(n.network_name || n.network_code)}</b> (${esc(n.currency || '')}) : ${n.payin ? '<span class="tone ok">encaissement ouvert</span>' : '<span class="tone warn">encaissement fermé</span>'}</li>`).join('');
          X.modal('Connexion SasPay', `<ul class="sp-diag">
              <li>Clé API : <b>${d.key_mode === 'live' ? 'compte réel (live)' : d.key_mode === 'test' ? 'compte de test' : 'inconnue'}</b>, réponse SasPay ${d.rates_status === 200 ? '<span class="tone ok">OK</span>' : `<span class="tone warn">${esc(String(d.rates_status))}</span>`}</li>
              <li>Congo-Brazzaville : ${d.congo_listed ? 'pays pris en charge' : 'pays non listé'}${d.congo_currency ? ', devise ' + esc(d.congo_currency) : ''}</li>
              ${nets || '<li>Aucun réseau Mobile Money du Congo sur votre compte.</li>'}
              <li>Carte bancaire ou prépayée : ${d.open?.card ? '<span class="tone ok">annoncée ouverte</span> (débit en dollars, montant vérifié en FCFA)' : '<span class="tone warn">fermée</span>'}</li>
              <li>Webhook chez SasPay : ${(d.webhooks || []).length ? d.webhooks.map(w => `${w.active ? '<span class="tone ok">actif</span>' : '<span class="tone warn">inactif</span>'}${w.environment ? ' (' + esc(w.environment) + ')' : ''}`).join(', ') : d.webhooks_status === 200 ? '<span class="tone warn">aucun vers cette application</span>' : 'état non lisible'}
               , secret de signature : ${d.webhook_secret ? '<span class="tone ok">configuré</span>' : '<span class="tone warn">non configuré</span> (notifications revérifiées auprès de SasPay, et vérification toutes les 3 minutes)'}</li>
              ${(d.webhooks || []).filter(w => Array.isArray(w.events)).map(w => { const need = ['transaction.success', 'transaction.failed', 'transaction.cancelled'].filter(e => !w.events.includes(e));
                return `<li>Événements reçus : ${w.events.length ? esc(w.events.join(', ')) : 'aucun'}${need.length ? ` <span class="tone warn">à cocher chez SasPay : ${esc(need.join(', '))}</span>` : ' <span class="tone ok">paiements couverts</span>'}</li>`; }).join('')}
              ${(d.deliveries || []).length ?`<li>Dernières notifications : ${d.deliveries.map(l => `${esc(l.event || '?')} → ${l.http_status ? esc(String(l.http_status)) : esc(l.status || '?')}${l.at ? ' (' + dt(l.at) + ')' : ''}`).join(' ; ')}</li>` : ''}</ul>
            <p class="muted small">Un réseau « fermé » s’ouvre à la demande auprès de SasPay (encaissement / payin pour le Congo). Aucune clé secrète n’est affichée ni envoyée au navigateur.</p>`,
            '<button type="button" class="btn primary" data-close>Fermer</button>');
        } catch (x) { app.toast(x.message, true); } finally { b.disabled = false; }
      };
    }
  };

  /* Fiche commande : paiements en ligne rattachés */
  X.on('orderDetail', async (o, body) => {
    if (!body || !['owner', 'admin', 'manager', 'accountant'].includes(A().state.profile?.role)) return;
    const { data } = await A().sb.from('saspay_payments').select('id,status,status_detail,amount,method,method_requested,transaction_reference,paid_at,created_at').eq('order_id', o.id).order('created_at', { ascending: false }).limit(5);
    if (!data?.length) return;
    const b = document.createElement('div'); b.className = 'customer-history';
    b.innerHTML = `<h4>Paiements en ligne (SasPay)</h4>${data.map(r => { const st = ST[r.status] || ST.PENDING; return `<div class="kv"><span>${dt(r.paid_at || r.created_at)}, ${esc(MT[r.method || r.method_requested] || '')}${r.transaction_reference ? ', réf. ' + esc(r.transaction_reference) : ''}</span><b>${money(r.amount)} <span class="tone ${st[1]}" title="${esc(r.status_detail || '')}">${st[0]}</span></b></div>`; }).join('')}`;
    body.append(b);
  });
})();
