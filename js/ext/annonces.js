/* V72 : Avis et annonces de la boutique en ligne.
   Avis importants affichés aux clients à l'ouverture de la boutique (promotion, événement, information, alerte),
   et réglages des rappels de panier non validé. Lecture pour le vendeur, modification pour le propriétaire, l'administrateur et le gérant. */
(() => {
  const X = window.MyraX, { EXT, esc } = X;
  X.menu('RELATION CLIENT', [['shop_notices', 'Avis et annonces', 'fa-bullhorn']], 2);
  const KIND = { promo: ['Promotion', 'fa-gift'], event: ['Événement', 'fa-calendar-check'], info: ['Information', 'fa-bullhorn'], alert: ['Alerte', 'fa-triangle-exclamation'] };
  const TARGET = [['shop', 'Voir la boutique'], ['cart', 'Ouvrir le panier du client'], ['whatsapp', 'Nous écrire sur WhatsApp'], ['none', 'Aucun bouton']];
  const day = v => new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const local = v => { if (!v) return ''; const d = new Date(v); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  const promoOk = p => p && p.is_active && (!p.starts_at || new Date(p.starts_at) <= new Date()) && (!p.ends_at || new Date(p.ends_at) > new Date()) && (p.max_uses == null || p.uses_count < p.max_uses);
  function state(n, promo) {
    const now = new Date();
    if (!n.is_active) return ['Retiré', 'off'];
    if (n.ends_at && new Date(n.ends_at) <= now) return ['Terminé', 'off'];
    if (n.promo_id && !promoOk(promo)) return ['Promotion terminée', 'off'];
    if (n.starts_at && new Date(n.starts_at) > now) return ['Programmé', 'warn'];
    return ['En ligne', 'on'];
  }

  EXT.pages.shop_notices = {
    title: 'Avis et annonces',
    async render(host, app) {
      const edit = ['owner', 'admin', 'manager'].includes(app.state.profile?.role) || window.MyraPerm?.all?.();
      const ask = (msg, opts) => window.MyraUI?.confirm ? window.MyraUI.confirm(msg, opts) : Promise.resolve(window.confirm(msg));
      host.innerHTML = X.head('Avis et annonces', 'Avis importants montrés aux clients à l’ouverture de la boutique en ligne : promotion en cours, événement, information pratique. Chaque client voit un avis une seule fois ; il le retrouve ensuite dans le bouton « Annonces » de la boutique. Un avis modifié est montré de nouveau.', edit ? '<button type="button" class="btn primary" id="snAdd"><i class="fa-solid fa-plus"></i> Nouvel avis</button>' : '')
        + '<div id="snList" class="sn-list"></div><section class="card" id="snCart"></section>';
      const box = host.querySelector('#snList');
      let rows = [], promos = [], shop = {}, company = {};

      const ctx = () => ({ phone: company.phone || shop.whatsapp, email: company.email, wa: (shop.whatsapp || company.phone) ? 'https://wa.me/' + String(shop.whatsapp || company.phone).replace(/\D/g, '').replace(/^0/, '242') : '' });
      const asNotice = (n, promo) => ({ ...n, promo: promo ? { name: promo.name, code: promo.code, type: promo.discount_type, value: promo.discount_value, min_order: promo.min_order_amount, ends_at: promo.ends_at } : null });
      function preview(n, back) {
        const p = promos.find(x => x.id === n.promo_id);
        const m = X.modal('Aperçu de l’avis', `<p class="muted sn-prev-note">Voici ce que voit le client à l’ouverture de la boutique.</p><div class="avis-ov is-preview">${window.MyraNotice.html(asNotice(n, p), ctx())}</div>`, back ? '<button type="button" class="btn primary" data-back>Revenir au formulaire</button>' : '<button type="button" class="btn primary" data-close>Fermer</button>');
        m.el.classList.add('sn-prev');
        m.el.querySelector('[data-back]')?.addEventListener('click', back);
        m.el.querySelectorAll('.avis button, .avis a').forEach(b => { b.addEventListener('click', e => e.preventDefault()); b.tabIndex = -1; });
      }

      function card(n) {
        const p = promos.find(x => x.id === n.promo_id); const [st, cls] = state(n, p); const [kl, ki] = KIND[n.kind] || KIND.info;
        const period = [n.starts_at ? 'du ' + day(n.starts_at) : 'dès maintenant', n.ends_at ? 'au ' + day(n.ends_at) : 'sans date de fin'].join(' ');
        return `<article class="sn-card sn-${esc(n.kind)} ${cls === 'off' ? 'is-off' : ''}" data-id="${n.id}">
          <span class="nc-av big sn-av" aria-hidden="true"><i class="fa-solid ${ki}"></i></span>
          <div class="sn-body">
            <div class="sn-top"><span class="sn-kind">${esc(kl)}</span><span class="sn-state ${cls}">${esc(st)}</span></div>
            <h3>${esc(n.title)}</h3>
            <p class="sn-text">${esc(String(n.body).replace(/\*\*/g, ''))}</p>
            <p class="sn-meta"><i class="fa-regular fa-calendar"></i> ${esc(period.charAt(0).toUpperCase() + period.slice(1))}${p ? `, code <b>${esc(p.code)}</b>` : ''}</p>
            <div class="dzc-act">
              <button type="button" class="dzc-link" data-prev>Aperçu</button>
              ${edit ? `<button type="button" class="dzc-link" data-ed>Modifier</button><button type="button" class="dzc-link is-soft" data-on>${n.is_active ? 'Retirer' : 'Remettre en ligne'}</button>` : ''}
            </div>
          </div>
          ${edit ? `<button type="button" class="dzc-x" data-del title="Supprimer l’avis" aria-label="Supprimer ${esc(n.title)}"><i class="fa-solid fa-xmark"></i></button>` : ''}
        </article>`;
      }

      async function load() {
        if (!rows.length) X.loading(box);
        const [r1, r2, r3, r4] = await Promise.all([
          app.sb.from('shop_notices').select('*').order('is_active', { ascending: false }).order('priority', { ascending: false }).order('created_at', { ascending: false }),
          app.sb.from('promo_campaigns').select('id,name,code,discount_type,discount_value,min_order_amount,starts_at,ends_at,is_active,max_uses,uses_count').order('created_at', { ascending: false }),
          app.sb.from('shop_settings').select('whatsapp,cart_reminder_enabled,cart_reminder_after_min,cart_reminder_every_min,cart_reminder_max').limit(1).maybeSingle(),
          app.sb.from('company_settings').select('phone,email').order('created_at').limit(1).maybeSingle()]);
        if (r1.error) return X.errorPanel(box, r1.error);
        rows = r1.data || []; promos = r2.data || []; shop = r3.data || {}; company = r4.data || {};
        box.innerHTML = rows.map(card).join('') || `<section class="card sn-empty"><span class="nc-av big" aria-hidden="true"><i class="fa-solid fa-bullhorn"></i></span><b>Aucun avis pour le moment</b><p class="muted">${edit ? 'Créez un avis pour annoncer une promotion, un événement ou une information importante à vos clients.' : 'Les avis créés par la direction apparaîtront ici.'}</p></section>`;
        box.querySelectorAll('[data-id]').forEach(el => bind(el, rows.find(x => x.id === el.dataset.id)));
        if (!host.querySelector('#snCartForm')) cartCard();
      }

      function bind(el, n) {
        el.querySelector('[data-prev]').onclick = () => preview(n);
        if (!edit) return;
        el.querySelector('[data-ed]').onclick = () => form(n);
        el.querySelector('[data-on]').onclick = async () => {
          const { error } = await app.sb.from('shop_notices').update({ is_active: !n.is_active }).eq('id', n.id);
          if (error) return app.toast(X.explain(error), true); app.toast(n.is_active ? 'Avis retiré de la boutique.' : 'Avis remis en ligne.'); load();
        };
        el.querySelector('[data-del]').onclick = async () => {
          if (!(await ask(`Supprimer l’avis « ${n.title} » ? Il disparaît de la boutique. Pour le garder sans l’afficher, choisissez plutôt « Retirer ».`, { title: 'Supprimer l’avis', confirmText: 'Supprimer' }))) return;
          const { error } = await app.sb.from('shop_notices').delete().eq('id', n.id); if (error) return app.toast(X.explain(error), true);
          app.toast('Avis supprimé.'); load();
        };
      }

      function form(n = {}) {
        const live = promos.filter(p => promoOk(p) || p.id === n.promo_id);
        const m = X.modal(n.id ? 'Modifier l’avis' : 'Nouvel avis', `<div class="form-grid">
          <label class="field">Type<select name="kind">${Object.entries(KIND).map(([k, [l]]) => `<option value="${k}" ${(n.kind || 'promo') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field">Promotion liée (facultatif)<select name="promo_id"><option value="">Aucune</option>${live.map(p => `<option value="${p.id}" ${n.promo_id === p.id ? 'selected' : ''}>${esc(p.name)}, code ${esc(p.code)}${promoOk(p) ? '' : ' (terminée)'}</option>`).join('')}</select></label>
          <label class="field full-span">Titre<input name="title" required minlength="2" maxlength="90" value="${esc(n.title || '')}" placeholder="Ex. : 50 % sur toute la boutique pour Noël"></label>
          <label class="field full-span">Texte de l’avis<textarea name="body" rows="6" required minlength="2" maxlength="1500" placeholder="Ex. : Pour les fêtes, profitez de **50 % de remise** sur toutes nos marinades dès 10 000 FCFA d’achats.">${esc(n.body || '')}</textarea><small class="muted">Pour mettre des mots en gras, entourez les de deux étoiles : **comme ceci**. Laissez une ligne vide entre deux paragraphes. Avec une promotion liée, son code et ses conditions s’affichent automatiquement.</small></label>
          <label class="field">Bouton<select name="button_target">${TARGET.map(([k, l]) => `<option value="${k}" ${(n.button_target || 'shop') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field">Texte du bouton (facultatif)<input name="button_label" maxlength="40" value="${esc(n.button_label || '')}" placeholder="Ex. : Profiter de l’offre"></label>
          <label class="field">Début (vide = dès maintenant)<input name="starts_at" type="datetime-local" value="${local(n.starts_at)}"></label>
          <label class="field">Fin (vide = sans date de fin)<input name="ends_at" type="datetime-local" value="${local(n.ends_at)}"></label>
          <label class="field">Ordre d’affichage (le plus grand passe en premier)<input name="priority" type="number" min="0" max="100" value="${Number(n.priority || 0)}"></label>
          <label class="field sn-check"><input type="checkbox" name="is_active" ${n.id ? (n.is_active ? 'checked' : '') : 'checked'}><span>Avis en ligne dans la boutique</span></label></div>`,
          '<button type="button" class="btn light" data-prevform>Aperçu</button><button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true, wide: true });
        const f = m.el.elements;
        const read = () => ({ kind: f.kind.value, title: f.title.value.trim().replace(/\s+/g, ' '), body: f.body.value.trim(), promo_id: f.promo_id.value || null,
          button_target: f.button_target.value, button_label: f.button_label.value.trim() || null,
          starts_at: f.starts_at.value ? new Date(f.starts_at.value).toISOString() : null, ends_at: f.ends_at.value ? new Date(f.ends_at.value).toISOString() : null,
          priority: Math.max(0, Math.min(100, Number(f.priority.value || 0))), is_active: f.is_active.checked });
        f.promo_id.onchange = () => { if (f.promo_id.value && f.kind.value !== 'promo') f.kind.value = 'promo'; };
        m.el.querySelector('[data-prevform]').onclick = () => {
          const row = read(); if (!row.title || !row.body) return app.toast('Écrivez un titre et un texte pour voir l’aperçu.', true);
          const draft = { ...n, ...row }; preview(draft, () => form(draft));
        };
        m.el.onsubmit = async e => {
          e.preventDefault(); const row = read();
          if (row.title.length < 2 || row.body.length < 2) return app.toast('Écrivez un titre et un texte.', true);
          if (row.starts_at && row.ends_at && new Date(row.ends_at) <= new Date(row.starts_at)) return app.toast('La fin doit venir après le début.', true);
          const { error } = n.id ? await app.sb.from('shop_notices').update(row).eq('id', n.id) : await app.sb.from('shop_notices').insert(row);
          if (error) return app.toast(X.explain(error), true);
          m.close(); app.toast(n.id ? 'Avis enregistré. Les clients qui l’avaient fermé le verront de nouveau.' : row.is_active ? 'Avis créé : il est en ligne dans la boutique.' : 'Avis créé, pas encore en ligne.'); load();
        };
      }

      function cartCard() {
        const s = shop; const max = Number(s.cart_reminder_max ?? 3);
        host.querySelector('#snCart').innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-basket-shopping"></i> Rappels de panier non validé</h3></div>
          <p class="muted">Quand un client laisse des produits dans son panier sans envoyer sa commande, la boutique lui affiche un avis important pour l’inviter à la finaliser. Le rappel s’affiche seulement dans la boutique, sur son téléphone ou son ordinateur, tant que la page est ouverte ou à sa visite suivante. Aucun SMS, mail ni message WhatsApp n’est envoyé. Le client peut fermer le rappel ou demander à ne plus être rappelé pour ce panier.</p>
          <form id="snCartForm" class="form-grid">
            <label class="field full-span sn-check"><input type="checkbox" name="on" ${s.cart_reminder_enabled !== false ? 'checked' : ''} ${edit ? '' : 'disabled'}><span>Afficher les rappels de panier</span></label>
            <label class="field">Premier rappel après (minutes)<input name="after" type="number" min="5" max="1440" step="5" value="${Number(s.cart_reminder_after_min ?? 30)}" ${edit ? '' : 'disabled'}></label>
            <label class="field">Puis un rappel toutes les (minutes)<input name="every" type="number" min="5" max="1440" step="5" value="${Number(s.cart_reminder_every_min ?? 10)}" ${edit ? '' : 'disabled'}></label>
            <label class="field">Nombre de rappels par panier<select name="max" ${edit ? '' : 'disabled'}>${[[1, '1 rappel'], [2, '2 rappels'], [3, '3 rappels'], [5, '5 rappels'], [0, 'Sans limite']].map(([v, l]) => `<option value="${v}" ${max === v ? 'selected' : ''}>${l}</option>`).join('')}${[0, 1, 2, 3, 5].includes(max) ? '' : `<option value="${max}" selected>${max} rappels</option>`}</select></label>
            ${edit ? '<div class="field"><button class="btn primary" type="submit">Enregistrer</button></div>' : ''}</form>
          <p class="muted sn-cart-sum" id="snCartSum"></p>`;
        const fm = host.querySelector('#snCartForm');
        const hm = min => { const h = 10 + Math.floor(min / 60), m = min % 60; return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`; };
        const sum = () => {
          const f = fm.elements, n = Number(f.max.value), a = Number(f.after.value) || 30, ev = Number(f.every.value) || 10; const out = host.querySelector('#snCartSum');
          if (!f.on.checked) { out.textContent = 'Les rappels sont désactivés.'; return; }
          const times = Array.from({ length: n ? Math.min(n, 3) : 3 }, (_, i) => hm(a + i * ev));
          const list = times.length > 1 ? times.slice(0, -1).join(', ') + ' et ' + times[times.length - 1] : times[0];
          out.textContent = `Exemple : un client remplit son panier à 10 h sans commander. Il verra ${n === 1 ? 'un rappel à' : 'des rappels à'} ${list}${n === 0 ? ', puis toutes les ' + ev + ' minutes tant que le panier n’est pas validé.' : n > 3 ? ', et ainsi de suite jusqu’à ' + n + ' rappels.' : ', puis plus rien pour ce panier.'}`;
        };
        fm.addEventListener('input', sum); sum();
        fm.onsubmit = async e => {
          e.preventDefault(); const f = fm.elements; const row = { cart_reminder_enabled: f.on.checked, cart_reminder_after_min: Math.max(5, Math.min(1440, Number(f.after.value) || 30)), cart_reminder_every_min: Math.max(5, Math.min(1440, Number(f.every.value) || 10)), cart_reminder_max: Number(f.max.value), updated_at: new Date().toISOString() };
          const { error } = await app.sb.from('shop_settings').update(row).eq('id', true);
          if (error) return app.toast(X.explain(error), true); Object.assign(shop, row); app.toast('Réglages des rappels enregistrés.');
        };
      }

      host.querySelector('#snAdd')?.addEventListener('click', () => form());
      load();
    }
  };
})();
