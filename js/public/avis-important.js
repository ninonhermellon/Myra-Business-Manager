/* V72 : présentation commune d'un « Avis important » (boutique en ligne et aperçu dans la gestion).
   Mise en page du modèle choisi : grand titre « Avis important », encadré blanc, mots clés en gras, contact en bas.
   Le texte est toujours échappé ; seul **texte** devient du gras. Aucune adresse ni aucun lien n'est pris dans le texte. */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n || 0)) + ' FCFA';
  const rich = t => String(t || '').trim().split(/\n\s*\n/).map(p => `<p>${esc(p.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>`).join('');
  const day = v => new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  /* Numéro du Congo lisible : +242 06 900 70 22 */
  const phone = p => { const d = String(p || '').replace(/\D/g, ''); const m = d.match(/^(?:242)?(0\d)(\d{3})(\d{2})(\d{2})$/); return m ? `+242 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : String(p || ''); };
  const KINDS = {
    promo: ['Promotion', 'fa-tag'], event: ['Événement', 'fa-calendar-check'], info: ['Information', 'fa-circle-info'],
    alert: ['Alerte', 'fa-triangle-exclamation'], cart: ['Votre panier', 'fa-basket-shopping']
  };
  const promoLine = pr => {
    if (!pr) return '';
    const what = pr.type === 'percent' ? `${Number(pr.value)} % de remise` : `${money(pr.value)} de remise`;
    return [what, Number(pr.min_order) ? `dès ${money(pr.min_order)} d’achats` : '', pr.ends_at ? `jusqu’au ${day(pr.ends_at)}` : ''].filter(Boolean).join(', ');
  };
  const defaultLabel = n => n.button_label || ({ promo: 'Profiter de l’offre', event: 'Voir la boutique', cart: 'Finaliser ma commande' }[n.kind] || 'Voir la boutique');

  /* n : { kind, title, body, promo, button_label, button_target, step }, ctx : { phone, email, wa } */
  function html(n, ctx = {}) {
    const k = KINDS[n.kind] ? n.kind : 'info';
    const target = n.button_target || 'shop';
    const main = target === 'none' ? '' : `<button type="button" class="avis-btn" data-avis-go="${esc(target)}">${esc(defaultLabel(n))} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>`;
    const contact = ctx.wa ? `<a class="avis-contact" href="${esc(ctx.wa)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> ${esc(phone(ctx.phone) || 'WhatsApp')}</a>`
      : ctx.phone ? `<a class="avis-contact" href="tel:${esc(String(ctx.phone).replace(/[^\d+]/g, ''))}"><i class="fa-solid fa-phone" aria-hidden="true"></i> ${esc(phone(ctx.phone))}</a>`
      : ctx.email ? `<a class="avis-contact" href="mailto:${esc(ctx.email)}"><i class="fa-solid fa-envelope" aria-hidden="true"></i> ${esc(ctx.email)}</a>` : '';
    return `<div class="avis avis-${k}" role="dialog" aria-modal="true" aria-labelledby="avisTitle">
      <span class="avis-blob b1" aria-hidden="true"></span><span class="avis-blob b2" aria-hidden="true"></span><span class="avis-blob b3" aria-hidden="true"></span>
      <button type="button" class="avis-x" data-avis-close aria-label="Fermer l’avis"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      <div class="avis-head" aria-hidden="true"><span class="avis-k1">Avis</span><span class="avis-k2">important</span></div>
      <span class="avis-bell" aria-hidden="true"><i class="fa-solid fa-bell"></i><em>!</em></span>
      <div class="avis-card">
        <span class="avis-kind"><i class="fa-solid ${KINDS[k][1]}" aria-hidden="true"></i> ${esc(KINDS[k][0])}${n.step ? `, ${esc(n.step)}` : ''}</span>
        <h2 id="avisTitle" class="avis-title"><span class="sr">Avis important : </span>${esc(n.title)}</h2>
        <div class="avis-body">${n.bodyHtml || rich(n.body)}</div>
        ${n.promo?.code ? `<div class="avis-promo"><span>Code à saisir à la commande</span><b>${esc(n.promo.code)}</b><button type="button" data-avis-copy="${esc(n.promo.code)}"><i class="fa-solid fa-copy" aria-hidden="true"></i> Copier</button></div><p class="avis-cond">${esc(promoLine(n.promo))}</p>` : ''}
        <div class="avis-acts">${main}<button type="button" class="avis-later" data-avis-close>${main ? 'Plus tard' : 'J’ai compris'}</button></div>
        ${n.footHtml || '<p class="avis-thanks">Merci de votre confiance.</p>'}
      </div>
      ${contact}
    </div>`;
  }
  window.MyraNotice = { html, rich, esc, money, phone, KINDS, promoLine };   // V80 : nom propre, ne remplace plus window.MyraAvis (avis clients)
})();
