/* Myra V74, codes barres EAN 13 des produits (dessin SVG, image PNG, impression thermique ESC/POS).
   Un code par produit et par format : il ne change jamais, on réimprime autant d'étiquettes que de pots.
   Les codes internes commencent par 200 (plage réservée à l'usage interne d'un commerce). */
(() => {
  const X = window.MyraX;
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
  const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
  const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

  const checkDigit = d12 => { let s = 0; for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 ? 3 : 1); return String((10 - s % 10) % 10); };
  const isEan13 = c => /^\d{13}$/.test(String(c || '')) && checkDigit(String(c).slice(0, 12)) === String(c)[12];
  /* 95 modules : garde, 6 chiffres gauches (parité selon le 1er chiffre), garde centrale, 6 chiffres droits, garde */
  function modules(code) {
    if (!isEan13(code)) return null;
    const d = String(code).split('').map(Number); const par = PARITY[d[0]];
    let m = '101';
    for (let i = 1; i <= 6; i++) m += (par[i - 1] === 'L' ? L : G)[d[i]];
    m += '01010';
    for (let i = 7; i <= 12; i++) m += R[d[i]];
    return m + '101';
  }
  /* SVG à l'échelle : 1 module = 1 unité. Marge de silence 11 modules à gauche, 7 à droite. */
  function svg(code, { height = 52, text = true, cls = 'myra-ean' } = {}) {
    const m = modules(code); if (!m) return '';
    const left = 11, W = left + 95 + 7, guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
    const barH = height, fullH = text ? height + 9 : height; let rects = '';
    for (let i = 0; i < 95;) {
      if (m[i] !== '1') { i++; continue; }
      let j = i; while (j < 95 && m[j] === '1' && guard.has(j) === guard.has(i)) j++;
      const h = text && guard.has(i) ? barH + 5 : barH;
      rects += `<rect x="${left + i}" y="0" width="${j - i}" height="${h}"/>`; i = j;
    }
    const c = String(code);
    const t = text ? `<g font-family="'Liberation Mono','DejaVu Sans Mono',Consolas,monospace" font-size="9" text-anchor="middle">`
      + `<text x="${left - 5}" y="${fullH}">${c[0]}</text>`
      + c.slice(1, 7).split('').map((n, k) => `<text x="${left + 3 + 7 * k + 3.5}" y="${fullH}">${n}</text>`).join('')
      + c.slice(7).split('').map((n, k) => `<text x="${left + 50 + 7 * k + 3.5}" y="${fullH}">${n}</text>`).join('') + '</g>' : '';
    return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${fullH}" preserveAspectRatio="none" role="img" aria-label="Code barre ${c}"><rect width="${W}" height="${fullH}" fill="#fff"/><g fill="#000">${rects}</g>${t}</svg>`;
  }
  /* Image PNG haute définition (pour l'ajouter une fois pour toutes à une maquette d'étiquette) */
  async function png(code, scale = 8) {
    const s = svg(code, { height: 60 }); if (!s) throw new Error('Code barre invalide.');
    const W = (11 + 95 + 7) * scale, H = 69 * scale;
    const img = new Image(); const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
    try {
      await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('Image impossible.')); img.src = url; });
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, W, H);
      return await new Promise(ok => cv.toBlob(ok, 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  /* Commande ESC/POS GS k (EAN 13) pour les petites imprimantes thermiques : hauteur, largeur, texte sous le code */
  function escpos(code) {
    if (!isEan13(code)) return [];
    const data = String(code).slice(0, 12).split('').map(c => c.charCodeAt(0));
    return [0x1d, 0x68, 70, 0x1d, 0x77, 2, 0x1d, 0x48, 2, 0x1d, 0x66, 0, 0x1d, 0x6b, 67, 12, ...data];
  }
  /* Recherche d'un produit par code lu : code barre, ancien code, référence, QR d'étiquette Myra */
  function findByCode(products, raw) {
    const c = String(raw || '').trim(); if (!c) return null;
    const pid = /^MYRA:PRODUIT:([0-9a-f-]{36})/i.exec(c); const low = c.toLowerCase();
    const alt = c.length === 12 && /^\d+$/.test(c) ? '0' + c : null; // UPC A lu sans le 0 de tête
    return (products || []).find(p => (pid && p.id === pid[1]) || (p.barcode && (p.barcode === c || p.barcode === alt)))
      || (products || []).find(p => Array.isArray(p.alt_barcodes) && p.alt_barcodes.includes(c))
      || (products || []).find(p => p.sku && String(p.sku).toLowerCase() === low) || null;
  }
  const api = { checkDigit, isEan13, modules, svg, png, download, escpos, findByCode };
  window.MyraBarcode = api;
  if (X) X.barcode = api;
})();
