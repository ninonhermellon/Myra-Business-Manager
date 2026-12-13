// Tests V57 : corrections issues du rapport des testeurs simulés.
// - Fichiers internes jamais publiés (.vercelignore) ; /payer en sécurité stricte ; page 404 en français.
// - Photos allégées (copies WebP publiées avec le site, repli sur l'original) ; logos légers.
// - Accessibilité (contraste WhatsApp, lien « Boutique » nommé, titres du pied de page, repères, H1 du paiement, connexion).
// - Liens d'appel au format +242 ; application : tablette, téléphone (planning, cibles tactiles), barre du livreur, Paramètres de l'entreprise.
// - V57.1 : site public sur une police d'icônes réduite (tools/fa-public.py) et un logo léger ; chaque icône visible est contrôlée.
// Les en-têtes de vercel.json (CSP) sont appliqués par le serveur de test ; aucune donnée réelle n'est lue ni modifiée.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const VERCEL = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const headersFor = p => { const h = {}; for (const rule of VERCEL.headers) if (new RegExp('^' + rule.source + '$').test(p)) rule.headers.forEach(x => { h[x.key] = x.value; }); return h; };
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8')
  .replace("r.writeHead(200, { 'Content-Type'", "r.writeHead(200, { ...__H(decodeURIComponent(q.url.split('?')[0])), 'Content-Type'")
  .replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,customers,products,PROFILE,PROFILES,USER,REQLOG};');
if (!src.includes('__H(')) throw new Error('Banc d’essai : point d’injection des en-têtes introuvable');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', '__H', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname, headersFor);
const { srv, setup, DB, PROFILE, PROFILES, REQLOG } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v57'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const flat = s => String(s || '').replace(/\s+/g, ' ').trim();

// ================= 1. Fichiers internes (.vercelignore, mêmes règles que .gitignore : la dernière règle qui correspond gagne)
const rules = read('.vercelignore').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
  const neg = l.startsWith('!'); let g = neg ? l.slice(1) : l; const anchored = g.startsWith('/'); g = g.replace(/^\//, '');
  const re = new RegExp((anchored ? '^' : '(^|/)') + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '(/.*)?$');
  return { neg, re };
});
const ignored = f => rules.reduce((st, r) => (r.re.test(f) ? !r.neg : st), false);
const INTERNES = ['NOTES-V56.md', 'NOTES-V39.md', 'DEPLOIEMENT-MANUEL.md', 'README-LOYALTY.md', 'Myra_Business_Manager_V27 (2).zip', 'LSM-Business-Manager-V47.zip',
  'supabase/myra_v56_suivi_gps.sql', 'supabase/functions/myra-saspay/index.ts', 'supabase/functions/myra-momo/index.ts', 'tests/e2e/screens.js', 'tests/README.md', 'tools/seo-build.js', 'LICENSE', 'docs/IMPLEMENTATION-LOYVERSE-V32.md'];
const leaks = INTERNES.filter(f => !ignored(f));
check('Fichiers internes exclus du site (notes, archives .zip, scripts de la base, fonctions serveur, tests, outils, licence)', !leaks.length, leaks.join(', ') || INTERNES.length + ' fichiers vérifiés');
const allRepo = []; const walk = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach(e => { const r = d ? d + '/' + e.name : e.name; if (e.name === '.git' || e.name === 'node_modules') return; e.isDirectory() ? walk(r) : allRepo.push(r); }); walk('');
const ROOTFILES = allRepo.filter(f => !f.includes('/') && /\.(html|js|json|txt|xml|webmanifest|ico|png|csv)$/.test(f));
const PUBLIES = [...ROOTFILES, ...allRepo.filter(f => /^(js|css|assets|vendor)\//.test(f))];
const lost = PUBLIES.filter(ignored);
check('Aucun fichier du site retiré par erreur (pages, scripts, styles, images, polices, 404.html)', !lost.length && PUBLIES.includes('404.html'), lost.slice(0, 5).join(', ') || PUBLIES.length + ' fichiers publiés');
check('Écran « Activation » : son script d’installation reste publié (supabase/myra_v29_extensions.sql)', !ignored('supabase/myra_v29_extensions.sql') && fs.existsSync(path.join(ROOT, 'supabase/myra_v29_extensions.sql')) && /fetch\('supabase\/myra_v29_extensions\.sql'/.test(read('js/ext/activation.js')));
const secretLike = allRepo.filter(f => !ignored(f) && /\.(js|html|json)$/.test(f) && !/^vendor\//.test(f)).filter(f => /eyJ[\w-]{20,}\.[\w-]{20,}\.|sb_secret_|SASPAY_API_KEY\s*[:=]\s*['"][^'"]{8}|sk_live_/.test(read(f)));
check('Aucun secret dans les fichiers publiés (clé service_role, clé SasPay, clé secrète)', !secretLike.length, secretLike.join(', '));

// ================= 2. En-têtes de sécurité et page 404
const hp = headersFor('/payer'), hpay = headersFor('/pay.html');
check('/payer : CSP stricte (aucun script écrit dans la page autorisé), comme /pay.html', /^script-src 'self';/.test(hp['Content-Security-Policy']) && !/unsafe-inline/.test(hp['Content-Security-Policy'].split(';')[0]) && hp['Content-Security-Policy'] === hpay['Content-Security-Policy'], hp['Content-Security-Policy'].slice(0, 60));
check('/payer : cadre interdit et page non indexée par Google', hp['X-Frame-Options'] === 'DENY' && /noindex/.test(hp['X-Robots-Tag'] || ''));
check('Les autres pages gardent leurs en-têtes (application, boutique, suivi)', /unsafe-inline/.test(headersFor('/')['Content-Security-Policy']) && /googletagmanager/.test(headersFor('/boutique')['Content-Security-Policy']) && /googletagmanager/.test(headersFor('/suivi')['Content-Security-Policy']));
const nf = read('404.html');
check('Page 404 en français, non indexée, sans aucun script', /<html lang="fr">/.test(nf) && /Cette page est introuvable/.test(nf) && /name="robots" content="noindex/.test(nf) && !/<script/i.test(nf));
check('Page 404 : liens vers la boutique, l’accueil, le suivi, WhatsApp et appel +242 (chemins absolus)', ['href="/boutique"', 'href="/marinade"', 'href="/suivi"', 'wa.me/242069007022', 'tel:+242069007022', 'href="/css/site.css"'].every(s => nf.includes(s)));

// ================= 3. Photos et logos légers (fichiers)
const PH = read('js/public/photos.js'); const ORIG = [...PH.matchAll(/'([\w-]+\.(?:jpg|png))'/g)].map(m => m[1]);
const sizes = ORIG.map(f => { const w = path.join(ROOT, 'assets/photos', f.replace(/\.\w+$/, '.webp')); return fs.existsSync(w) ? fs.statSync(w).size : -1; });
check('Copie WebP présente et légère pour chaque photo publiée (moins de 150 Ko)', ORIG.length >= 7 && sizes.every(s => s > 0 && s < 150 * 1024), ORIG.length + ' photos, ' + Math.round(sizes.reduce((a, b) => a + b, 0) / 1024) + ' Ko au total');
check('Logos : application et pages client en WebP léger (moins de 40 Ko)', fs.statSync(path.join(ROOT, 'assets/logo-admin.webp')).size < 40 * 1024 && fs.statSync(path.join(ROOT, 'assets/logo-les-saveurs-de-myra-256.webp')).size < 40 * 1024
  && (read('index.html').match(/assets\/logo-admin\.webp/g) || []).length === 3 && !/logo-admin\.png/.test(read('index.html')));
check('Mise à jour de l’application : cache du service worker v46 ou plus récent avec le nouveau logo', /myra-manager-shell-v(4[6-9]|[5-9][0-9])/.test(read('sw.js')) && /logo-admin\.webp/.test(read('sw.js')));
check('Photos d’origine jamais remplacées : aucune écriture vers le stockage dans le code des pages publiques', !/storage\.from\(|\.upload\(/.test(PH + read('js/public/boutique.js') + read('js/public/marque.js')));

// Données du catalogue : une vraie adresse de photo (copie disponible) et une adresse sans copie
const SB = 'https://fvpvfmlmszcoyhjlgago.supabase.co/storage/v1/object/public/myra-products/ae636736-befa-4faf-b191-cf6b7c952d83/';
const MAPPED = SB + '161102f4-9007-4dfe-9bcd-7b35e354f0ba.jpg', MAPPED2 = SB + '5394bada-f118-4574-8c18-483fa92561f4.jpg', UNMAPPED = SB + '00000000-aaaa-4bbb-8ccc-000000000000.jpg', HERO = SB + 'boutique-accueil-1795865072293.png';
const F = i => `/tests/e2e/fixtures/p${i}.png`;
const CAT = 'c0000000-0000-4000-8000-000000000001';
const MU500 = { id: 'a0000000-0000-4000-8000-000000000500', name: 'Marinade Universelle 500g', description: 'Marinade naturelle.', unit: 'Pot', price: 1500, image: MAPPED, images: [MAPPED, MAPPED2, UNMAPPED], category_id: CAT, available: true, rating: 5, reviews: 3, bundle: null };
const MU1K = { ...MU500, id: 'a0000000-0000-4000-8000-000000001000', name: 'Marinade Universelle 1Kg', price: 3000, image: UNMAPPED, images: [UNMAPPED], available: false, rating: null, reviews: 0 };
const catalog = { shop: { open: true, headline: 'Le secret de nos marmites', intro: 'Marinade naturelle.', whatsapp: '+242069007022', hero_image: HERO, cash_on_delivery: true, pickup: true },
  company: { name: 'Les saveurs de Myra', phone: '069007022', email: 'contact@example.com', address: 'Centre-ville, Brazzaville', currency: 'FCFA' },
  zones: [{ name: 'Zone A', fee: 1000, areas: ['Bacongo'] }], categories: [{ id: CAT, name: 'Marinade Universelle', image: MAPPED, count: 2 }], products: [MU500, MU1K], popular: [MU500.id], promos: [] };
const PNG = fs.readFileSync(path.join(__dirname, 'fixtures/p0.png'));
async function visitor(ctx, { brokenCopy = false } = {}) {
  await setup(ctx, 'visitor'); const orig = [];
  await ctx.route(/rest\/v1\/rpc\/get_public_catalog/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(catalog) }));
  await ctx.route(/storage\/v1\/object\/public\/myra-products\//, r => { orig.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'image/png', body: PNG }); });
  if (brokenCopy) await ctx.route(/\/assets\/photos\/161102f4[^/]*\.webp/, r => r.fulfill({ status: 404, body: '' }));
  return orig;
}
const contrast = (fg, bg) => { const L = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const [a, b] = [L(fg), L(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  try {
    // ================= 4. Boutique : copies légères affichées, Google reçoit l'original, repli si la copie manque
    let ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); let orig = await visitor(ctx);
    let p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const csp = []; p.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 140)); });
    await p.goto(base + 'boutique.html'); await p.waitForSelector('img[src*="/assets/photos/"]', { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1200);
    const shop = await p.evaluate(() => ({ lite: [...document.querySelectorAll('img')].filter(i => i.getAttribute('src').startsWith('/assets/photos/')).map(i => [i.getAttribute('src'), i.complete && i.naturalWidth > 0]),
      unm: [...document.querySelectorAll('img')].filter(i => /00000000-aaaa/.test(i.src)).length, hero: document.querySelector('#brandBanner img')?.getAttribute('src') || '', ld: document.getElementById('productsLd')?.textContent || '' }));
    check('Boutique : photos affichées depuis la copie légère du site (WebP)', shop.lite.length >= 2 && shop.lite.some(([s]) => /161102f4-9007-4dfe-9bcd-7b35e354f0ba\.webp$/.test(s)), shop.lite.length + ' image(s)');
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(800);
    const loaded = await p.evaluate(() => [...document.querySelectorAll('img[src^="/assets/photos/"]')].filter(i => i.complete).every(i => i.naturalWidth > 0));
    check('Copies légères bien chargées (autorisées par la CSP de la boutique)', loaded && !csp.length, csp.join(' | '));
    check('Bannière d’accueil : copie légère (1,9 Mo → environ 120 Ko)', /\/assets\/photos\/boutique-accueil-1795865072293\.webp$/.test(shop.hero), shop.hero);
    check('Photo sans copie : l’original Supabase est affiché (rien ne disparaît)', shop.unm >= 1);
    check('Google (données structurées) reçoit toujours les photos d’origine pleine taille', shop.ld.includes(MAPPED) && !shop.ld.includes('/assets/photos/'));
    check('Aucune photo d’origine téléchargée quand une copie existe', !orig.some(u => /161102f4|5394bada|boutique-accueil/.test(u)), orig.length + ' original(aux) demandé(s)');
    check('Boutique : aucune erreur JavaScript', !errs.length, errs.join(' | '));
    const tels = await p.evaluate(() => [...document.querySelectorAll('a[href^="tel:"]')].map(a => a.getAttribute('href')));
    check('Boutique : tous les liens d’appel au format +242', tels.length >= 2 && tels.every(t => t.startsWith('tel:+242')), tels.join(' '));
    const a11y = await p.evaluate(() => ({ foot: [...document.querySelectorAll('footer h4')].length, h2: [...document.querySelectorAll('footer h2')].length, wa: !!document.querySelector('aside[aria-label] #waFloat') }));
    check('Boutique : titres du pied de page en H2 (ordre des titres) et bouton WhatsApp flottant dans un repère', !a11y.foot && a11y.h2 === 3 && a11y.wa);
    await p.screenshot({ path: OUT + '/boutique-telephone.png' });
    await ctx.close();

    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); orig = await visitor(ctx, { brokenCopy: true }); p = await ctx.newPage();
    await p.goto(base + 'boutique.html'); await p.waitForTimeout(2000);
    await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } }); await p.waitForTimeout(1200);
    const fb = await p.evaluate(() => [...document.querySelectorAll('img')].filter(i => /161102f4/.test(i.src) && i.complete).map(i => [i.src, i.naturalWidth > 0]));
    check('Copie absente ou illisible : la photo d’origine s’affiche aussitôt', fb.length >= 1 && fb.every(([s, ok]) => /supabase\.co/.test(s) && ok), JSON.stringify(fb.slice(0, 2)));
    await ctx.close();

    // ================= 5. Accueil /marinade : produit phare en copie légère, contraste WhatsApp
    ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await visitor(ctx); p = await ctx.newPage();
    await p.goto(base + 'marinade.html'); await p.waitForTimeout(2500);
    const mq = await p.evaluate(() => ({ img: document.querySelector('#mqProduct img')?.getAttribute('src') || '', wa: (() => { const e = document.querySelector('.mq-actions .btn-wa'); if (!e) return null; const s = getComputedStyle(e); return [s.color, s.backgroundColor]; })(), tel: [...document.querySelectorAll('a[href^="tel:"]')].map(a => a.getAttribute('href')) }));
    check('Accueil : photo du produit phare en copie légère', /^\/assets\/photos\/.+\.webp$/.test(mq.img), mq.img);
    check('Bouton WhatsApp : texte blanc lisible (contraste ≥ 4,5:1)', !!mq.wa && contrast(...mq.wa) >= 4.5, mq.wa && contrast(...mq.wa).toFixed(2));
    check('Accueil : liens d’appel au format +242', mq.tel.length >= 1 && mq.tel.every(t => t.startsWith('tel:+242')), mq.tel.join(' '));
    await ctx.close();

    // ================= 6. Pages client (suivi, avis, espace client, paiement) : lien « Boutique » nommé, titres, lien souligné, H1
    ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await visitor(ctx); p = await ctx.newPage();
    for (const [pg, name] of [['commande.html', 'suivi'], ['avis.html', 'avis'], ['client.html', 'espace client'], ['pay.html', 'paiement par lien'], ['confidentialite.html', 'confidentialité']]) {
      const r = await p.goto(base + pg); await p.waitForTimeout(1500);
      const x = await p.evaluate(() => ({ cart: document.querySelector('.cart')?.getAttribute('aria-label') || '', h4: document.querySelectorAll('footer h4').length, h1: document.querySelectorAll('h1').length,
        und: (() => { const a = document.querySelector('.foot-bottom a'); return a ? getComputedStyle(a).textDecorationLine : 'none'; })(), tel: [...document.querySelectorAll('a[href^="tel:"]')].map(a => a.getAttribute('href')) }));
      check(`${name} : lien « Boutique » lisible par les lecteurs d’écran, titres du pied de page en ordre, lien Confidentialité souligné, un H1`, x.cart === 'Boutique' && !x.h4 && /underline/.test(x.und) && x.h1 >= 1, JSON.stringify(x).slice(0, 160));
      if (x.tel.length) check(`${name} : liens d’appel au format +242`, x.tel.every(t => t.startsWith('tel:+242')), x.tel.join(' '));
      if (pg === 'pay.html') check('Page de paiement servie avec la CSP stricte (sans script écrit dans la page)', /^script-src 'self';/.test(r.headers()['content-security-policy'] || ''));
    }
    await ctx.close();

    // ================= 7. Application : écran de connexion (repère principal, contrastes)
    ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }); await setup(ctx, false); p = await ctx.newPage();
    await p.goto(base); await p.waitForTimeout(2000);
    const auth = await p.evaluate(() => { const bg = 'rgb(255, 255, 255)'; const c = s => { const e = document.querySelector(s); return e ? getComputedStyle(e).color : null; }; return { main: document.querySelector('#authView')?.getAttribute('role'), logo: document.querySelector('.auth-logo')?.getAttribute('src'), cols: ['.auth-card .eyebrow', '.auth-card .muted', '.auth-card > small'].map(c).filter(Boolean), bg }; });
    check('Connexion : repère principal (role=main) et logo léger', auth.main === 'main' && auth.logo === 'assets/logo-admin.webp');
    check('Connexion : petits textes contrastés (≥ 4,5:1)', auth.cols.length >= 2 && auth.cols.every(x => contrast(x, auth.bg) >= 4.5), auth.cols.map(x => contrast(x, auth.bg).toFixed(2)).join(' / '));
    await ctx.close();

    // ================= 8. Application : tablette 768 px (tableau de bord)
    PROFILE.role = 'owner';
    ctx = await b.newContext({ viewport: { width: 768, height: 1024 }, serviceWorkers: 'block' }); await setup(ctx, true);
    await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    p = await ctx.newPage(); const aerr = []; p.on('pageerror', e => { if (!/localStorage/.test(e.message)) aerr.push(e.message); });
    await p.goto(base); await p.waitForTimeout(2500); await p.evaluate(() => window.MyraApp.navigate('dashboard')); await p.waitForTimeout(1500);
    const tab = await p.evaluate(() => { const n = document.querySelector('#dashNewSale').getBoundingClientRect(), rf = document.querySelector('#refreshBtn').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, btn: n.right <= innerWidth && n.left >= 0, rf: rf.right <= innerWidth, cut: [...document.querySelectorAll('.kpi b')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.innerText) }; });
    check('Tablette : rien ne dépasse de l’écran, « Nouvelle vente » et « Actualiser » visibles', tab.over <= 0 && tab.btn && tab.rf, JSON.stringify(tab));
    check('Tablette : montants des indicateurs affichés en entier', !tab.cut.length, tab.cut.join(' | '));
    await p.screenshot({ path: OUT + '/tablette-tableau-de-bord.png' });
    await ctx.close();

    // ================= 9. Application : téléphone (planning, carte, traiteur, tableau de bord)
    ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(ctx, true);
    await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    p = await ctx.newPage(); p.on('pageerror', e => { if (!/localStorage/.test(e.message)) aerr.push(e.message); });
    await p.goto(base); await p.waitForTimeout(2500);
    const go = async pg => { await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }); await p.evaluate(x => window.MyraApp.navigate(x), pg); await p.waitForTimeout(1500); };
    await go('shifts');
    const sh = await p.evaluate(() => { const a = document.querySelector('#topAvatar').getBoundingClientRect(), m = document.querySelector('#menuToggle').getBoundingClientRect(), add = [...document.querySelectorAll('.sh-add')].map(e => e.getBoundingClientRect().height); const h = document.querySelector('.sh-hint');
      return { avatar: a.right <= innerWidth && a.left >= 0, menu: Math.round(m.width) >= 40, add: add.length && Math.min(...add) >= 40, hint: !!h && h.offsetParent !== null, sticky: getComputedStyle(document.querySelector('.sh-grid td')).position === 'sticky', over: document.documentElement.scrollWidth - innerWidth }; });
    check('Téléphone : avatar et bouton menu entiers dans l’en-tête (titre long raccourci)', sh.avatar && sh.menu && sh.over <= 0, JSON.stringify(sh));
    check('Planning : boutons « + » d’au moins 40 px, indication « faites glisser », colonne des noms fixe', sh.add && sh.hint && sh.sticky);
    await p.screenshot({ path: OUT + '/telephone-planning.png' });
    await go('live_map'); await p.waitForTimeout(800);
    const zoom = await p.evaluate(() => [...document.querySelectorAll('.leaflet-control-zoom a')].map(a => Math.round(a.getBoundingClientRect().height)));
    check('Carte en direct : boutons de zoom d’au moins 40 px', zoom.length === 2 && zoom.every(h => h >= 40), zoom.join(' / '));
    await go('dashboard');
    const tl = await p.evaluate(() => [...document.querySelectorAll('#pageContent .card .text-link')].filter(e => e.offsetParent).map(e => Math.round(e.getBoundingClientRect().height)));
    check('Tableau de bord : liens « Voir… » d’au moins 40 px de haut', tl.every(h => h >= 40), tl.join(' / '));
    await go('catering');
    const day = await p.$('.cal-cell[data-day]');
    if (day) { await day.click({ position: { x: 4, y: 4 } }); await p.waitForTimeout(700); }
    check('Traiteur : toucher la case du jour ouvre l’événement (repères trop fins sur téléphone)', !!day && await p.evaluate(() => !!document.querySelector('#modalRoot .modal')));
    await p.keyboard.press('Escape');
    check('Application (téléphone et tablette) : aucune erreur JavaScript', !aerr.length, aerr.join(' | '));
    await ctx.close();

    // ================= 10. Rôles : barre du bas du livreur, Paramètres de l'entreprise
    const JUNIOR = { id: 'dddddddd-0000-4000-8000-000000000057', full_name: 'Junior Livreur', role: 'driver', is_active: true, phone: '+242 05 111 22 33' }; PROFILES.push(JUNIOR);
    const asRole = async (role, dev) => { PROFILE.role = role; const c = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(c, true);
      await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
      const pg = await c.newPage(); const e = []; pg.on('pageerror', x => { if (!/localStorage/.test(x.message)) e.push(x.message); }); await pg.goto(base); await pg.waitForTimeout(2800); return { c, pg, e }; };
    let R = await asRole('driver', devices['Pixel 5']);
    const navTxt = await R.pg.evaluate(() => [...document.querySelectorAll('#bottomNav button')].filter(x => !x.hidden && getComputedStyle(x).display !== 'none').map(x => x.innerText.trim() || x.getAttribute('aria-label')));
    check('Livreur : barre du bas réduite à « Livraisons » et « Menu » (plus de « + » vide ni d’écrans fermés)', JSON.stringify(navTxt) === JSON.stringify(['Livraisons', 'Menu']), JSON.stringify(navTxt));
    await R.pg.click('#bottomNav [data-bn]:not([hidden])'); await R.pg.waitForTimeout(600);
    const st = await R.pg.evaluate(() => [window.MyraApp.state.page, document.getElementById('toastRoot')?.innerText || '']);
    check('Livreur : « Livraisons » ouvre ses livraisons, sans message « page non ouverte à votre rôle »', st[0] === 'deliveries' && !/pas ouverte/.test(st[1]), JSON.stringify(st));
    await R.pg.screenshot({ path: OUT + '/livreur-barre.png' });
    check('Livreur : aucune erreur JavaScript', !R.e.length, R.e.join(' | ')); await R.c.close();

    for (const role of ['sales', 'manager']) {
      R = await asRole(role, devices['iPhone 13']);
      const bar = await R.pg.evaluate(() => [...document.querySelectorAll('#bottomNav button')].filter(x => !x.hidden && getComputedStyle(x).display !== 'none').length);
      await R.pg.evaluate(() => window.MyraApp.navigate('company_settings')); await R.pg.waitForTimeout(700);
      const pgNow = await R.pg.evaluate(() => window.MyraApp.state.page);
      await R.pg.evaluate(() => window.MyraApp.navigate('profile')); await R.pg.waitForTimeout(900);
      const row = await R.pg.evaluate(() => { const r = document.querySelector('[data-pgo="company_settings"]'); return !r || !r.offsetParent; });
      check(`${role === 'sales' ? 'Vendeur' : 'Gérant'} : « Paramètres de l’entreprise » fermé (comme dans la base) et absent de son profil ; barre du bas complète`, pgNow !== 'company_settings' && row && bar === 5, `page=${pgNow}, barre=${bar}`);
      await R.c.close();
    }
    R = await asRole('owner', { viewport: { width: 1280, height: 860 } });
    await R.pg.evaluate(() => window.MyraApp.navigate('company_settings')); await R.pg.waitForTimeout(900);
    check('Propriétaire : « Paramètres de l’entreprise » toujours accessible', await R.pg.evaluate(() => window.MyraApp.state.page) === 'company_settings');

    // ================= 11. Envoi d'une grande image d'accueil : réduite en WebP avant l'envoi (l'ancienne reste intacte)
    await R.pg.evaluate(() => window.MyraApp.navigate('shop')); await R.pg.waitForTimeout(1800);
    const big = await R.pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 1400; c.height = 900; const g = c.getContext('2d'); const d = g.createImageData(c.width, c.height); for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 255) | 0; g.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]; });
    const before = REQLOG.length;
    const hero = await R.pg.$('#heroFile');
    if (hero) { await hero.setInputFiles({ name: 'accueil.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') }); await R.pg.waitForTimeout(2500); }
    const up = REQLOG.slice(before).filter(x => /UPLOAD .*boutique-accueil-/.test(x) && !/\/object\/public\//.test(x));
    check('Gestion : grande image d’accueil réduite et envoyée en WebP (page publique plus rapide)', !!hero && up.length === 1 && /\.webp$/.test(up[0]), (up[0] || 'aucun envoi') + ` (${Math.round(Buffer.from(big, 'base64').length / 1024)} Ko choisis)`);
    check('Gestion : aucune erreur JavaScript', !R.e.length, R.e.join(' | '));
    await R.c.close();

    // ================= 12. V57.1 — Site public : police d'icônes réduite (12 Ko au lieu de 300 Ko) et logo léger
    // Fichiers : chaque icône écrite dans le code public existe dans la feuille réduite (sinon relancer tools/fa-public.py)
    const ALL = read('vendor/fontawesome-6.5.2/css/all.min.css'), PUBCSS = read('vendor/fontawesome-6.5.2/css/public.min.css');
    const iconNames = css => new Set([...css.matchAll(/\.(fa-[a-z0-9-]+):before/g)].map(m => m[1]));
    const allIcons = iconNames(ALL), pubIcons = iconNames(PUBCSS);
    const PUBF = ['marinade.html', 'boutique.html', 'commande.html', 'avis.html', 'client.html', 'pay.html', 'paiement.html', 'recu.html', 'confidentialite.html', '404.html', 'document.html'];
    const pubCode = PUBF.concat('js/map-kit.js', 'js/doc-kit.js', ...fs.readdirSync(path.join(ROOT, 'js/public')).filter(f => f.endsWith('.js')).map(f => 'js/public/' + f)).map(read).join('\n');
    const usedIcons = [...new Set([...pubCode.matchAll(/\bfa-[a-z0-9]+(?:-[a-z0-9]+)*/g)].map(m => m[0]))].concat('fa-bell', 'fa-motorcycle').filter(n => allIcons.has(n));
    const lost57 = usedIcons.filter(n => !pubIcons.has(n));
    check('Icônes du site public : toutes présentes dans la police réduite (sinon : python3 tools/fa-public.py)', usedIcons.length > 40 && !lost57.length, lost57.join(' ') || usedIcons.length + ' icônes');
    const fontKo = ['fa-solid-900', 'fa-regular-400', 'fa-brands-400'].map(f => fs.statSync(path.join(ROOT, 'vendor/fontawesome-6.5.2/webfonts', f + '-public.woff2')).size);
    check('Polices d’icônes du site public : moins de 30 Ko au total (au lieu d’environ 300 Ko)', fontKo.reduce((a, c) => a + c, 0) < 30 * 1024, fontKo.map(s => Math.round(s / 1024) + ' Ko').join(' + '));
    check('Pages publiques sur la feuille réduite ; l’application de gestion garde la police complète', PUBF.every(f => /fontawesome-6\.5\.2\/css\/public\.min\.css/.test(read(f)) && !/all\.min\.css/.test(read(f))) && /fontawesome-6\.5\.2\/css\/all\.min\.css/.test(read('index.html')));
    const h10 = buf => require('crypto').createHash('sha256').update(buf).digest('hex').slice(0, 10);
    const cssV = h10(fs.readFileSync(path.join(ROOT, 'vendor/fontawesome-6.5.2/css/public.min.css')));
    const fontV = ['fa-solid-900', 'fa-regular-400', 'fa-brands-400'].every(f => PUBCSS.includes(`${f}-public.woff2?v=${h10(fs.readFileSync(path.join(ROOT, 'vendor/fontawesome-6.5.2/webfonts', f + '-public.woff2')))}`));
    check('Feuille et polices réduites appelées avec leur empreinte (?v=…) : rechargées après une régénération malgré le cache d’un an', fontV && PUBF.every(f => read(f).includes('public.min.css?v=' + cssV)), 'v=' + cssV);
    check('Logo du site public léger (WebP de 112 px, moins de 10 Ko) dans l’en-tête et le pied de page', fs.statSync(path.join(ROOT, 'assets/icons/public-112.webp')).size < 10 * 1024
      && ['marinade.html', 'boutique.html', '404.html', 'js/public/site.js'].every(f => /<img src="\/?assets\/icons\/public-112\.webp"/.test(read(f)) && !/<img src="\/?assets\/icons\/public-192\.png"/.test(read(f))));
    // Table des caractères (cmap) d'une police WOFF2, lue sans dépendance : en-tête, répertoire des tables, flux Brotli
    const woff2Cmap = file => {
      const buf = fs.readFileSync(file); const n = buf.readUInt16BE(12); let o = 48; const tabs = [];
      const b128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const x = buf[o++]; v = v * 128 + (x & 127); if (!(x & 128)) return v; } throw new Error('UIntBase128'); };
      for (let i = 0; i < n; i++) { const fl = buf[o++]; const tag = (fl & 63) === 63 ? (o += 4, buf.toString('latin1', o - 4, o)) : (fl & 63); const ver = fl >> 6; const len = b128();
        const tr = (tag === 10 || tag === 11) ? ver !== 3 : ver !== 0; tabs.push({ tag, len: tr ? b128() : len }); }
      const data = require('zlib').brotliDecompressSync(buf.subarray(o, o + buf.readUInt32BE(20))); let p0 = 0, cmap = null;
      for (const t of tabs) { if (t.tag === 0 || t.tag === 'cmap') cmap = data.subarray(p0, p0 + t.len); p0 += t.len; }
      const cps = new Set(), nt = cmap.readUInt16BE(2);
      for (let i = 0; i < nt; i++) { const st = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4)); const fmt = st.readUInt16BE(0);
        if (fmt === 4) { const seg = st.readUInt16BE(6) / 2; for (let s = 0; s < seg; s++) { const end = st.readUInt16BE(14 + s * 2), start = st.readUInt16BE(16 + seg * 2 + s * 2); for (let c = start; c <= end && c !== 0xffff; c++) cps.add(c); } }
        if (fmt === 12) { const g = st.readUInt32BE(12); for (let s = 0; s < g; s++) for (let c = st.readUInt32BE(16 + s * 12); c <= st.readUInt32BE(20 + s * 12); c++) cps.add(c); } }
      return cps;
    };
    const WF = f => path.join(ROOT, 'vendor/fontawesome-6.5.2/webfonts', f + '-public.woff2');
    const CMAP = { solid: woff2Cmap(WF('fa-solid-900')), regular: woff2Cmap(WF('fa-regular-400')), brands: woff2Cmap(WF('fa-brands-400')) };
    const pubCps = [...PUBCSS.matchAll(/:before\{content:"\\([0-9a-f]+)"\}/g)].map(m => parseInt(m[1], 16));
    check('Police réduite : chaque icône de la feuille publique a son dessin dans au moins une des 3 polices', pubCps.length > 40 && pubCps.every(c => CMAP.solid.has(c) || CMAP.regular.has(c) || CMAP.brands.has(c)) && !CMAP.solid.has(0xe50c), pubCps.length + ' icônes, ' + CMAP.solid.size + ' dessins pleins');
    // Navigateur : chaque icône visible a sa règle ; son caractère doit exister dans la police réduite qu'elle utilise
    const iconAudit = pg => pg.evaluate(async () => {
      await document.fonts.ready;
      const MOD = /^fa-(solid|regular|brands|classic|spin|spin-pulse|fw|lg|xs|sm|xl|2xs|2xl|[1-9]0?x|beat|beat-fade|bounce|fade|flip|shake|rotate-\d+|rotate-by|flip-horizontal|flip-vertical|flip-both|stack|stack-1x|stack-2x|inverse|border|pull-left|pull-right|li|ul|width-auto)$/;
      const out = [];
      for (const el of document.querySelectorAll('[class*="fa-"]')) {
        const names = [...el.classList].filter(k => /^fa-/.test(k) && !MOD.test(k)); if (!names.length || !el.getClientRects().length) continue;
        const cs = getComputedStyle(el, '::before'); const ch = (cs.content || '').replace(/^["']|["']$/g, '');
        out.push({ names: names.join(' '), cp: ch && cs.content !== 'none' && cs.content !== 'normal' ? ch.codePointAt(0) : 0, fam: cs.fontFamily, w: cs.fontWeight });
      }
      const fonts = performance.getEntriesByType('resource').map(r => r.name).filter(u => /webfonts\//.test(u)).map(u => u.split('/').pop());
      return { list: out, fonts };
    }).then(({ list, fonts }) => {
      const bad = list.filter(x => { if (!x.cp) return true; const set = /Brands/.test(x.fam) ? CMAP.brands : /Free/.test(x.fam) ? (Number(x.w) >= 600 ? CMAP.solid : CMAP.regular) : null; return !set || !set.has(x.cp); })
        .map(x => x.names + (x.cp ? ' : dessin absent de la police' : ' : règle absente'));
      return { n: list.length, bad: [...new Set(bad)], fonts };
    });
    ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await visitor(ctx); p = await ctx.newPage();
    const ierr = []; p.on('pageerror', e => ierr.push(e.message)); const audits = []; let seenFonts = [];
    const audit = async label => { const a = await iconAudit(p); audits.push([label, a]); seenFonts = seenFonts.concat(a.fonts); };
    for (const pg of ['marinade.html', 'commande.html', 'avis.html', 'client.html', 'pay.html', 'paiement.html', 'recu.html', 'confidentialite.html', '404.html', 'document.html']) { await p.goto(base + pg); await p.waitForTimeout(1500); await audit(pg); }
    await p.goto(base + 'boutique.html'); await p.waitForSelector('.card-hit', { timeout: 15000 }); await p.waitForTimeout(800); await audit('boutique');
    await p.click('.card-hit >> nth=0'); await p.waitForSelector('#pdAdd', { state: 'visible', timeout: 8000 }); await audit('boutique · fiche produit');
    await p.click('#pdAdd'); await p.waitForTimeout(500); await p.click('#cartBar'); await p.waitForTimeout(700); await audit('boutique · panier');
    await p.click('#toCheckout'); await p.waitForSelector('#orderForm', { state: 'visible', timeout: 8000 }); await p.waitForTimeout(500); await audit('boutique · commande');
    const nIcons = audits.reduce((s, [, a]) => s + a.n, 0), badI = audits.filter(([, a]) => a.bad.length).map(([l, a]) => l + ' → ' + a.bad.join(', '));
    check('Site public : chaque icône visible est bien dessinée (11 pages, fiche produit, panier, commande)', nIcons > 60 && !badI.length, badI.join(' | ') || nIcons + ' icônes vérifiées');
    seenFonts = [...new Set(seenFonts)];
    check('Site public : seules les polices réduites sont téléchargées (pas les 300 Ko d’origine)', seenFonts.length >= 1 && seenFonts.every(f => /-public\.woff2(\?v=[0-9a-f]+)?$/.test(f)), seenFonts.join(' '));
    check('Site public (police réduite) : aucune erreur JavaScript', !ierr.length, ierr.join(' | '));
    await ctx.close();
  } catch (e) { check('Exécution sans exception', false, e.stack.split('\n').slice(0, 3).join(' ')); }
  finally {
    await b.close(); srv.close();
    const ko = results.filter(r => r[0] !== 'OK ');
    results.forEach(r => console.log(r[0], r[1], r[2] ? '— ' + String(r[2]).slice(0, 220) : ''));
    console.log(`\n${results.length - ko.length}/${results.length} vérifications réussies`);
    process.exitCode = ko.length ? 1 : 0;
  }
});
