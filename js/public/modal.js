/* Fenêtres modales du site public (boutique, accueil de la marque, suivi de commande…).
   Elles remplacent les alertes du navigateur (alert, confirm) et servent aux choix « une option parmi plusieurs » :
   titre, sous-titre, bouton fermer carré, cartes d'options avec pastille « Sélectionner », pied « Annuler » / « Valider ».
   Aucune donnée n'est envoyée : ce module ne fait que de l'affichage. */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TONE = { ok: 'fa-circle-check', warn: 'fa-triangle-exclamation', bad: 'fa-circle-xmark', info: 'fa-circle-info' };
  let layer = null, lastFocus = null, onDismiss = null;

  function host() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div'); layer.id = 'mdLayer'; document.body.appendChild(layer);
    return layer;
  }
  const closeX = '<button type="button" class="md-x" data-md-close aria-label="Fermer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';

  /* Ouvre une fenêtre. body et foot sont du HTML déjà échappé par l'appelant. */
  function open({ title = '', sub = '', body = '', foot = '', cls = '', label = '', dismiss = null } = {}) {
    const h = host(); lastFocus = document.activeElement; onDismiss = dismiss;
    const id = 'md' + Math.random().toString(36).slice(2, 8);
    h.innerHTML = `<div class="md-ov" data-md-close></div>
      <div class="md ${esc(cls)}" role="dialog" aria-modal="true" ${title ? `aria-labelledby="${id}"` : `aria-label="${esc(label || 'Fenêtre')}"`}>
        <div class="md-head"><div>${title ? `<h2 class="md-title" id="${id}">${esc(title)}</h2>` : ''}${sub ? `<p class="md-sub">${esc(sub)}</p>` : ''}</div>${closeX}</div>
        <div class="md-body">${body}</div>${foot ? `<div class="md-foot">${foot}</div>` : ''}</div>`;
    document.body.classList.add('md-locked');
    h.querySelectorAll('[data-md-close]').forEach(b => b.addEventListener('click', () => close(true)));
    const el = h.querySelector('.md');
    setTimeout(() => (el.querySelector('[autofocus]') || el.querySelector('.md-foot .btn-green, .md-foot button, .md-body button, .md-body input') || el.querySelector('.md-x'))?.focus({ preventScroll: true }), 30);
    return el;
  }
  function close(dismissed) {
    if (!layer || !layer.firstChild) return;
    const cb = onDismiss; onDismiss = null;
    layer.innerHTML = ''; document.body.classList.remove('md-locked');
    lastFocus?.focus?.({ preventScroll: true });
    if (dismissed && cb) cb();
  }
  const isOpen = () => !!(layer && layer.firstChild);
  document.addEventListener('keydown', e => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); close(true); return; }
    if (e.key === 'Tab') {   // le focus reste dans la fenêtre
      const f = [...layer.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
      if (!f.length) return; const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }, true);

  /* Remplace alert() : un message, un bouton. */
  function alert(opts) {
    const o = typeof opts === 'string' ? { message: opts } : (opts || {});
    return new Promise(res => {
      const el = open({ title: o.title || 'Information', cls: 'md-msg tone-' + (o.tone || 'info'), dismiss: () => res(),
        body: `<div class="md-icon"><i class="fa-solid ${TONE[o.tone] || TONE.info}" aria-hidden="true"></i></div><p class="md-text">${esc(o.message || '')}</p>`,
        foot: `<span></span><button type="button" class="btn btn-green" data-md-ok autofocus>${esc(o.ok || 'Compris')}</button>` });
      el.querySelector('[data-md-ok]').onclick = () => { onDismiss = null; close(); res(); };
    });
  }

  /* Remplace confirm() : renvoie true / false. */
  function confirm(opts) {
    const o = typeof opts === 'string' ? { message: opts } : (opts || {});
    return new Promise(res => {
      const el = open({ title: o.title || 'Confirmer', cls: 'md-msg tone-' + (o.tone || 'warn'), dismiss: () => res(false),
        body: `<div class="md-icon"><i class="fa-solid ${TONE[o.tone] || TONE.warn}" aria-hidden="true"></i></div><p class="md-text">${esc(o.message || '')}</p>`,
        foot: `<button type="button" class="btn btn-ghost" data-md-close>${esc(o.cancel || 'Annuler')}</button><button type="button" class="btn btn-green" data-md-ok>${esc(o.ok || 'Confirmer')}</button>` });
      el.querySelector('[data-md-ok]').onclick = () => { onDismiss = null; close(); res(true); };
    });
  }

  /* Cartes d'options (une seule choisie). Réutilisé par la boutique pour les étapes de commande. */
  function optionsHtml(name, options, value) {
    return `<div class="opts" role="radiogroup">${options.map(o => `<label class="opt${o.disabled ? ' off' : ''}">
      <input type="radio" name="${esc(name)}" value="${esc(o.value)}" ${String(o.value) === String(value) ? 'checked' : ''} ${o.disabled ? 'disabled' : ''}>
      <span class="opt-ico">${o.img ? `<img src="${esc(o.img)}" alt="" loading="lazy">` : `<i class="fa-solid ${esc(o.icon || 'fa-circle')}" aria-hidden="true"></i>`}</span>
      <span class="opt-txt"><span class="opt-t"><b>${esc(o.title)}</b>${o.badge ? `<em class="opt-badge">${esc(o.badge)}</em>` : ''}</span>${o.desc ? `<small>${esc(o.desc)}</small>` : ''}${o.price ? `<span class="opt-price">${esc(o.price)}</span>` : ''}</span>
      <span class="opt-pick" aria-hidden="true"><i></i><span class="pick-off">Sélectionner</span><span class="pick-on">Sélectionné</span></span></label>`).join('')}</div>`;
  }

  /* Choisir un élément : renvoie la valeur choisie, ou null si la personne annule. */
  function choose(opts) {
    const o = opts || {};
    return new Promise(res => {
      const el = open({ title: o.title || 'Choisir', sub: o.sub || '', cls: 'md-choose', dismiss: () => res(null),
        body: optionsHtml('md-choice', o.options || [], o.value ?? (o.options || []).find(x => !x.disabled)?.value) + (o.note ? `<p class="md-note">${esc(o.note)}</p>` : ''),
        foot: `<button type="button" class="btn btn-ghost" data-md-close>${esc(o.cancel || 'Annuler')}</button><button type="button" class="btn btn-green" data-md-ok>${esc(o.ok || 'Sélectionner et fermer')}</button>` });
      const pick = () => el.querySelector('[name="md-choice"]:checked')?.value ?? null;
      el.querySelector('[data-md-ok]').onclick = () => { const v = pick(); if (v === null) return; onDismiss = null; close(); res(v); };
      el.querySelectorAll('[name="md-choice"]').forEach(r => r.addEventListener('dblclick', () => el.querySelector('[data-md-ok]').click()));
    });
  }

  window.MyraModal = { open, close, isOpen, alert, confirm, choose, optionsHtml, esc };
})();
