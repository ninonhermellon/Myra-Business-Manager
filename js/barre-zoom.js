/* V93 et V94 : les deux barres de la gestion (barre du haut et barre du bas) gardent leur taille et leur place
   quand la page est agrandie avec deux doigts, sur téléphone comme sur tablette.
   Le contenu de la page s'agrandit normalement ; seules les barres sont ramenées à leur taille d'origine
   et recollées à leur place sur l'écran visible, comme dans une application installée. */
(() => {
  const vv = window.visualViewport;
  if (!vv) return;
  const barres = [document.getElementById('bottomNav'), document.querySelector('#appView .topbar')]
    .filter(Boolean).map(el => ({ el, tx: 0, ty: 0, actif: false }));
  if (!barres.length) return;
  let raf = 0;

  const zoomCorps = () => { const z = parseFloat(getComputedStyle(document.body).zoom); return z > 0 ? z : 1; };
  const remettre = b => {
    if (!b.actif) return;
    b.el.style.transform = ''; b.el.style.transformOrigin = '';
    b.tx = b.ty = 0; b.actif = false;
  };
  // Un menu ouvert depuis la barre (notifications, création rapide) se place par rapport à l'écran :
  // pendant qu'il est ouvert, la barre n'est pas transformée pour que le menu reste au bon endroit.
  const menuOuvert = el => !!el.querySelector('.popover:not(.hidden)');
  const placerUne = (b, s, z) => {
    const el = b.el;
    if (s < 1.01 || el.classList.contains('hidden') || getComputedStyle(el).display === 'none' || menuOuvert(el)) { remettre(b); return; }
    const r = el.getBoundingClientRect();
    // Position d'origine de la barre (sans notre décalage), dans le repère de la page.
    const x0 = r.left - b.tx * z, y0 = r.top - b.ty * z;
    // Même place à l'écran qu'avant le zoom : coin de la zone visible + position d'origine ramenée à l'échelle.
    b.tx = (vv.offsetLeft + x0 / s - x0) / z;
    b.ty = (vv.offsetTop + y0 / s - y0) / z;
    el.style.transformOrigin = '0 0';
    el.style.transform = `translate(${b.tx}px, ${b.ty}px) scale(${1 / s})`;
    b.actif = true;
  };
  const placer = () => {
    raf = 0;
    const s = vv.scale || 1, z = zoomCorps();
    barres.forEach(b => placerUne(b, s, z));
  };
  const demander = () => { if (!raf) raf = requestAnimationFrame(placer); };

  vv.addEventListener('resize', demander);
  vv.addEventListener('scroll', demander);
  window.addEventListener('scroll', demander, { passive: true });
  window.addEventListener('orientationchange', () => { barres.forEach(remettre); demander(); });
  barres.forEach(b => new MutationObserver(demander).observe(b.el, { attributes: true, attributeFilter: ['class'], subtree: true }));
  demander();
})();
