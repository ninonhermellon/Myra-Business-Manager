/* Page de paiement (pay.html?t=…) : lien envoyé au client par WhatsApp. Paiement par MTN MoMo ou Airtel Money (en ligne par SasPay,
   demande sur le téléphone si l'API est activée, ou code marchand + référence vérifiée par l'équipe) ou par carte (SasPay ou partenaire).
   Fonctions sécurisées utilisées : get_payment_link, submit_payment_link_reference ; fonctions serveur myra-momo, myra-airtel, myra-card. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cfg = window.MYRA_CONFIG || {};
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const money = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n || 0)) + ' FCFA';
  const app = $('#payApp'); const qs = new URLSearchParams(location.search); const token = qs.get('t') || '';
  const box = (ico, title, text, cls = '') => `<div class="tr-hero ${cls}"><span class="ill"><i class="fa-solid ${ico}" aria-hidden="true"></i></span><h1>${title}</h1><p>${text}</p></div>`;
  const fail = m => { app.innerHTML = box('fa-link-slash', 'Paiement indisponible', esc(m), 'bad'); };
  if (!/^[0-9a-f]{32}$/.test(token)) return fail('Ce lien est incomplet. Demandez à Les saveurs de Myra de vous le renvoyer.');
  let L;
  const call = async (fn, body) => { const { data, error } = await sb.functions.invoke(fn, { body }); if (error) { let m = ''; try { m = (await error.context?.json())?.error; } catch (_) {} throw new Error(m || 'Service momentanément indisponible.'); } if (data?.error) throw new Error(data.error); return data; };
  async function load() { const { data, error } = await sb.rpc('get_payment_link', { p_token: token }); if (error || !data) { fail(/introuvable|invalide/i.test(error?.message || '') ? 'Ce lien de paiement est introuvable.' : 'Impossible d’ouvrir le paiement pour le moment.'); return false; } L = data; return true; }
  function paidView() { app.innerHTML = box('fa-circle-check', 'Paiement reçu, merci' + (L.customer ? ' ' + esc(L.customer) : '') + ' !', `${money(L.amount)}, ${esc(L.label)}`) + help(); }
  const help = () => L.whatsapp ? `<p class="center"><a class="btn btn-ghost" href="https://wa.me/${esc(String(L.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent('Bonjour, à propos du paiement « ' + L.label + ' » :')}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Une question ? Écrivez-nous</a></p>` : '';
  async function wait(fn, ref, label) {
    const out = $('#payState'); out.innerHTML = `<p class="ok-pay"><i class="fa-solid fa-mobile-screen" aria-hidden="true"></i> ${label} Validez la demande avec votre code secret sur votre téléphone…</p>`;
    for (let i = 0; i < 45; i++) { await new Promise(r => setTimeout(r, 4000));
      try { const s = await call(fn, { action: 'status', reference: ref }); if (s.status === 'SUCCESSFUL') { await load(); return paidView(); } if (s.status === 'FAILED') { out.innerHTML = '<p class="ok-pay warn">Paiement refusé ou annulé. Vous pouvez réessayer.</p>'; return; } } catch (_) {} }
    out.innerHTML = '<p class="ok-pay warn">Nous n’avons pas encore reçu la validation. Si vous avez bien payé, le paiement sera pris en compte automatiquement.</p>';
  }
  function draw() {
    if (L.status === 'paid') return paidView();
    if (L.status === 'cancelled' || L.status === 'expired') return fail('Ce lien n’est plus valable. Demandez-en un nouveau à Les saveurs de Myra.');
    if (L.status === 'to_verify') { app.innerHTML = box('fa-hourglass-half', 'Paiement en cours de vérification', `Nous avons bien reçu votre référence pour ${money(L.amount)}. Vous recevrez une confirmation très vite.`, 'warn') + help(); return; }
    const SP = k => Array.isArray(L.saspay) && L.saspay.includes(k);   // V54 : paiement en ligne SasPay
    const opts = [L.momo?.api || L.momo?.code || SP('mtn_momo') ? ['mtn_momo', 'MTN MoMo', 'fa-mobile-screen'] : null, L.airtel?.api || L.airtel?.code || SP('airtel_money') ? ['airtel_money', 'Airtel Money', 'fa-mobile-screen-button'] : null, L.card || SP('card') ? ['card', SP('card') ? 'Carte bancaire ou prépayée' : 'Carte bancaire', 'fa-credit-card'] : null].filter(Boolean);
    const modesOf = m => m === 'card' ? [SP('card') ? 'online' : 'card'] : [SP(m) && 'online', (m === 'mtn_momo' ? L.momo?.api : L.airtel?.api) && 'api', (m === 'mtn_momo' ? L.momo?.code : L.airtel?.code) && 'manual'].filter(Boolean);
    const modeOf = m => { const ms = modesOf(m), v = f.querySelector('[name=md]:checked')?.value; return ms.includes(v) ? v : ms[0]; };
    app.innerHTML = `<div class="tr-hero"><span class="ill"><i class="fa-solid fa-lock" aria-hidden="true"></i></span><h1>${esc(L.company?.name || 'Les saveurs de Myra')}</h1><p>Paiement sécurisé${L.customer ? ' pour ' + esc(L.customer) : ''}</p></div>
      <section class="box"><div class="box-h">${esc(L.label)}${L.reference ? ` <span class="muted">${esc(L.reference)}</span>` : ''}</div><div class="kv tot"><span>Montant à payer</span><b>${money(L.amount)}</b></div>
        <div class="kv"><span>Lien valable jusqu’au</span><b>${new Date(L.expires_at).toLocaleDateString('fr-FR')}</b></div></section>
      <form class="box" id="payForm" novalidate><div class="box-h">Comment souhaitez-vous payer ?</div>
        <div class="pay-opts">${opts.map(([k, l, i], n) => `<label class="pay-opt"><input type="radio" name="m" value="${k}" ${n ? '' : 'checked'}><span><i class="fa-solid ${i}" aria-hidden="true"></i><b>${l}</b></span></label>`).join('')}</div>
        <div id="payDetail"></div><p class="form-err" id="payErr" role="alert" hidden></p><button type="submit" class="btn btn-green full" id="payGo"></button><div id="payState"></div></form>` + help();
    const f = $('#payForm'); const err = m => { const e = $('#payErr'); e.textContent = m; e.hidden = !m; };
    const detail = () => { const m = f.querySelector('[name=m]:checked')?.value; const md = modeOf(m), ms = modesOf(m); const api = md === 'api'; const code = m === 'mtn_momo' ? L.momo?.code : L.airtel?.code; err('');
      const prov = m === 'mtn_momo' ? 'MTN MoMo' : 'Airtel Money', email = f.querySelector('[name=email]')?.value || '';
      $('#payGo').innerHTML = md === 'online' ? `<i class="fa-solid fa-lock"></i> Payer ${money(L.amount)} ${m === 'card' ? 'par carte' : 'par ' + prov}` : m === 'card' ? `<i class="fa-solid fa-credit-card"></i> Payer ${money(L.amount)} par carte` : api ? `<i class="fa-solid fa-paper-plane"></i> Recevoir la demande de ${money(L.amount)}` : '<i class="fa-solid fa-check"></i> J’ai payé : envoyer la référence';
      const choose = ms.length > 1 ? `<div class="momo-modes">${ms.map(x => `<label><input type="radio" name="md" value="${x}" ${x === md ? 'checked' : ''}> ${{ online: '<b>Payer en ligne</b> <small>(page sécurisée SasPay)</small>', api: '<b>Recevoir la demande sur mon téléphone</b>', manual: `J’ai déjà payé au code marchand <b>${esc(code || '')}</b>` }[x]}</label>`).join('')}</div>` : '';
      $('#payDetail').innerHTML = choose + (md === 'online' ? `<p class="hint"><i class="fa-solid fa-lock" aria-hidden="true"></i> Vous allez être dirigé vers la page de paiement sécurisée <b>SasPay</b>${m === 'card' ? ' (Visa, Mastercard)' : ' pour valider avec votre code ' + prov}. Le paiement est enregistré automatiquement dès que SasPay le confirme.</p><label class="fld"><span>E-mail <small class="muted">(facultatif : pour recevoir le reçu)</small></span><input name="email" type="email" inputmode="email" autocomplete="email" maxlength="120" value="${esc(email)}"></label>`
        : m === 'card' ? '<p class="hint">Vous allez être redirigé vers la page de paiement sécurisée de notre partenaire (Visa, Mastercard).</p>'
        : api ? `<label class="fld"><span>Numéro ${prov} qui va payer *</span><input name="payer" type="tel" inputmode="tel" placeholder="${m === 'mtn_momo' ? '06' : '05'} …" required></label><p class="hint">Vous recevrez une demande de paiement à valider avec votre code secret.</p>`
        : `<ol class="momo-steps"><li>Ouvrez ${prov} et choisissez <b>« Payer un marchand »</b>.</li><li>Code marchand : <b class="momo-code">${esc(code || 'Non renseigné')}</b>${m === 'mtn_momo' && L.momo?.name ? `<br><small>Nom affiché : <b>${esc(L.momo.name)}</b></small>` : ''}</li><li>Montant : <b>${money(L.amount)}</b>, puis validez avec votre code secret.</li><li>Recopiez ci-dessous la <b>référence (ID de transaction)</b> reçue par SMS.</li></ol>
          <div class="two"><label class="fld"><span>Référence de la transaction *</span><input name="ref" maxlength="40" autocomplete="off" required></label><label class="fld"><span>Numéro qui a payé</span><input name="payer" type="tel" inputmode="tel"></label></div>`); };
    f.addEventListener('change', e => { if (e.target.name === 'm' || e.target.name === 'md') detail(); }); detail();
    f.onsubmit = async e => { e.preventDefault(); err(''); const m = f.querySelector('[name=m]:checked')?.value; const btn = $('#payGo'); const v = Object.fromEntries(new FormData(f));
      const md = modeOf(m), api = md === 'api'; btn.disabled = true;
      try {
        if (md === 'online') {
          const em = String(v.email || '').trim(); if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) throw new Error('Adresse e-mail invalide (ou laissez la case vide).');
          const r = await call('myra-saspay', { action: 'start', link_token: token, method: m, email: em });
          if (!/^https:\/\//.test(r?.url || '')) throw new Error('Le paiement en ligne est momentanément indisponible.');
          try { localStorage.setItem('myra_saspay_last', JSON.stringify({ t: r.token, n: '' })); } catch (_) {}
          location.href = r.url; return;
        }
        if (m === 'card') { const r = await call('myra-card', { action: 'init', token }); location.href = r.url; return; }
        if (api) { if (String(v.payer || '').replace(/\D/g, '').length < 8) throw new Error('Indiquez le numéro qui va payer.'); const fn = m === 'mtn_momo' ? 'myra-momo' : 'myra-airtel'; const r = await call(fn, { action: 'request', token, payer: v.payer }); await wait(fn, r.reference, 'Demande envoyée.'); return; }
        if (String(v.ref || '').replace(/[^A-Za-z0-9]/g, '').length < 4) throw new Error('Indiquez la référence reçue par SMS après le paiement.');
        const { error } = await sb.rpc('submit_payment_link_reference', { p_token: token, p_method: m, p_reference: v.ref, p_payer: v.payer || null }); if (error) throw new Error(/^[A-ZÀ-Ü]/.test(error.message) ? error.message : 'Envoi impossible, réessayez.');
        await load(); draw();
      } catch (x) { err(x.message || String(x)); } finally { btn.disabled = false; } };
  }
  (async () => {
    if (!await load()) return;
    const ret = qs.get('r');   // retour de la page de paiement par carte
    if (ret && L.status !== 'paid') { app.innerHTML = box('fa-circle-notch fa-spin', 'Vérification du paiement…', 'Un instant, nous confirmons votre paiement par carte.');
      for (let i = 0; i < 8; i++) { try { const s = await call('myra-card', { action: 'status', reference: ret }); if (s.status === 'SUCCESSFUL') { await load(); return paidView(); } if (s.status === 'FAILED') break; } catch (_) {} await new Promise(r => setTimeout(r, 3000)); }
      await load(); }
    draw();
  })();
})();
