/* LSM Business Manager V48, Messages automatiques aux clients : commande confirmée, prête, en route, livrée (avec lien d'avis),
   anniversaire (avec code promo personnel), relance des clients inactifs, reçu, lien de paiement.
   Mode « un toucher » (par défaut) : les messages sont préparés, l'équipe les envoie sur WhatsApp en un geste.
   Mode « automatique » : envoyés seuls par l'API WhatsApp Business ou par SMS (une fois les secrets ajoutés dans Supabase). */
(() => {
  const X = window.MyraX, { EXT, A, esc, num, fdate } = X;
  X.menu('RELATION CLIENT', [['message_queue', 'Messages automatiques', 'fa-comment-dots']], 1);
  const KIND = { order_confirmed: ['Commande confirmée', 'fa-circle-check'], order_ready: ['Commande prête (retrait)', 'fa-store'], out_for_delivery: ['Commande en route', 'fa-motorcycle'],
    delivered: ['Commande livrée + avis', 'fa-star'], birthday: ['Anniversaire + code promo', 'fa-cake-candles'], inactive: ['Relance client inactif', 'fa-user-clock'],
    receipt: ['Reçu après paiement', 'fa-receipt'], payment_link: ['Lien de paiement', 'fa-link'], recall: ['Rappel de lot', 'fa-triangle-exclamation'], unpaid: ['Relance paiement à crédit', 'fa-hand-holding-dollar'], preorder_ready: ['Précommande prête (livraison)', 'fa-calendar-check'], custom: ['Message libre', 'fa-comment'] };
  const VARS = '{prenom} {commande} {total} {lien} {avis} {boutique} {code} {remise} {jours} {adresse} {libelle} {date}';

  EXT.pages.message_queue = {
    title: 'Messages automatiques',
    async render(host, app, tab = 'pending') {
      X.loading(host);
      const [{ data: s, error }, { data: list, error: e2 }, cfg] = await Promise.all([app.sb.from('message_settings').select('*').limit(1).maybeSingle(),
        app.sb.from('customer_messages').select('*,customers(full_name)').in('status', tab === 'pending' ? ['pending'] : tab === 'sent' ? ['sent'] : ['skipped', 'failed']).order('created_at', { ascending: false }).limit(200),
        app.sb.functions.invoke('myra-notify', { body: { action: 'config' } }).catch(() => ({ data: null }))]);
      if (error || e2) return X.errorPanel(host, error || e2);
      const set = s || { mode: 'manual', channel: 'whatsapp', enabled: {}, templates: {} }; const api = cfg?.data || {};
      const { count: pending } = await app.sb.from('customer_messages').select('id', { count: 'exact', head: true }).eq('status', 'pending');
      host.innerHTML = X.head('Messages automatiques', 'L’application prépare les bons messages au bon moment : confirmation, livraison, avis, anniversaire, relance. Vous gardez la main.')
        + `<div class="ext-alert ${set.mode === 'auto' && (api[set.channel]) ? 'info' : 'warn'}"><i class="fa-solid fa-${set.mode === 'auto' ? 'robot' : 'hand-pointer'}"></i><span><b>${set.mode === 'auto' ? `Envoi automatique par ${set.channel === 'sms' ? 'SMS' : 'WhatsApp'}` : 'Envoi en un toucher'}</b><small>${set.mode === 'auto' ? (api[set.channel] ? 'Les messages partent seuls toutes les 10 minutes (de 7 h à 21 h).' : 'Service pas encore configuré dans Supabase : les messages restent ici, envoyez-les en un toucher.') : 'Touchez « Envoyer » : WhatsApp s’ouvre avec le message prêt, il suffit d’appuyer sur la flèche.'}</small></span></div>`
        + `<div class="v48-tabs" role="tablist">${[['pending', `À envoyer (${pending || 0})`], ['sent', 'Envoyés'], ['other', 'Ignorés / échecs'], ['settings', 'Réglages']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}">${l}</button>`).join('')}</div><div id="mqBody"></div>`;
      host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => EXT.pages.message_queue.render(host, app, b.dataset.tab));
      const body = host.querySelector('#mqBody');
      if (tab !== 'settings') {
        body.innerHTML = (list || []).length ? (list || []).map(m => `<div class="mq-row" data-id="${m.id}"><span class="mq-ico"><i class="fa-solid ${(KIND[m.kind] || KIND.custom)[1]}"></i></span>
            <div class="mq-txt"><b>${esc(m.customers?.full_name || m.phone)}</b> <small class="muted">${esc((KIND[m.kind] || KIND.custom)[0])}, ${fdate(m.created_at)}${m.sent_at ? ', envoyé le ' + fdate(m.sent_at) : ''}${m.error ? ', ' + esc(m.error) : ''}</small><p>${esc(m.body)}</p></div>
            ${m.status === 'pending' ? `<div class="mq-act"><a class="btn primary sm" target="_blank" rel="noopener" data-send href="https://wa.me/${X.waNumber(m.phone)}?text=${encodeURIComponent(m.body)}"><i class="fa-brands fa-whatsapp"></i> Envoyer</a><button type="button" class="btn light sm" data-skip>Ignorer</button></div>`
              : m.status !== 'sent' ? '<div class="mq-act"><button type="button" class="btn light sm" data-retry>Remettre à envoyer</button></div>' : ''}</div>`).join('')
          : `<div class="empty"><span class="empty-ico"><i class="fa-solid fa-envelope-open"></i></span><b>${tab === 'pending' ? 'Aucun message en attente' : 'Rien ici'}</b><p>${tab === 'pending' ? 'Les messages apparaissent quand une commande avance, chaque matin pour les anniversaires et les relances.' : ''}</p></div>`;
        const mark = async (el, status) => { const { error: er } = await app.sb.rpc('mark_customer_message', { p_id: el.closest('[data-id]').dataset.id, p_status: status }); if (er) return app.toast(X.explain(er), true); el.closest('[data-id]').remove(); };
        body.querySelectorAll('[data-send]').forEach(a => a.addEventListener('click', () => setTimeout(() => mark(a, 'sent'), 300)));
        body.querySelectorAll('[data-skip]').forEach(b => b.onclick = () => mark(b, 'skipped'));
        body.querySelectorAll('[data-retry]').forEach(b => b.onclick = () => mark(b, 'pending'));
        return;
      }
      const T = set.templates || {};
      const DEF = { order_confirmed: 'Bonjour {prenom} ! Votre commande {commande} ({total}) est confirmée. Suivez-la ici : {lien}. Les saveurs de Myra', order_ready: 'Bonjour {prenom}, votre commande {commande} est prête ! Vous pouvez venir la récupérer{adresse}. À très vite, Les saveurs de Myra',
        out_for_delivery: 'Bonjour {prenom}, votre commande {commande} est en route. Suivez votre livreur ici : {lien}', delivered: 'Merci {prenom} pour votre commande {commande} ! Votre avis compte beaucoup pour nous (1 minute) : {avis}',
        inactive: 'Bonjour {prenom}, cela fait un moment ! Nos marinades faites maison vous attendent : {boutique}. Les saveurs de Myra', birthday: 'Joyeux anniversaire {prenom} ! Les saveurs de Myra vous offrent -{remise} % avec le code {code}, valable {jours} jours : {boutique}',
        receipt: 'Merci {prenom} pour votre achat chez Les saveurs de Myra ! Votre reçu : {lien}', payment_link: 'Bonjour {prenom}, voici le lien pour régler {libelle} ({total}) en toute sécurité : {lien}',
        unpaid: 'Bonjour {prenom}, petit rappel : il reste {total} à régler pour votre achat {commande} (paiement prévu le {date}). Vous pouvez payer ici en toute sécurité : {lien}. Merci pour votre confiance, Les saveurs de Myra',
        preorder_ready: 'Bonjour {prenom}, bonne nouvelle : votre précommande {commande} est prête ! Nous vous la livrons très vite. Suivez-la ici : {lien}. Les saveurs de Myra' };
      const hasUnpaid = 'unpaid_default_days' in set; // V63 : réglages des relances, présents après la migration myra_v64
      body.innerHTML = `<form id="mqSet"><section class="card"><div class="card-head"><h3><i class="fa-solid fa-sliders"></i> Mode d’envoi</h3></div><div class="form-grid">
          <label class="field">Mode<select name="mode"><option value="manual" ${set.mode !== 'auto' ? 'selected' : ''}>En un toucher (WhatsApp de l’équipe)</option><option value="auto" ${set.mode === 'auto' ? 'selected' : ''}>Automatique (API)</option></select></label>
          <label class="field">Canal automatique<select name="channel"><option value="whatsapp" ${set.channel !== 'sms' ? 'selected' : ''}>WhatsApp Business ${api.whatsapp ? 'configuré' : '(non configuré)'}</option><option value="sms" ${set.channel === 'sms' ? 'selected' : ''}>SMS ${api.sms ? 'configuré' : '(non configuré)'}</option></select></label>
          <label class="field">Relancer un client sans achat depuis (jours)<input name="inactive_days" type="number" min="15" max="365" value="${set.inactive_days || 45}"></label>
          <label class="field">Remise d’anniversaire (%)<input name="birthday_discount" type="number" min="1" max="50" step="1" value="${Number(set.birthday_discount || 10)}"></label>
          <label class="field">Validité du code d’anniversaire (jours)<input name="birthday_valid_days" type="number" min="1" max="60" value="${set.birthday_valid_days || 14}"></label>
          <label class="field">Adresse du site<input name="site_url" type="url" value="${esc(set.site_url || 'https://lessaveursdemyra.vercel.app')}"></label>
          ${hasUnpaid ? `<label class="field">Vente à crédit : paiement promis après (jours)<input name="unpaid_default_days" type="number" min="0" max="90" value="${Number(set.unpaid_default_days ?? 7)}"></label>
          <label class="field">Relancer de nouveau après (jours)<input name="unpaid_repeat_days" type="number" min="2" max="60" value="${Number(set.unpaid_repeat_days ?? 7)}"></label>
          <label class="field">Nombre de relances au plus<input name="unpaid_max" type="number" min="1" max="10" value="${Number(set.unpaid_max ?? 3)}"></label>` : ''}</div>
          <p class="muted small">Pensez à renseigner la date d’anniversaire dans la fiche des clients.</p></section>
        <section class="card"><div class="card-head"><h3><i class="fa-solid fa-pen"></i> Messages</h3></div><p class="muted small">Mots remplacés automatiquement : ${esc(VARS)}</p>
          ${Object.keys(DEF).map(k => `<div class="mq-tpl"><label class="mq-on"><input type="checkbox" name="on_${k}" ${(set.enabled || {})[k] !== false && !(k === 'receipt' && (set.enabled || {})[k] !== true) ? 'checked' : ''}> <b>${esc(KIND[k][0])}</b></label><textarea name="tpl_${k}" rows="2" maxlength="900">${esc(T[k] || DEF[k])}</textarea></div>`).join('')}</section>
        <div class="v48-actions"><button class="btn primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> Enregistrer</button></div></form>
        <section class="card"><div class="card-head"><h3><i class="fa-solid fa-plug"></i> Activer l’envoi automatique</h3></div><p class="muted">WhatsApp : dans Supabase › Edge Functions › Secrets, ajoutez <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_ID</code> et <code>WHATSAPP_NOTIFY_TEMPLATE</code> (modèle approuvé par Meta avec une variable, ex. « Message de Les saveurs de Myra : {{1}} Merci de votre confiance. »).<br>SMS : <code>TWILIO_ACCOUNT_SID</code>, <code>TWILIO_AUTH_TOKEN</code>, <code>TWILIO_FROM</code>. Ne communiquez jamais ces clés par message.</p></section>`;
      body.querySelector('#mqSet').onsubmit = async e => { e.preventDefault(); const f = e.target.elements; const enabled = {}, templates = {};
        Object.keys(DEF).forEach(k => { enabled[k] = f['on_' + k].checked; const v = f['tpl_' + k].value.trim(); if (v && v !== DEF[k]) templates[k] = v; });
        const row = { mode: f.mode.value, channel: f.channel.value, inactive_days: Number(f.inactive_days.value), birthday_discount: Number(f.birthday_discount.value), birthday_valid_days: Number(f.birthday_valid_days.value), site_url: f.site_url.value.replace(/\/$/, ''), enabled, templates, updated_at: new Date().toISOString() };
        if (hasUnpaid) Object.assign(row, { unpaid_default_days: Number(f.unpaid_default_days.value), unpaid_repeat_days: Number(f.unpaid_repeat_days.value), unpaid_max: Number(f.unpaid_max.value) });
        const { error: er } = await app.sb.from('message_settings').upsert({ id: true, ...row }); if (er) return app.toast(X.explain(er), true);
        if (row.mode === 'auto' && !api[row.channel]) app.toast('Enregistré. Le service ' + (row.channel === 'sms' ? 'SMS' : 'WhatsApp') + ' n’est pas encore configuré : les messages restent à envoyer en un toucher.', true); else app.toast('Réglages enregistrés.'); };
    }
  };

  /* Tableau de bord : messages en attente */
  X.on('dashboard', async slot => {
    if (!slot) return; const app = A(); if (!['owner', 'admin', 'manager', 'sales'].includes(app.state.profile?.role)) return;
    try { const { count } = await app.sb.from('customer_messages').select('id', { count: 'exact', head: true }).eq('status', 'pending'); if (!count) return;
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert info';
      el.innerHTML = `<i class="fa-solid fa-comment-dots" aria-hidden="true"></i><span><b>${count} message${count > 1 ? 's' : ''} client${count > 1 ? 's' : ''} à envoyer</b><small>Confirmations, livraisons, anniversaires, relances</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => app.navigate('message_queue'); slot.append(el); } catch (_) {}
  });
})();
