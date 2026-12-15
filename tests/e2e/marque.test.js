// V51 : repositionnement « marinades naturelles ».
// Vérifie la page d'accueil de la marque (/marinade), la boutique avec un catalogue « une seule marinade » (comme en
// production), le référencement (titres, données structurées, plan du site), la vérification Google Search Console,
// la sécurité (CSP stricte), l'absence de débordement et de texte minuscule de 320 à 1440 px.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB } = mod.exports; const OUT = path.join(__dirname, 'output', 'v51'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, String(d).slice(0, 220)]);

// Applique vercel.json comme Vercel : réécritures (/marinade, /boutique…), puis en-têtes
const vercel = JSON.parse(fs.readFileSync(ROOT + '/vercel.json', 'utf8'));
const rx = s => new RegExp('^' + s + '$');
const handlers = srv.listeners('request'); srv.removeAllListeners('request');
srv.on('request', (req, res) => {
  const p = req.url.split('?')[0];
  for (const rule of vercel.headers) if (rx(rule.source).test(p)) rule.headers.forEach(h => res.setHeader(h.key, h.value));
  const rw = vercel.rewrites.find(r => rx(r.source).test(p)); if (rw) req.url = rw.destination + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
  handlers.forEach(h => h.call(srv, req, res));
});

// Catalogue identique à la production : une seule marinade active, catégorie avec un espace final, 5 photos
const F = i => `/tests/e2e/fixtures/p${i}.png`;
const CAT = 'c0000000-0000-4000-8000-000000000001';
const MU500 = { id: 'a0000000-0000-4000-8000-000000000500', name: 'Marinade Universelle 500g', description: 'Une marinade 100 % naturelle, savoureuse et généreuse, pour viandes, poissons, volailles et légumes.', unit: 'Pot', price: 1500,
  image: F(0), images: [F(0), F(1), F(2), F(3), F(4)], ingredients: 'Oignon rouge, ail, persil, céleri, huile d’olive', allergens: 'Céleri', storage: 'À conserver au frais', category_id: CAT, available: true, is_new: true, rating: 5, reviews: 3, bundle: null, value: null };
const MU1K = { ...MU500, id: 'a0000000-0000-4000-8000-000000001000', name: 'Marinade Universelle 1Kg', price: 3000, images: [F(5)], image: F(5), available: false, rating: null, reviews: 0, is_new: false };
const catalog = (o = {}) => ({
  shop: { open: true, headline: 'Le secret de nos marmites', intro: 'Nous vous proposons une marinade universelle, une préparation 100% naturelle.', delivery: 'Livraison à Brazzaville sous 12H.', min_order: 1500,
    whatsapp: '+242069007022', hero_image: F(6), announcement: 'Livraison gratuite à partir de 30.000 FCFA', hours: 'Du lundi au samedi, de 07 h 00 à 17 h 30', facebook: 'https://www.facebook.com/lessaveursdemyra',
    momo_code: '245950', airtel_code: '245950', momo_name: 'Hermellon Glacial', cash_on_delivery: true, pickup: true, pickup_address: '370 rue Albert Bassandza, Centre-ville', card: false, airtel_api: false, ...(o.shop || {}) },
  company: { name: 'Les saveurs de Myra', phone: '+242069007022', email: 'contact@example.com', address: 'Centre-ville, Brazzaville', currency: 'FCFA' },
  zones: [{ name: 'Zone A', fee: 1000, delay: null, color: 'green', areas: ['Bacongo', 'Poto-Poto'] }],
  categories: [{ id: CAT, name: 'Marinade Universelle ', description: null, image: F(0), count: (o.products || [MU500]).length }],
  products: o.products || [MU500], popular: [MU500.id], promos: [],
});
async function visitor(ctx, cat = catalog(), fail = false) {
  await setup(ctx, 'visitor');
  await ctx.route(/rest\/v1\/rpc\/get_public_catalog/, r => fail ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"indisponible"}' }) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cat) }));
}
const watch = p => { const errs = [], csp = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 140)); }); return { errs, csp }; };
const flat = s => String(s || '').replace(/\s+/g, ' ').trim();

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}`; const b = await chromium.launch();
  try {
    // ================= 1. Page d'accueil de la marque (téléphone Android)
    let ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx);
    // Balise Google : un faux Tag Manager (rien n'est envoyé à Google) pour vérifier que la CSP le laisse charger
    await ctx.route(/googletagmanager\.com\/gtm\.js/, r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.__gtm = (window.__gtm || 0) + 1;' }));
    let p = await ctx.newPage(); let W = watch(p);
    const r = await p.goto(base + '/marinade'); await p.waitForTimeout(1500);
    const h = r.headers();
    check('Adresse /marinade servie (réécriture Vercel)', r.status() === 200 && /mqTitle/.test(await p.content()));
    check('Sécurité : CSP stricte sur /marinade (scripts du site + Google Tag Manager seulement, aucun script écrit dans la page) et cadre interdit', /script-src 'self' https:\/\/www\.googletagmanager\.com https:\/\/\*\.googletagmanager\.com;/.test(h['content-security-policy'] || '') && !/unsafe-inline|unsafe-eval/.test(/script-src[^;]*/.exec(h['content-security-policy'] || '')?.[0] || 'unsafe') && h['x-frame-options'] === 'DENY', (h['content-security-policy'] || '').slice(0, 90));
    // Audit V64 : Google n'est chargé qu'après « Accepter » dans le bandeau (consentement préalable)
    const dlOf = () => p.evaluate(() => window.dataLayer.map(x => x[0] === 'consent' ? `consent:${x[1]}:${x[2].analytics_storage}` : (x.event || x[0])).join(','));
    const gt = await p.evaluate(() => ({ first: document.head.firstElementChild?.getAttribute('src'), gtm: document.head.firstElementChild?.getAttribute('data-gtm'), n: document.querySelectorAll('script[src*="googletagmanager.com/gtm.js"]').length, loaded: window.__gtm || 0, bar: !!document.querySelector('.mc-bar [data-mc="accord"]') && !!document.querySelector('.mc-bar [data-mc="refus"]') }));
    gt.dl = await dlOf();
    check('Balise Google (GTM-TXHB8N74) : script de consentement juste après <head> ; Google NON chargé avant accord ; bandeau Refuser / Accepter', gt.first === '/js/public/gtag.js' && gt.gtm === 'GTM-TXHB8N74' && gt.n === 0 && gt.loaded === 0 && gt.dl === 'consent:default:denied' && gt.bar, JSON.stringify(gt));
    const cartH = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--mc-h'));
    await p.click('.mc-bar [data-mc="accord"]'); await p.waitForTimeout(600);
    const ga = await p.evaluate(() => ({ n: document.querySelectorAll('script[src="https://www.googletagmanager.com/gtm.js?id=GTM-TXHB8N74"]').length, loaded: window.__gtm || 0, bar: !!document.querySelector('.mc-bar'), choice: localStorage.getItem('myra_mesure_audience'), on: document.documentElement.classList.contains('mc-on') }));
    ga.dl = await dlOf();
    check('Après « Accepter » : Tag Manager chargé une seule fois, mesure accordée, publicité jamais accordée, bandeau fermé', ga.n === 1 && ga.loaded === 1 && !ga.bar && !ga.on && ga.choice === 'accord' && ga.dl === 'consent:default:denied,consent:update:granted,gtm.js' && /\d+px/.test(cartH), JSON.stringify(ga) + ' ' + cartH);
    check('Un seul H1 : « Le secret de nos marmites. »', (await p.$$('h1')).length === 1 && flat(await p.textContent('h1')) === 'Le secret de nos marmites.', await p.textContent('h1'));
    check('Sous-titre de l’accueil', flat(await p.textContent('.mq-lead')) === 'Découvrez la Marinade Universelle Les Saveurs de Myra : une touche de naturel pour révéler toute la richesse de vos plats.');
    const ctas = await p.$$eval('.mq-hero .hero-cta a', a => a.map(x => [x.textContent.trim(), x.getAttribute('href')]));
    check('Boutons « Découvrir la Marinade » et « Commander maintenant »', ctas.length === 2 && /Découvrir la Marinade/.test(ctas[0][0]) && ctas[0][1] === '#marinade' && /Commander maintenant/.test(ctas[1][0]) && ctas[1][1] === '/boutique', JSON.stringify(ctas));
    check('Accueil : vraie photo du pot (WebP + JPEG, texte alternatif)', await p.$eval('.mq-hero-art img', i => i.complete && i.naturalWidth > 0 && /pot-500g/.test(i.currentSrc) && /Marinade Universelle/.test(i.alt)));
    check('Signature et promesse présentes', /Une cuillère suffit\./.test(await p.textContent('body')) && /La marinade naturelle qui révèle le goût de vos plats\./.test(await p.textContent('#marinade')));
    check('Section « Une cuillère suffit. » avec le texte demandé', flat(await p.textContent('#spoonH')) === 'Une cuillère suffit.' && (await p.textContent('#marinade')).includes('Notre Marinade Universelle est pensée pour accompagner vos préparations culinaires et apporter une touche savoureuse à vos recettes du quotidien.'));
    const prod = flat(await p.textContent('#mqProduct'));
    check('Produit lu en direct : nom, poids net, prix réel, disponibilité', /Marinade Universelle 500g/.test(prod) && /Poids net : 500 g/.test(prod) && /1\s?500 FCFA/.test(prod) && /Disponible/.test(prod), prod.slice(0, 160));
    check('Produit : 5 vraies photos (miniatures) et avis réels', (await p.$$('#mqProduct .mq-thumbs button')).length === 5 && /5,0 \/ 5, 3 avis/.test(prod));
    await p.click('#mqProduct [data-img="2"]'); check('Miniature : change la photo principale', /p2\.png/.test(await p.getAttribute('#mqMain', 'src')));
    const wa = await p.getAttribute('#mqProduct .btn-wa', 'href');
    check('Commande WhatsApp : bon numéro et nom du produit', /wa\.me\/242069007022/.test(wa) && decodeURIComponent(wa).includes('Marinade Universelle 500g'), wa);
    await p.click('#mqProduct [data-step="1"]'); await p.click('#mqAdd'); await p.waitForTimeout(250);
    const cart = await p.evaluate(() => JSON.parse(localStorage.getItem('myra_shop_cart') || '[]'));
    check('Ajouter au panier (quantité 2) : même panier que la boutique', cart.length === 1 && cart[0].id === MU500.id && cart[0].qty === 2 && /2 articles/.test(await p.textContent('#cartBarCount')), JSON.stringify(cart));
    await p.click('#cartBar'); await p.waitForTimeout(250); await p.click('#toCheckout'); await p.waitForTimeout(300);
    check('Commande depuis l’accueil : formulaire de la boutique (livraison, paiement)', await p.isVisible('#orderForm') && /MTN MoMo/.test(await p.textContent('#orderForm')) && /À la livraison/.test(await p.textContent('#orderForm')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    await p.click('#mqMore'); await p.waitForTimeout(400);
    check('Fiche complète : composition, allergènes, conservation, avis', /Composition/.test(await p.textContent('.sheet')) && /Allergènes/.test(await p.textContent('.sheet')) && /Avis clients/.test(await p.textContent('.sheet')));
    await p.keyboard.press('Escape');
    const why = await p.$$eval('.mq-why-item h3', x => x.map(e => e.textContent.trim()));
    check('« Pourquoi choisir » : 4 blocs (Made in Congo, 100 % naturelle, pratique, plaisir)', why.join('|') === 'Made in Congo|100 % naturelle|Pratique au quotidien|Le plaisir de cuisiner', why.join('|'));
    const rec = await p.$$eval('.mq-recipe h3', x => x.map(e => e.textContent.trim()));
    check('« Nos recettes » : poulet braisé, poisson grillé, viande marinée, grillades, recettes familiales', rec.join('|') === 'Poulet braisé|Poisson grillé|Viande marinée|Grillades|Recettes familiales', rec.join('|'));
    check('Appel final : « Donnez plus de goût à vos plats. » + « Acheter ma marinade »', flat(await p.textContent('#ctaH')) === 'Donnez plus de goût à vos plats.' && /Découvrez la Marinade Universelle et laissez Les Saveurs de Myra révéler le meilleur de vos recettes\./.test(await p.textContent('.mq-cta')) && await p.$eval('.mq-cta .btn', a => /Acheter ma marinade/.test(a.textContent) && a.getAttribute('href') === '/boutique'));
    const serv = flat(await p.textContent('#mqServ'));
    check('Services affichés selon les réglages réels (livraison, retrait, paiement)', /Livraison à Brazzaville/.test(serv) && /Retrait gratuit/.test(serv) && /Paiement à la livraison/.test(serv) && /MTN MoMo et Airtel Money/.test(serv), serv);
    const body = await p.textContent('body');
    check('Plus aucune mention « fait maison » ni « plats préparés »', !/fait maison|faits maison|plats? préparés?/i.test(body));
    check('Aucune certification ou label inventé', !/certifi|label bio|\bbio\b|ISO ?\d|halal|garanti/i.test(body));
    check('Toutes les images ont un texte alternatif', await p.$$eval('img', a => a.every(i => i.hasAttribute('alt'))));
    const hs = await p.$$eval('h2', a => a.map(x => x.textContent.trim())); const h3 = (await p.$$('h3')).length;
    check('Hiérarchie des titres : H1 unique, H2 par section, H3 dans les blocs', hs.length >= 4 && h3 >= 9, hs.join(' / '));
    const ld = await p.$$eval('script[type="application/ld+json"]', s => s.map(x => JSON.parse(x.textContent)).flat());
    const org = ld.find(x => x['@type'] === 'Organization'), site = ld.find(x => x['@type'] === 'WebSite'), list = ld.find(x => x['@type'] === 'ItemList');
    check('Données structurées : Organisation (nom, logo, téléphone, réseaux réels) et Site', org && org.name === 'Les Saveurs de Myra' && org.telephone === '+242069007022' && org.sameAs.length === 3 && /public-512\.png/.test(org.logo) && site && site.publisher['@id'] === org['@id'], JSON.stringify(org).slice(0, 160));
    const pr = list?.itemListElement?.[0]?.item;
    check('Données structurées Produit en direct : prix 1500 XAF, en stock, marque, 500 g, 5 photos, 3 avis', pr && pr.offers.price === '1500' && pr.offers.priceCurrency === 'XAF' && /InStock/.test(pr.offers.availability) && pr.brand.name === 'Les saveurs de Myra' && pr.weight.value === 500 && pr.image.length === 5 && pr.aggregateRating.reviewCount === 3 && /\/boutique\?p=/.test(pr.url), JSON.stringify(pr).slice(0, 200));
    const head = await p.evaluate(() => ({ t: document.title, d: document.querySelector('meta[name=description]').content, c: document.querySelector('link[rel=canonical]').href, g: document.querySelector('meta[name="google-site-verification"]')?.content, og: document.querySelector('meta[property="og:image"]').content, tw: document.querySelector('meta[name="twitter:card"]').content, r: document.querySelector('meta[name=robots]').content }));
    check('Titre et description avec les mots-clés (marinade naturelle, Brazzaville, poulet, poisson)', /Marinade naturelle à Brazzaville/.test(head.t) && head.t.length <= 60 && /Marinade Universelle/.test(head.d) && /poulet/.test(head.d) && /poisson/.test(head.d) && /Brazzaville/.test(head.d), head.t);
    check('Canonique /marinade, indexable, Open Graph et Twitter', /\/marinade$/.test(head.c) && /^index/.test(head.r) && /og-marinade\.jpg$/.test(head.og) && head.tw === 'summary_large_image', JSON.stringify(head).slice(0, 200));
    check('Google Search Console : balise de validation présente', head.g === 'DOA3_zc6HyZkqfy4mc8l5vNWmG8jhx5IkgT3OfW4Z3Q', head.g);
    await p.screenshot({ path: OUT + '/marinade-mobile.png', fullPage: true });
    check('Accueil (téléphone) : aucune erreur JavaScript', W.errs.length === 0, W.errs.join(' | '));
    check('Accueil (téléphone) : aucune violation de sécurité', W.csp.length === 0, W.csp.join(' | '));
    await ctx.close();

    // ================= 2. Boutique avec une seule marinade (comme en production)
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx);
    p = await ctx.newPage(); W = watch(p);
    await p.goto(base + '/boutique'); await p.waitForTimeout(1500);
    check('Boutique : en-tête « Marinades naturelles, Made in Congo »', /MARINADES NATURELLES, MADE IN CONGO/.test(await p.textContent('header.top')));
    check('Boutique : une seule catégorie → section « Catégories », lien et filtres masqués', await p.$eval('#categories', e => e.hidden) && await p.$eval('#navCats', e => e.hidden) && await p.$eval('#chips', e => e.hidden));
    check('Boutique : « Les plus commandés » masqué (pas de doublon du même pot)', await p.$eval('#populaires', e => e.hidden));
    const card = flat(await p.textContent('#grid .card'));
    check('Boutique : fiche vedette (poids net, disponibilité, prix réel, WhatsApp)', await p.$eval('#grid', g => g.classList.contains('few')) && /Poids net : 500 g/.test(card) && /Disponible/.test(card) && /1\s?500 FCFA/.test(card) && /Commander sur WhatsApp/.test(card), card.slice(0, 160));
    check('Boutique : catégorie affichée sans espace parasite', await p.$eval('#grid .card-cat', e => e.textContent === 'Marinade Universelle'));
    check('Boutique : bannière réglée dans Paramètres affichée en entier, avec texte alternatif', await p.isVisible('#brandBanner img') && await p.$eval('#brandBanner img', i => i.alt.length > 10 && getComputedStyle(i).objectFit !== 'cover'));
    check('Boutique : vraie photo du pot dans l’accueil + prix « À partir de » lu en base', await p.$eval('#heroArt img', i => /pot-500g/.test(i.currentSrc)) && /1\s?500 FCFA/.test(await p.textContent('#heroArt .ha-badge')));
    await p.click('#grid [data-add]'); await p.waitForTimeout(200);
    check('Boutique : « Ajouter au panier » depuis la fiche vedette', /1 article/.test(await p.textContent('#cartBarCount')));
    await p.click('#grid .card-hit'); await p.waitForTimeout(400);
    check('Fiche produit : poids net et disponibilité, pas de choix de format (un seul format actif)', /Poids net : 500 g/.test(await p.textContent('.pd-meta')) && !(await p.$('.pd-formats')));
    await p.keyboard.press('Escape');
    const bld = await p.$$eval('script[type="application/ld+json"]', s => s.map(x => JSON.parse(x.textContent)).flat());
    const bc = bld.find(x => x['@type'] === 'BreadcrumbList');
    check('Boutique : fil d’Ariane Accueil › Boutique (données structurées)', bc && bc.itemListElement.map(x => x.name).join('>') === 'Accueil>Boutique' && /\/marinade$/.test(bc.itemListElement[0].item));
    check('Boutique : titre « Acheter votre marinade à Brazzaville »', /Acheter votre marinade à Brazzaville/.test(await p.title()));
    check('Boutique : plus aucune mention « fait maison »', !/fait maison|faits maison/i.test(await p.textContent('body')));
    check('Boutique : lien « Accueil » vers /marinade', await p.$eval('#mainNav a[href="/marinade"]', a => /Accueil/.test(a.textContent)));
    await p.screenshot({ path: OUT + '/boutique-mobile.png', fullPage: true });
    check('Boutique (téléphone) : aucune erreur JavaScript ni violation de sécurité', W.errs.length === 0 && W.csp.length === 0, W.errs.concat(W.csp).join(' | '));
    await ctx.close();

    // ================= 3. Deux formats actifs (le jour où le pot de 1 kg est activé)
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx, catalog({ products: [MU500, MU1K] }));
    p = await ctx.newPage(); W = watch(p);
    await p.goto(base + '/marinade'); await p.waitForTimeout(1300);
    const fm = await p.$$eval('#mqProduct [data-fmt]', a => a.map(x => x.textContent.trim()));
    check('Accueil : formats 500 g et 1 kg proposés, 500 g (disponible) par défaut', fm.join('|') === '500 g|1 kg' && /Disponible/.test(await p.textContent('#mqProduct .mq-meta')), fm.join('|'));
    await p.click('#mqProduct [data-fmt]:nth-of-type(2)'); await p.waitForTimeout(150);
    const p1k = flat(await p.textContent('#mqProduct'));
    check('Accueil : choisir 1 kg affiche son prix réel et « Sur commande »', /3\s?000 FCFA/.test(p1k) && /Sur commande/.test(p1k) && /Poids net : 1 kg/.test(p1k), p1k.slice(0, 160));
    await p.goto(base + '/boutique?p=' + MU500.id); await p.waitForTimeout(1300);
    check('Fiche produit : choix des formats (500 g / 1 kg)', (await p.$$('.pd-formats [data-fmt]')).length === 2);
    await p.click('.pd-formats [data-fmt]:not(.on)'); await p.waitForTimeout(300);
    check('Fiche produit : passer au format 1 kg ouvre sa fiche', /Marinade Universelle 1Kg/.test(await p.textContent('.sheet h2')));
    check('Deux formats : la grille reste en « fiche vedette »', await p.$eval('#grid', g => g.classList.contains('few')) && (await p.$$('#grid .card')).length === 2);
    check('Formats : aucune erreur JavaScript', W.errs.length === 0, W.errs.join(' | '));
    await ctx.close();

    // ================= 4. Boutique fermée, puis catalogue indisponible
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx, catalog({ shop: { open: false } }));
    p = await ctx.newPage(); await p.goto(base + '/marinade'); await p.waitForTimeout(1200);
    check('Boutique fermée : l’accueil propose WhatsApp seulement', !(await p.$('#mqAdd')) && await p.isVisible('#mqProduct .btn-wa') && /momentanément fermée/.test(await p.textContent('#mqProduct')));
    await ctx.close();
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx, catalog(), true);
    p = await ctx.newPage(); W = watch(p); await p.goto(base + '/marinade'); await p.waitForTimeout(1200);
    check('Catalogue indisponible : message clair et lien vers la boutique, sans erreur', /Retrouvez le prix/.test(await p.textContent('#mqProduct')) && await p.isVisible('#mqProduct a[href="/boutique"]') && W.errs.length === 0, W.errs.join(' | '));
    await ctx.close();

    // ================= 5. Responsive : pas de débordement ni de texte minuscule (320 → 1440 px)
    for (const url of ['/marinade', '/boutique']) {
      const over = [], tiny = [];
      for (const w of [320, 360, 375, 414, 768, 1024, 1440]) {
        const c = await b.newContext({ viewport: { width: w, height: 820 }, serviceWorkers: 'block' }); await visitor(c);
        const q = await c.newPage(); await q.goto(base + url); await q.waitForTimeout(1100);
        const ov = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (ov > 1) over.push(`${w}px:+${ov}`);
        // Rien ne dépasse d'une carte (les cartes masquent ce qui dépasse : un bouton coupé ne se voit pas sur la page)
        const cut = await q.evaluate(() => { const out = []; document.querySelectorAll('#mqProduct, #grid .card').forEach(c => { const r = c.getBoundingClientRect(); if (!r.width) return;
          // (la bande de miniatures défile volontairement de côté : on vérifie la bande, pas chaque miniature)
          c.querySelectorAll('a.btn, button, .mq-price, h3, h2, .mq-thumbs').forEach(e => { if (e.closest('.mq-thumbs') && !e.matches('.mq-thumbs')) return; const x = e.getBoundingClientRect(); if (x.width && (x.right > r.right + 1 || x.left < r.left - 1 || (!e.matches('.mq-thumbs') && e.scrollWidth > e.clientWidth + 1))) out.push((e.id || e.className || e.tagName).toString().slice(0, 24)); }); });
          return [...new Set(out)].slice(0, 4); }); if (cut.length) over.push(`${w}px coupé: ${cut.join(', ')}`);
        const small = await q.evaluate(() => { const out = []; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) { const n = walk.currentNode; if (!n.textContent.trim()) continue; const e = n.parentElement; if (!e || e.closest('[hidden],.sr,.skip,script,style,noscript,#layer')) continue;
            const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 12) out.push(`${e.tagName.toLowerCase()}.${e.className}:${fs}px «${n.textContent.trim().slice(0, 20)}»`); }
          return [...new Set(out)].slice(0, 4); });
        if (small.length) tiny.push(`${w}px ${small.join(', ')}`);
        if (w === 320 || w === 1440) await q.screenshot({ path: `${OUT}/${url.slice(1)}-${w}.png`, fullPage: w === 1440 });
        await c.close();
      }
      check(`${url} : pas de débordement horizontal (320 → 1440 px)`, over.length === 0, over.join(', '));
      check(`${url} : aucun texte de moins de 12 px`, tiny.length === 0, tiny.join(' ; '));
    }

    // ================= 6. Fichiers : Search Console, plan du site, robots, écran de connexion
    const gv = await (await fetch(base + '/google42a926f6c1052d9b.html')).text();
    check('Google Search Console : fichier de validation servi tel quel', gv === 'google-site-verification: google42a926f6c1052d9b.html', JSON.stringify(gv));
    const sm = fs.readFileSync(ROOT + '/sitemap.xml', 'utf8');
    check('Plan du site : /marinade (priorité 1.0) et /boutique, avec les vraies photos du pot', /<loc>https:\/\/lessaveursdemyra\.vercel\.app\/marinade<\/loc>[\s\S]*?<priority>1\.0<\/priority>/.test(sm) && /\/boutique<\/loc>/.test(sm) && /pot-500g\.jpg/.test(sm) && (sm.match(/<url>/g) || []).length === 2);
    check('robots.txt : tout autorisé + plan du site', /Allow: \//.test(fs.readFileSync(ROOT + '/robots.txt', 'utf8')) && /Sitemap: https:\/\/lessaveursdemyra\.vercel\.app\/sitemap\.xml/.test(fs.readFileSync(ROOT + '/robots.txt', 'utf8')));
    // Balise Google : présente une seule fois sur les pages publiques sans jeton dans l'adresse, absente ailleurs
    // Depuis l'audit V64 : la balise passe par /js/public/gtag.js (consentement d'abord), jamais de gtm.js en dur dans la page
    const tagCount = f => { const h = fs.readFileSync(path.join(ROOT, f), 'utf8'); return /googletagmanager\.com\/gtm\.js/.test(h) ? 99 : (h.match(/<script src="\/js\/public\/gtag\.js" data-gtm="GTM-TXHB8N74"><\/script>/g) || []).length; };
    const withTag = ['marinade.html', 'boutique.html', 'commande.html'], without = ['index.html', 'client.html', 'avis.html', 'pay.html', 'recu.html', 'document.html', 'loyverse.html'];
    check('Balise Google : une fois sur l’accueil marque, la boutique et le suivi de commande', withTag.every(f => tagCount(f) === 1 && /<head>\s*<!-- GOOGLE-TAG:BEGIN/.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))), withTag.map(f => f + ':' + tagCount(f)).join(' '));
    check('Balise Google : absente de l’espace de gestion et des pages à lien privé (client, avis, paiement, reçu, document)', without.every(f => tagCount(f) === 0), without.map(f => f + ':' + tagCount(f)).join(' '));
    const cspOf = async u => (await fetch(base + u)).headers.get('content-security-policy') || '';
    const allowed = await Promise.all(['/marinade', '/boutique', '/commander', '/suivi', '/boutique.html', '/commande.html', '/marinade.html'].map(cspOf));
    const strictP = await Promise.all(['/client.html', '/avis.html', '/pay.html', '/recu.html', '/document.html', '/'].map(cspOf));
    check('CSP : Google autorisé seulement sur les pages qui ont la balise ; pages privées et gestion inchangées', allowed.every(c => /googletagmanager/.test(c) && /connect-src[^;]*google-analytics/.test(c) && /frame-ancestors 'none'/.test(c)) && strictP.every(c => c && !/google(tagmanager|-analytics)/.test(c)) && strictP.slice(0, 4).every(c => /script-src 'self';/.test(c)), strictP.map(c => c.slice(0, 30)).join(' | '));
    const idx = fs.readFileSync(ROOT + '/index.html', 'utf8');
    check('Espace de gestion « / » inchangé : connexion + balise Search Console + lien client vers /marinade', /id="loginForm"/.test(idx) && /google-site-verification" content="DOA3_/.test(idx) && /class="auth-client-link" href="\/marinade"/.test(idx) && /noindex/.test(idx));
    const mf = JSON.parse(fs.readFileSync(ROOT + '/manifest.webmanifest', 'utf8'));
    check('Application installée : démarre toujours sur « / » (aucune adresse déplacée)', mf.start_url === './' && mf.scope === './');
    for (const f of ['assets/marinade/pot-500g.webp', 'assets/marinade/pot-500g-560.webp', 'assets/og/og-marinade.jpg', 'assets/og/og-boutique.jpg'])
      check(`Image légère : ${f} (< 160 Ko)`, fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).size < 160 * 1024, fs.existsSync(path.join(ROOT, f)) ? Math.round(fs.statSync(path.join(ROOT, f)).size / 1024) + ' Ko' : 'absent');
    // ================= 7. V52 : photos des recettes, page Confidentialité, refus de la mesure d'audience
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx);
    await ctx.route(/rest\/v1\/rpc\/get_public_recipe_images/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ poulet: F(1), grillades: 'javascript:alert(1)', famille: '//pirate.example/x.png' }) }));
    await ctx.route(/googletagmanager\.com\/gtm\.js/, r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.__gtm = 1;' }));
    p = await ctx.newPage(); W = watch(p); await p.goto(base + '/marinade'); await p.waitForTimeout(1500);
    const rp = await p.$$eval('.mq-recipe', a => a.map(c => [c.dataset.recipe, c.querySelector('.mq-r-photo')?.getAttribute('src') || '', c.querySelector('.mq-r-photo')?.alt || '', getComputedStyle(c.querySelector('.mq-r-ico')).display]));
    check('Recettes : la vraie photo publiée s’affiche (texte alternatif), l’icône laisse la place', rp[0][0] === 'poulet' && /p1\.png$/.test(rp[0][1]) && /Poulet braisé/.test(rp[0][2]) && rp[0][3] === 'none' && rp[1][1] === '' && rp[1][3] !== 'none', JSON.stringify(rp[0]));
    check('Recettes : adresses invalides ou étrangères ignorées (sécurité)', rp.find(x => x[0] === 'grillades')[1] === '' && rp.find(x => x[0] === 'famille')[1] === '', JSON.stringify(rp.slice(3)));
    check('Accueil : lien « Confidentialité » en pied de page', await p.$eval('.foot-bottom a[href="/confidentialite"]', a => /Confidentialité/.test(a.textContent)));
    check('Recettes avec photo : aucune erreur ni violation de sécurité', W.errs.length === 0 && W.csp.length === 0, W.errs.concat(W.csp).join(' | '));
    // Page Confidentialité : stricte, sans Google, choix gardé sur l'appareil puis transmis à Google avant son chargement
    const rc = await p.goto(base + '/confidentialite'); await p.waitForTimeout(900);
    const ch = rc.headers();
    check('/confidentialite : page servie, CSP stricte sans Google, cadre interdit', rc.status() === 200 && /script-src 'self';/.test(ch['content-security-policy'] || '') && !/googletagmanager|google-analytics/.test(ch['content-security-policy'] || '') && ch['x-frame-options'] === 'DENY' && !(await p.$('script[src*="googletagmanager"]')), (ch['content-security-policy'] || '').slice(0, 30));
    const legal = flat(await p.textContent('main'));
    check('/confidentialite : commandes, paniers non terminés, avis, appareil, mesure d’audience et pages exclues', /votre nom, votre téléphone/.test(legal) && /commande non terminée/.test(legal) && /Vos avis/.test(legal) && /votre panier/.test(legal) && /Google Tag Manager et Google Analytics/.test(legal) && /espace client, les avis, les pages de paiement, les reçus et les documents/.test(legal) && !/certifi|garanti|fait maison/i.test(legal));
    check('/confidentialite : en-tête et pied de page de la marque (plus de « fait maison »)', /MARINADES NATURELLES, MADE IN CONGO/.test(await p.textContent('header')) && /Marinade Universelle/.test(await p.textContent('footer')));
    await p.click('#maRefuse'); await p.waitForTimeout(150);
    check('Refuser la mesure d’audience : choix gardé sur l’appareil et affiché', await p.evaluate(() => localStorage.getItem('myra_mesure_audience')) === 'refus' && /refusée sur cet appareil/.test(await p.textContent('#maState')) && await p.getAttribute('#maRefuse', 'aria-pressed') === 'true' && await p.getAttribute('#maAccept', 'aria-pressed') === 'false');
    await p.goto(base + '/marinade'); await p.waitForTimeout(800);
    const dl = await p.evaluate(() => window.dataLayer.map(x => Array.from(x)).map(x => x[0] === 'consent' ? `consent:${x[1]}:${x[2].analytics_storage}:${x[2].ad_storage}` : x[0]));
    check('Après refus : Google jamais chargé, consentement refusé, plus de bandeau', dl.join(',') === 'consent:default:denied:denied' && !(await p.$('script[src*="googletagmanager.com/gtm.js"]')) && !(await p.$('.mc-bar')), dl.join(','));
    await p.click('.foot-legal [data-consent]'); await p.waitForTimeout(200);
    check('Lien « Cookies » du pied de page : rouvre le bandeau (choix actuel rappelé, focus sur le premier bouton)', /Choix actuel : refusé/.test(await p.textContent('.mc-bar')) && await p.evaluate(() => document.activeElement?.getAttribute('data-mc')) === 'refus' && p.url().endsWith('/marinade'));
    await p.goto(base + '/confidentialite'); await p.waitForTimeout(500); await p.click('#maAccept'); await p.waitForTimeout(150);
    await p.goto(base + '/marinade'); await p.waitForTimeout(800);
    check('Accepter depuis /confidentialite : Google chargé à la visite suivante, sans bandeau', await p.evaluate(() => localStorage.getItem('myra_mesure_audience')) === 'accord' && (await p.$$('script[src*="googletagmanager.com/gtm.js"]')).length === 1 && !(await p.$('.mc-bar')));
    await p.goto(base + '/suivi'); await p.waitForTimeout(900);
    check('Suivi de commande : marque à jour (plus de « fait maison ») + lien Confidentialité', !/fait maison|faits maison/i.test(await p.textContent('body')) && !!(await p.$('footer a[href="/confidentialite"]')));
    await ctx.close();
    for (const w of [320, 1440]) {
      const c = await b.newContext({ viewport: { width: w, height: 820 }, serviceWorkers: 'block' }); await visitor(c); const q = await c.newPage(); await q.goto(base + '/confidentialite'); await q.waitForTimeout(700);
      check(`/confidentialite à ${w} px : pas de débordement`, await q.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1); if (w === 320) await q.screenshot({ path: OUT + '/confidentialite-320.png', fullPage: true }); await c.close();
    }
    // Espace de gestion : Boutique en ligne › Photos des recettes
    DB.shop_settings[0].recipe_images = { poulet: F(1) };
    const ac = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await setup(ac, true);
    await ac.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    const ap = await ac.newPage(); const aerr = []; ap.on('pageerror', e => aerr.push(e.message));
    await ap.goto(base + '/'); await ap.waitForTimeout(2500); await ap.evaluate(() => window.MyraApp.navigate('shop')); await ap.waitForTimeout(1500);
    const slots = await ap.$$eval('#recipePhotos .rcp-slot', a => a.map(x => [x.querySelector('b').textContent, !!x.querySelector('img'), x.querySelector('label').textContent.trim()]));
    check('Gestion › Boutique : 5 emplacements « Photos des recettes », la photo publiée est visible', slots.length === 5 && slots[0][1] && slots[0][2] === 'Remplacer' && !slots[1][1] && slots[1][2] === 'Ajouter', JSON.stringify(slots));
    await ap.setInputFiles('[data-rcp="poisson"]', path.join(__dirname, 'fixtures/p2.png')); await ap.waitForTimeout(1500);
    check('Gestion : ajouter la photo « Poisson grillé » l’enregistre pour la page Marinade', /recette-poisson-\d+\.png$/.test(DB.shop_settings[0].recipe_images?.poisson || '') && /p1\.png$/.test(DB.shop_settings[0].recipe_images.poulet), JSON.stringify(DB.shop_settings[0].recipe_images));
    await ap.click('[data-rcp-del="poulet"]'); await ap.waitForTimeout(1200);
    check('Gestion : retirer une photo', !('poulet' in DB.shop_settings[0].recipe_images) && 'poisson' in DB.shop_settings[0].recipe_images, JSON.stringify(DB.shop_settings[0].recipe_images));
    check('Gestion › Boutique : aucune erreur', aerr.length === 0, aerr.join(' | '));
    delete DB.shop_settings[0].recipe_images; await ap.evaluate(() => window.MyraApp.navigate('shop')); await ap.waitForTimeout(1200);
    check('Gestion : sans la migration V52, consigne claire au lieu des emplacements', /myra_v52_recettes\.sql/.test(await ap.textContent('#recipePhotos')) && !(await ap.$('#recipePhotos .rcp-slot')));
    await ac.close();
  } catch (e) { check('Exécution du test', false, e.stack); }
  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
