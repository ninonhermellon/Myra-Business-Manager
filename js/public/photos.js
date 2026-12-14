/* V57, Photos allégées des pages publiques.
   Les photos d'origine restent dans Supabase (rien n'est remplacé ni supprimé). Le site affiche une copie WebP
   légère publiée avec lui (assets/photos/) quand elle existe ; sinon, ou si la copie ne se charge pas, la photo
   d'origine. Les noms de fichiers sont uniques à chaque envoi : une copie ne peut jamais montrer une ancienne photo.
   Pour ajouter une copie : déposer <nom>.webp dans assets/photos/ et ajouter son nom d'origine ci-dessous. */
(function () {
  const BASE = 'https://fvpvfmlmszcoyhjlgago.supabase.co/storage/v1/object/public/myra-products/';
  const OWNER = 'ae636736-befa-4faf-b191-cf6b7c952d83/';
  const ORIG = [
    '161102f4-9007-4dfe-9bcd-7b35e354f0ba.jpg', '5394bada-f118-4574-8c18-483fa92561f4.jpg', '709ca073-ae03-4201-8393-c3c1d487ce90.jpg',
    '91fd5f66-f952-477e-b929-340db0b40c7a.jpg', 'c9133577-2f34-4b38-b664-e45f5be82d7c.jpg', 'df3ec409-9d49-45d3-9b00-fc9ef27208af.jpg',
    'boutique-accueil-1795865072293.png'
  ];
  const toLite = new Map(), toOrig = new Map();
  ORIG.forEach(f => { const o = BASE + OWNER + f, l = '/assets/photos/' + f.replace(/\.\w+$/, '.webp'); toLite.set(o, l); toOrig.set(l, o); });
  const lite = u => (typeof u === 'string' && toLite.get(u.split('?')[0])) || u;
  /* V64 (audit) : copie réduite à 360 px de large (<nom>-360.webp) pour les vignettes et les petits écrans.
     Largeur de la copie normale : 720 px, sauf exceptions ci-dessous. La bannière d'accueil n'a pas de copie réduite. */
  const WIDE = { 'df3ec409-9d49-45d3-9b00-fc9ef27208af': 480 }, NO_SMALL = ['boutique-accueil-1795865072293'];
  const srcset = u => {
    const m = /^\/assets\/photos\/([^/]+)\.webp$/.exec(String(u || '')); if (!m || NO_SMALL.includes(m[1]) || !toOrig.has(u)) return '';
    return `/assets/photos/${m[1]}-360.webp 360w, ${u} ${WIDE[m[1]] || 720}w`;
  };
  /* Copie absente ou illisible : d'abord la copie normale (sans la copie réduite), puis la photo d'origine */
  document.addEventListener('error', e => {
    const img = e.target; if (!img || img.tagName !== 'IMG' || img.dataset.liteFallback) return;
    if (img.hasAttribute('srcset') && toOrig.has(new URL(img.src, location.href).pathname)) { img.removeAttribute('srcset'); img.removeAttribute('sizes'); return; }
    const o = toOrig.get(new URL(img.src, location.href).pathname); if (!o) return;
    img.dataset.liteFallback = '1'; img.src = o;
  }, true);
  window.MyraPhoto = { lite, srcset, orig: u => toOrig.get(u) || u };
})();
