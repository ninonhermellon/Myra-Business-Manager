/* V54, Page de retour du paiement en ligne SasPay (paiement.html?t=…).
   Elle n'affiche « confirmé » que si le SERVEUR l'a vérifié auprès de SasPay (fonction myra-saspay, action « status ») :
   le simple retour depuis la page SasPay ne valide jamais rien. Le jeton t ne donne accès qu'à ce paiement (montant, statut,
   n° de commande, prénom) ; aucune autre donnée n'est lisible. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cfg = window.MYRA_CONFIG || {};
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const money = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n || 0)) + ' FCFA';
  const fdt = v => v ? new Date(v).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  const app = $('#spApp');
  let last = null; try { last = JSON.parse(localStorage.getItem('myra_saspay_last') || 'null'); } catch (_) {}
  const token = new URLSearchParams(location.search).get('t') || last?.t || '';
  const LBL = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', card: 'carte bancaire' };
  const ICO = { mtn_momo: 'fa-mobile-screen', airtel_money: 'fa-mobile-screen-button', card: 'fa-credit-card' };
  const ST = { PENDING: 'En attente de confirmation', SUCCESS: 'Confirmé', FAILED: 'Non abouti', CANCELLED: 'Annulé', EXPIRED: 'Expiré', REVIEW: 'En vérification par notre équipe' };
  const hero = (ico, title, text, cls = '') => `<div class="tr-hero ${cls}"><span class="ill"><i class="fa-solid ${ico}" aria-hidden="true"></i></span><h2>${title}</h2><p>${text}</p></div>`;
  const call = async body => {
    const { data, error } = await sb.functions.invoke('myra-saspay', { body });
    if (error) { let m = ''; try { m = (await error.context?.json())?.error; } catch (_) {} throw new Error(m || (navigator.onLine ? 'Service de paiement momentanément indisponible.' : 'Pas de connexion Internet.')); }
    if (data?.error) throw new Error(data.error); return data;
  };
  if (!/^[0-9a-f]{32}$/.test(token)) {
    app.innerHTML = hero('fa-link-slash', 'Lien de paiement incomplet', 'Retrouvez votre commande et son paiement depuis « Suivre ma commande ».', 'bad')
      + '<div class="tr-actions"><a class="btn btn-green" href="commande.html"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> Suivre ma commande</a><a class="btn btn-ghost" href="boutique.html">Retour à la boutique</a></div>';
    return;
  }

  let P = null, polls = 0, timer = null, busy = false;
  const help = () => { const wa = String(P?.whatsapp || window.MyraSite?.wa || '').replace(/\D/g, ''); const what = P?.order_number ? 'ma commande ' + P.order_number : '« ' + (P?.label || 'mon paiement') + ' »';
    return wa ? `<a class="btn btn-wa" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent('Bonjour, à propos du paiement en ligne de ' + what + ' :')}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Une question ? WhatsApp</a>` : ''; };
  const recap = () => `<section class="box soft"><div class="box-h">Votre paiement</div>
      ${P.order_number ? `<div class="kv"><span>N° de commande</span><b>${esc(P.order_number)}</b></div>` : `<div class="kv"><span>Objet</span><b>${esc(P.label || 'Paiement')}</b></div>`}
      <div class="kv tot"><span>Montant</span><b>${money(P.amount)}</b></div>
      <div class="kv"><span>Moyen de paiement</span><b>${esc(P.method === 'card' ? 'Carte bancaire' : LBL[P.method] || P.method_label || 'Non renseigné')}, SasPay</b></div>
      <div class="kv ${P.status === 'SUCCESS' ? 'ok' : ''}"><span>Statut du paiement</span><b>${esc(ST[P.status] || P.status)}</b></div>
      ${P.reference ? `<div class="kv"><span>Référence SasPay</span><b>${esc(P.reference)}</b></div>` : ''}
      <div class="kv"><span>${P.paid_at ? 'Payé le' : 'Commencé le'}</span><b>${esc(fdt(P.paid_at || P.created_at))}</b></div></section>`;
  const nextLinks = () => `<div class="tr-actions">${P.order_number ? `<a class="btn btn-green" href="commande.html?n=${encodeURIComponent(P.order_number)}"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> Suivre ma commande</a>` : P.link_token ? `<a class="btn btn-green" href="pay.html?t=${esc(P.link_token)}"><i class="fa-solid fa-receipt" aria-hidden="true"></i> Revenir au paiement</a>` : ''}${help()}<a class="btn btn-ghost" href="boutique.html"><i class="fa-solid fa-store" aria-hidden="true"></i> Boutique</a></div>`;
  const retryBox = (title, methods) => methods.length ? `<section class="box"><div class="box-h">${title}</div><div style="display:grid;gap:10px">${methods.map(m => `<button type="button" class="btn ${m === P.method ? 'btn-green' : 'btn-line'} full" data-m="${m}"><i class="fa-solid ${ICO[m]}" aria-hidden="true"></i> Payer ${money(P.amount)} par ${LBL[m]}</button>`).join('')}</div>
      <p class="form-err" id="spErr" role="alert" hidden></p>${P.order_number ? '<p class="hint">Vous pouvez aussi régler à la livraison : votre commande reste enregistrée.</p>' : ''}</section>` : '';

  function draw() {
    clearTimeout(timer);
    const who = P.customer ? ' ' + esc(P.customer) : '';
    let html;
    if (P.status === 'SUCCESS') {
      try { if (last?.t === token) localStorage.removeItem('myra_saspay_last'); } catch (_) {}
      html = hero('fa-circle-check', `Paiement confirmé, merci${who} !`, `SasPay a confirmé votre paiement de <b>${money(P.amount)}</b>.${P.order_number ? ` Votre commande <b>${esc(P.order_number)}</b> est payée : nous vous appelons pour ${P.fulfillment === 'pickup' ? 'le retrait' : 'la livraison'}.` : ''}`) + recap() + nextLinks();
    } else if (P.status === 'REVIEW') {
      html = hero('fa-user-check', 'Paiement reçu, vérification en cours', 'Votre paiement a bien été transmis, mais il doit être vérifié par notre équipe avant de valider la commande. Nous vous contactons très vite.', 'warn') + recap() + nextLinks();
    } else if (P.status === 'PENDING') {
      const waiting = polls < 36;
      html = hero(waiting ? 'fa-hourglass-half' : 'fa-clock', 'Paiement en attente de confirmation', waiting ? 'Si vous avez validé le paiement, la confirmation arrive en général en quelques secondes. Cette page se met à jour toute seule.' : 'Nous n’avons pas encore la confirmation de SasPay. Si vous avez bien payé, votre commande passera « payée » automatiquement : inutile de payer une seconde fois.', waiting ? 'warn wait' : 'warn')
        + recap()
        + `<section class="box"><div class="box-h">Vous n’avez pas encore payé ?</div><button type="button" class="btn btn-green full" data-m="${esc(P.method)}"><i class="fa-solid fa-lock" aria-hidden="true"></i> Reprendre le paiement de ${money(P.amount)}</button><p class="form-err" id="spErr" role="alert" hidden></p>
          ${waiting ? '' : '<button type="button" class="btn btn-ghost full" id="spAgain" style="margin-top:10px"><i class="fa-solid fa-rotate" aria-hidden="true"></i> Vérifier à nouveau</button>'}</section>`
        + nextLinks();
      if (waiting) timer = setTimeout(load, 5000);
    } else {
      const [ico, title, text] = { FAILED: ['fa-circle-xmark', 'Paiement non abouti', 'Le paiement n’a pas été validé (refusé, annulé sur le téléphone ou solde insuffisant).'], CANCELLED: ['fa-ban', 'Paiement annulé', 'Le paiement a été annulé : rien n’a été validé pour cette session.'], EXPIRED: ['fa-hourglass-end', 'Session de paiement expirée', 'Le délai pour payer est dépassé : rien n’a été validé pour cette session.'] }[P.status] || ['fa-circle-info', 'Paiement', ''];
      html = hero(ico, title, text, 'bad') + recap() + retryBox('Réessayer le paiement', (P.methods || []).filter(m => LBL[m])) + nextLinks();
    }
    app.innerHTML = html;
    app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => retry(b, b.dataset.m));
    app.querySelector('#spAgain')?.addEventListener('click', () => { polls = 0; load(); });
  }
  async function retry(btn, method) {
    const err = app.querySelector('#spErr'); if (err) err.hidden = true;
    busy = true; clearTimeout(timer); app.querySelectorAll('[data-m]').forEach(b => { b.disabled = true; }); const label = btn.innerHTML; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Ouverture du paiement sécurisé…';
    try {
      const r = await call({ action: 'start', retry: token, method });
      if (!r?.url || !/^https:\/\//.test(r.url)) throw new Error('Le paiement en ligne est momentanément indisponible.');
      try { localStorage.setItem('myra_saspay_last', JSON.stringify({ t: r.token, n: P.order_number || '' })); } catch (_) {}
      location.href = r.url;
    } catch (x) {
      busy = false; btn.innerHTML = label; app.querySelectorAll('[data-m]').forEach(b => { b.disabled = false; });
      if (err) { err.textContent = x.message || String(x); err.hidden = false; }
    }
  }
  async function load() {
    if (busy) return;
    polls++;
    try { P = await call({ action: 'status', token }); draw(); }
    catch (x) {
      if (P && P.status === 'PENDING' && polls < 36) { timer = setTimeout(load, 6000); return; }   // coupure passagère : on réessaie
      app.innerHTML = hero('fa-triangle-exclamation', 'Vérification impossible pour le moment', esc(x.message || String(x)) + ' Si vous avez payé, votre commande sera mise à jour automatiquement.', 'bad')
        + '<div class="tr-actions"><button type="button" class="btn btn-green" id="spRetry"><i class="fa-solid fa-rotate" aria-hidden="true"></i> Réessayer</button><a class="btn btn-ghost" href="commande.html">Suivre ma commande</a></div>';
      $('#spRetry').onclick = () => { polls = 0; app.innerHTML = '<div class="box center"><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Vérification du paiement…</div>'; load(); };
    }
  }
  load();
})();
