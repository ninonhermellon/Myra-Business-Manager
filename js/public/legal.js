/* Pages légales (mentions légales, conditions de vente) : les informations viennent de la base, jamais du code.
   Mentions légales : get_public_legal() (paramètres de l'entreprise). V91 : une information absente n'est plus affichée (plus de « Non renseigné »).
   Conditions de vente : get_public_catalog() (minimum de commande, livraison, retrait, horaires, moyens de paiement). */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)).replace(/ | /g, ' ') + ' FCFA';
  const phoneFr = ph => { let d = String(ph || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('242') && d.length === 12) d = d.slice(3);
    return d.length === 9 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7)}` : String(ph || ''); };
  const tel = p => { const d = String(p || '').replace(/[^\d+]/g, ''); return d.startsWith('+') ? d : d.startsWith('00') ? '+' + d.slice(2) : d.startsWith('242') ? '+' + d : '+242' + d; };
  const cfg = window.MYRA_CONFIG || {};
  const sb = window.supabase && cfg.SUPABASE_URL ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

  /* ---------- Mentions légales ---------- */
  const id = document.getElementById('mlId');
  if (id) {
    const NR = '<span class="nr">Non renseigné</span>';
    const paint = d => {
      const rows = [
        ['Nom', esc(d.name)],
        ['Forme juridique', esc(d.legal_form)],
        ['Capital social', esc(d.share_capital)],
        ['RCCM', esc(d.rccm)],
        ['NIU', esc(d.niu)],
        ['Adresse', esc(d.address)],
        ['Téléphone', d.phone ? `<a href="tel:${esc(tel(d.phone))}">${esc(phoneFr(d.phone))}</a>` : ''],
        ['WhatsApp', d.whatsapp ? `<a href="https://wa.me/${esc(String(d.whatsapp).replace(/\D/g, ''))}" target="_blank" rel="noopener">${esc(phoneFr(d.whatsapp))}</a>` : ''],
        ['E-mail', d.email ? `<a href="mailto:${esc(d.email)}">${esc(d.email)}</a>` : ''],
        ['Directeur de la publication', esc(d.director)],
        ['Horaires', esc(d.hours)]];
      id.innerHTML = rows.filter(([, v]) => v && String(v).trim()).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') || `<dt>Informations</dt><dd>${NR}</dd>`;
    };
    const fail = () => { id.innerHTML = '<dt>Informations</dt><dd>Momentanément indisponibles. Nos coordonnées sont en bas de la page.</dd>'; };
    if (!sb) fail();
    else sb.rpc('get_public_legal').then(({ data, error }) => { if (error || !data) fail(); else paint(data); }, fail);
  }

  /* ---------- Conditions de vente ---------- */
  const pay = document.getElementById('cgPay');
  if (pay) {
    const apply = d => {
      const s = d?.shop || {}, saspay = Array.isArray(s.saspay) ? s.saspay : [];
      const val = { min_order: Number(s.min_order) ? money(s.min_order) : '', free_delivery_from: Number(s.free_delivery_from) ? money(s.free_delivery_from) : '',
        delivery: s.delivery || '', pickup_address: s.pickup !== false ? (s.pickup_address || '') : '', hours: s.hours || '' };
      document.querySelectorAll('[data-shop]').forEach(e => { e.textContent = val[e.dataset.shop] || ''; });
      document.querySelectorAll('[data-if]').forEach(e => { e.hidden = !val[e.dataset.if]; });
      const L = [s.cash_on_delivery !== false && 'À la livraison : en espèces ou par Mobile Money au livreur.',
        (s.momo_code || saspay.includes('mtn_momo')) && 'MTN Mobile Money, au moment de la commande.',
        (s.airtel_code || saspay.includes('airtel_money')) && 'Airtel Money, au moment de la commande.',
        (s.card || saspay.includes('card')) && 'Carte bancaire, sur la page sécurisée de notre partenaire de paiement.',
        saspay.length && 'Le paiement en ligne est assuré par notre partenaire SasPay.'].filter(Boolean);
      pay.innerHTML = L.length ? L.map(x => `<li>${esc(x)}</li>`).join('') : '<li>Les moyens de paiement vous sont indiqués lors de la commande.</li>';
      const z = document.getElementById('cgZones'), zones = Array.isArray(d?.zones) ? d.zones : [];
      if (z && zones.length) { z.innerHTML = zones.map(x => `<li>${esc(x.name)} : ${Number(x.fee) ? money(x.fee) : 'livraison offerte'}${Array.isArray(x.areas) && x.areas.length ? ` (${esc(x.areas.slice(0, 12).join(', '))}${x.areas.length > 12 ? ', …' : ''})` : ''}</li>`).join(''); z.hidden = false; }
    };
    let cached = null; try { cached = JSON.parse(localStorage.getItem('myra_shop_catalog') || 'null'); } catch (_) {}
    if (cached) apply(cached);
    if (sb) sb.rpc('get_public_catalog').then(({ data }) => { if (data) apply(data); else if (!cached) apply({}); }, () => { if (!cached) apply({}); });
    else if (!cached) apply({});
  }
})();
