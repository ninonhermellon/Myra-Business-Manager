/* V93 : la barre du bas garde sa taille et sa place quand la page est agrandie avec deux doigts.
   Le contenu de la page s'agrandit normalement ; seule la barre est ramenée à sa taille d'origine
   et recollée en bas de l'écran visible, comme dans une application installée. */
(() => {
  const vv = window.visualViewport;
  const bar = document.getElementById('bottomNav');
  if (!vv || !bar) return;
  let tx = 0, ty = 0, actif = false, raf = 0;

  const zoomCorps = () => { const z = parseFloat(getComputedStyle(document.body).zoom); return z > 0 ? z : 1; };
  const remettre = () => {
    if (!actif) return;
    bar.style.transform = ''; bar.style.transformOrigin = '';
    tx = ty = 0; actif = false;
  };
  const placer = () => {
    raf = 0;
    const s = vv.scale || 1;
    if (s < 1.01 || bar.classList.contains('hidden') || getComputedStyle(bar).display === 'none') { remettre(); return; }
    const z = zoomCorps();
    const r = bar.getBoundingClientRect();
    // Position d'origine de la barre (sans notre décalage), dans le repère de la page.
    const x0 = r.left - tx * z, y0 = r.top - ty * z;
    // Même place à l'écran qu'avant le zoom : coin de la zone visible + position d'origine ramenée à l'échelle.
    tx = (vv.offsetLeft + x0 / s - x0) / z;
    ty = (vv.offsetTop + y0 / s - y0) / z;
    bar.style.transformOrigin = '0 0';
    bar.style.transform = `translate(${tx}px, ${ty}px) scale(${1 / s})`;
    actif = true;
  };
  const demander = () => { if (!raf) raf = requestAnimationFrame(placer); };

  vv.addEventListener('resize', demander);
  vv.addEventListener('scroll', demander);
  window.addEventListener('orientationchange', () => { remettre(); demander(); });
  new MutationObserver(demander).observe(bar, { attributes: true, attributeFilter: ['class'] });
  demander();
})();
