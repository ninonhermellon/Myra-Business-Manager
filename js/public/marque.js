/* Page d'accueil de la marque (marinade.html).
   Le prix, la disponibilité, les photos et les formats viennent du catalogue en direct (get_public_catalog, chargé par
   boutique.js) : rien n'est écrit en dur. Le panier et la commande sont ceux de la boutique (même appareil, même panier). */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const box = document.getElementById('mqProduct');
  let D = null, cur = null, qty = 1;

  /* Le produit phare : la Marinade Universelle (sinon le premier produit), le format disponible le plus petit d'abord */
  const grams = p => { const m = /(\d+(?:[.,]\d+)?)\s*(kg|g)\b/i.exec(p?.name || ''); return m ? Number(m[1].replace(',', '.')) * (/kg/i.test(m[2]) ? 1000 : 1) : 0; };
  const family = () => {
    const all = D.products.filter(p => !p.bundle);
    const mu = all.filter(p => /marinade\s+universelle/i.test(p.name));
    return (mu.length ? mu : all.slice(0, 1)).sort((a, b) => (b.available - a.available) || (grams(a) - grams(b)));
  };
  const stars = r => { const n = Math.round(Number(r) || 0); return '<span class="stars" aria-hidden="true">' + '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i></span>'; };

  function render() {
    const S = window.MyraShop; const list = family();
    if (!S || !list.length) return fallback();
    if (!cur || !list.some(p => p.id === cur)) cur = list[0].id;
    const p = list.find(x => x.id === cur); const open = S.isOpen();
    const imgs = (Array.isArray(p.images) && p.images.length ? p.images : p.image ? [p.image] : []).slice(0, 5);
    const w = S.weightOf(p); const wa = S.waLink(`Bonjour, je souhaite commander : ${p.name}`);
    box.innerHTML = `
      <div class="mq-p-media">
        <div class="mq-main">${imgs.length ? `<img id="mqMain" src="${esc(imgs[0])}" alt="${esc(p.name)} — photo 1 sur ${imgs.length}" width="600" height="600">` : '<span class="ph"><i class="fa-solid fa-jar" aria-hidden="true"></i></span>'}</div>
        ${imgs.length > 1 ? `<div class="mq-thumbs" role="group" aria-label="Photos du produit">${imgs.map((u, i) => `<button type="button" data-img="${i}" class="${i ? '' : 'on'}" aria-label="Voir la photo ${i + 1}" aria-pressed="${!i}"><img src="${esc(u)}" alt="" loading="lazy" width="64" height="64"></button>`).join('')}</div>` : ''}
      </div>
      <div class="mq-p-body">
        <small class="pd-cat">${esc(p.category || 'Marinade naturelle')}</small>
        <h3>${esc(p.name)}</h3>
        ${p.reviews ? `<p class="mq-rate">${stars(p.rating)} <span>${Number(p.rating).toFixed(1).replace('.', ',')} / 5 · ${p.reviews} avis clients</span></p>` : ''}
        <p class="mq-meta">${p.available ? '<span class="avail">Disponible</span>' : '<span class="avail wait">Sur commande</span>'}${w ? `<span>Poids net : <b>${esc(w)}</b></span>` : ''}</p>
        ${list.length > 1 ? `<div class="pd-formats" role="group" aria-label="Formats"><span>Formats</span>${list.map(x => `<button type="button" data-fmt="${esc(x.id)}" class="${x.id === p.id ? 'on' : ''}" aria-pressed="${x.id === p.id}">${esc(S.weightOf(x) || x.name)}</button>`).join('')}</div>` : ''}
        <p class="mq-price">${S.money(p.price)}${p.unit ? `<small> / ${esc(p.unit)}</small>` : ''}</p>
        ${p.description ? `<p class="mq-desc">${esc(p.description)}</p>` : ''}
        <div class="mq-actions">
          ${open ? `<div class="qty" aria-label="Quantité"><button type="button" data-step="-1" aria-label="Diminuer">−</button><input type="number" inputmode="numeric" min="1" max="500" value="${qty}" aria-label="Quantité" id="mqQty"><button type="button" data-step="1" aria-label="Augmenter">+</button></div>
          <button type="button" class="btn btn-green" id="mqAdd"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i> Ajouter au panier</button>` : '<p class="mq-closed">La boutique en ligne est momentanément fermée : commandez sur WhatsApp.</p>'}
          ${wa ? `<a class="btn btn-wa" href="${esc(wa)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Commander sur WhatsApp</a>` : ''}
        </div>
        <button type="button" class="linkish mq-more" id="mqMore">Composition, conservation et avis clients <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>
      </div>`;
    box.setAttribute('aria-busy', 'false');
    box.querySelectorAll('[data-img]').forEach(b => b.onclick = () => {
      const i = Number(b.dataset.img), m = box.querySelector('#mqMain'); m.src = imgs[i]; m.alt = `${p.name} — photo ${i + 1} sur ${imgs.length}`;
      box.querySelectorAll('[data-img]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    });
    box.querySelectorAll('[data-fmt]').forEach(b => b.onclick = () => { cur = b.dataset.fmt; render(); });
    const inp = box.querySelector('#mqQty');
    const set = v => { qty = Math.max(1, Math.min(500, Math.round(Number(v) || 1))); inp.value = qty; };
    box.querySelectorAll('[data-step]').forEach(b => b.onclick = () => set(qty + Number(b.dataset.step)));
    if (inp) inp.onchange = () => set(inp.value);
    const add = box.querySelector('#mqAdd');
    if (add) add.onclick = () => { S.addToCart(p.id, qty); add.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Ajouté au panier'; add.classList.add('done'); setTimeout(() => { add.innerHTML = '<i class="fa-solid fa-basket-shopping" aria-hidden="true"></i> Ajouter au panier'; add.classList.remove('done'); }, 1800); };
    box.querySelector('#mqMore').onclick = () => S.openProduct(p.id);
  }

  function fallback() {
    const b = box.querySelector('.mq-wait'); if (b) b.textContent = 'Retrouvez le prix et la disponibilité dans notre boutique.';
    box.setAttribute('aria-busy', 'false');
  }

  /* Bandeau « commander, c'est simple » : uniquement ce que la boutique propose vraiment (réglages en direct) */
  function services() {
    const s = D.shop || {}, z = D.zones || [], ul = document.getElementById('mqServ'); if (!ul) return;
    const items = [
      z.length && ['fa-motorcycle', 'Livraison à Brazzaville'],
      s.pickup !== false && ['fa-store', 'Retrait gratuit sur place'],
      s.cash_on_delivery !== false && ['fa-hand-holding-dollar', 'Paiement à la livraison'],
      (s.momo_code || s.airtel_code) && ['fa-mobile-screen', 'MTN MoMo et Airtel Money'],
    ].filter(Boolean);
    ul.innerHTML = items.map(([i, t]) => `<li><i class="fa-solid ${i}" aria-hidden="true"></i>${esc(t)}</li>`).join(''); ul.hidden = !items.length;
  }

  /* V52 : vraies photos des plats, publiées depuis l'espace de gestion (Boutique en ligne › Photos des recettes).
     Sans photo, la recette garde son icône. Si la fonction n'existe pas encore, rien ne change. */
  async function recipePhotos() {
    try {
      const { data, error } = await window.MyraShop.recipeImages(); if (error || !data || typeof data !== 'object') return;
      document.querySelectorAll('.mq-recipe[data-recipe]').forEach(card => {
        const url = data[card.dataset.recipe]; if (typeof url !== 'string' || !/^(https:\/\/|\/(?!\/))[^\s"<>]+$/.test(url) || card.querySelector('.mq-r-photo')) return;
        const name = card.querySelector('h3')?.textContent.trim() || 'Recette';
        card.insertAdjacentHTML('afterbegin', `<img class="mq-r-photo" src="${esc(url)}" alt="Photo : ${esc(name)} avec la Marinade Universelle" loading="lazy" width="640" height="480">`);
        card.classList.add('has-photo');
      });
    } catch (_) { /* photos facultatives */ }
  }

  document.addEventListener('myra:catalog', e => {
    D = e.detail; render(); services(); recipePhotos();
    const share = document.getElementById('recipeShare'), wa = window.MyraShop?.waLink('Bonjour, voici ma recette avec la Marinade Universelle : ');
    if (share && wa) { document.getElementById('recipeWa').href = wa; share.hidden = false; }
  });
  document.addEventListener('myra:catalog-error', fallback);
})();
