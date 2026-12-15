// Audit technique V64 : consentement avant Google, mesure interne sans cookie, anti-robots (champ piège, délai de
// 3 secondes, limite par connexion), pages légales (mentions légales, CGU), liens légaux du pied de page,
// photos allégées (srcset) et écran « Visites du site ». Faux Supabase du banc d'essai : aucune donnée réelle.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,REQLOG,products};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, REQLOG, products } = mod.exports; const OUT = path.join(__dirname, 'output', 'audit-v64'); fs.mkdirSync(OUT, { recursive: true });
const { step, send } = require('./etapes');
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, String(d).slice(0, 240)]);

// Applique vercel.json comme Vercel : en-têtes puis réécritures (/mentions-legales, /cgu, /boutique…)
const vercel = JSON.parse(fs.readFileSync(ROOT + '/vercel.json', 'utf8')); const rx = s => new RegExp('^' + s + '$');
const handlers = srv.listeners('request'); srv.removeAllListeners('request');
srv.on('request', (req, res) => {
  const p = req.url.split('?')[0];
  for (const rule of vercel.headers) if (rx(rule.source).test(p)) rule.headers.forEach(h => res.setHeader(h.key, h.value));
  const rw = vercel.rewrites.find(r => rx(r.source).test(p)); if (rw) req.url = rw.destination + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
  handlers.forEach(h => h.call(srv, req, res));
});

const TRACK = [];   // appels à track_site_event reçus par le faux Supabase
async function visitor(ctx, { consent = null } = {}) {
  await setup(ctx, 'visitor');
  await ctx.route(/rest\/v1\/rpc\/track_site_event/, r => { try { TRACK.push(JSON.parse(r.request().postData() || '{}')); } catch (_) {} return r.fulfill({ status: 204, body: '' }); });
  await ctx.route(/googletagmanager\.com\/gtm\.js/, r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.__gtm = (window.__gtm || 0) + 1;' }));
  await ctx.route(/^https:\/\/wa\.me\//, r => r.abort());
  if (consent) await ctx.addInitScript(v => { try { localStorage.setItem('myra_mesure_audience', v); } catch (_) {} }, consent);
}
const watch = p => { const errs = [], csp = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 140)); }); return { errs, csp }; };
const events = () => TRACK.map(x => x.p_event + '@' + x.p_page);
const orders = () => REQLOG.filter(x => x === 'RPC place_public_order').length;
// Remplit la commande comme dans boutique.test.js : chaque envoi s'arrête sur la première étape incomplète
const fillOrder = async p => {
  await send(p); await p.waitForTimeout(200);
  await p.fill('[name=name]', 'Grâce Mabiala'); await p.fill('[name=phone]', '06 77 88 99 00'); await send(p); await p.waitForTimeout(200);
  // Pas de touche Tab : comme un client, on appuie sur l'étape suivante juste après avoir tapé (le champ perd le focus à ce moment-là)
  await p.fill('[name=address]', '12 rue Mbochis, près du marché'); await p.fill('[name=zone]', 'Poto-Poto');
};

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}`; const b = await chromium.launch();
  try {
    // ================= 1. Visiteur sans choix : bandeau, Google absent, compteurs internes, panier jamais caché
    let ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await visitor(ctx);
    let p = await ctx.newPage(); let W = watch(p); const gtmReq = []; p.on('request', r => /googletagmanager|google-analytics/.test(r.url()) && gtmReq.push(r.url()));
    await p.goto(base + '/boutique'); await p.waitForTimeout(1500);
    check('Boutique sans choix : bandeau « Mesure d’audience » (Refuser / Accepter, lien vers la politique)', await p.isVisible('.mc-bar') && await p.getAttribute('.mc-bar', 'role') === 'region' && !!(await p.$('.mc-bar a[href="/confidentialite#mesure"]')) && (await p.$$('.mc-bar button')).length === 2);
    check('Avant tout choix : aucune requête vers Google, aucun cookie', gtmReq.length === 0 && (await ctx.cookies()).length === 0, gtmReq.join(' ') + ' ' + JSON.stringify(await ctx.cookies()));
    check('Mesure interne : « page vue » comptée sans cookie (page boutique)', events().includes('page_vue@boutique'), events().join(','));
    check('Mesure interne : seuls l’événement et la page sont envoyés (aucun identifiant)', TRACK.every(x => Object.keys(x).sort().join() === 'p_event,p_page'), JSON.stringify(TRACK[0]));
    const card = products.find(x => x.is_active !== false && x.sale_price > 0);
    await p.click(`[data-open="${card.id}"]`); await p.waitForTimeout(400); await p.click('#pdAdd'); await p.waitForTimeout(400);
    check('Ajout au panier compté', events().includes('ajout_panier@boutique'), events().join(','));
    const cov = await p.evaluate(() => { const c = document.getElementById('cartBar').getBoundingClientRect(), m = document.querySelector('.mc-bar').getBoundingClientRect(); const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2); return { free: !!hit && !!hit.closest('#cartBar'), above: c.bottom <= m.top + 1, on: document.documentElement.classList.contains('mc-on') }; });
    check('Bandeau affiché : la barre « panier » remonte au-dessus et reste cliquable', cov.free && cov.above && cov.on, JSON.stringify(cov));
    await p.screenshot({ path: OUT + '/boutique-bandeau-panier.png' });
    await p.click('.mc-bar [data-mc="refus"]'); await p.waitForTimeout(300);
    const after = await p.evaluate(() => ({ bar: !!document.querySelector('.mc-bar'), on: document.documentElement.classList.contains('mc-on'), h: document.documentElement.style.getPropertyValue('--mc-h'), choice: localStorage.getItem('myra_mesure_audience'), gtm: !!document.querySelector('script[src*="googletagmanager"]') }));
    check('« Refuser » : bandeau fermé, panier redescendu, choix gardé, Google jamais chargé', !after.bar && !after.on && !after.h && after.choice === 'refus' && !after.gtm && gtmReq.length === 0, JSON.stringify(after));
    // Commande : début compté, champ piège, puis commande réelle
    await p.click('#cartBar'); await p.waitForTimeout(300); await p.click('#toCheckout'); await p.waitForTimeout(400);
    check('Début de commande compté', events().includes('debut_commande@boutique'), events().join(','));
    check('Champ piège présent, invisible et hors du parcours clavier', await p.$eval('#orderForm .hp input[name=site_web]', i => i.tabIndex === -1 && i.closest('.hp').getAttribute('aria-hidden') === 'true' && i.getBoundingClientRect().right < 0));
    await fillOrder(p);
    // Barre d'étapes : un seul appui juste après la saisie suffit (le clic n'est plus perdu par le nouvel affichage)
    const stepOnce = await p.evaluate(() => ({ cur: document.querySelector('#ckSteps [aria-current=step]')?.dataset.goto, field: document.activeElement?.name }));
    await p.click('#ckSteps [data-goto="recap"]'); await p.waitForTimeout(250);
    const stepAfter = await p.evaluate(() => ({ cur: document.querySelector('#ckSteps [aria-current=step]')?.dataset.goto, send: !document.getElementById('sendOrder').hidden, err: document.getElementById('formErr').hidden ? '' : document.getElementById('formErr').textContent }));
    check('Barre d’étapes : un appui juste après la saisie passe au récapitulatif', stepOnce.field === 'zone' && stepAfter.cur === 'recap' && stepAfter.send && !stepAfter.err, JSON.stringify({ stepOnce, stepAfter }));
    await p.evaluate(() => { document.querySelector('[name=site_web]').value = 'http://spam.example'; });
    await p.waitForTimeout(3100); const o0 = orders(); await send(p); await p.waitForTimeout(600);
    check('Champ piège rempli (robot) : commande non envoyée au serveur, message neutre', orders() === o0 && /n’a pas pu être envoyée/.test(await p.textContent('#formErr')), await p.textContent('#formErr'));
    await p.evaluate(() => { document.querySelector('[name=site_web]').value = ''; });
    const nOrd = DB.customer_orders.length; await send(p); await p.waitForTimeout(1200);
    check('Client normal : commande enregistrée (aucun compte demandé)', DB.customer_orders.length === nOrd + 1 && await p.isVisible('.ok'), `${DB.customer_orders.length - nOrd}`);
    check('Commande envoyée comptée', events().includes('commande_envoyee@boutique'), events().join(','));
    // Délai de 3 secondes : un envoi immédiat (coordonnées déjà remplies) est retenu, le second passe
    await p.click('.ok [data-close]').catch(() => {}); await p.waitForTimeout(300);
    await p.click(`[data-open="${card.id}"]`); await p.waitForTimeout(300); await p.click('#pdBuy'); await p.waitForTimeout(250);
    await step(p, 'recap'); const o1 = orders(); const n1 = DB.customer_orders.length;
    if (await p.isVisible('#sendOrder')) await p.click('#sendOrder'); await p.waitForTimeout(150);
    const fast = await p.textContent('#formErr');
    check('Envoi en moins de 3 secondes : retenu, message « appuyez de nouveau », rien envoyé', /appuyez de nouveau/.test(fast) && orders() === o1, fast);
    await p.waitForTimeout(3100); await p.click('#sendOrder'); await p.waitForTimeout(1200);
    check('Second appui après relecture : commande enregistrée', DB.customer_orders.length === n1 + 1, String(DB.customer_orders.length - n1));
    // Limite par connexion atteinte (message du serveur, v65) : affiché tel quel, avec WhatsApp
    await p.click('.ok [data-close]').catch(() => {}); await p.waitForTimeout(300);
    const LIM = 'Plusieurs commandes viennent déjà d’être passées depuis votre connexion. Réessayez dans un moment ou écrivez-nous sur WhatsApp.';
    await ctx.route(/rest\/v1\/rpc\/place_public_order/, r => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: LIM, details: null, hint: null }) }));
    await p.click(`[data-open="${card.id}"]`); await p.waitForTimeout(300); await p.click('#pdBuy'); await p.waitForTimeout(250); await send(p); await p.waitForTimeout(800);
    check('Trop de commandes depuis la même connexion : message clair du serveur affiché', (await p.textContent('#formErr')).trim() === LIM, await p.textContent('#formErr'));
    await ctx.unroute(/rest\/v1\/rpc\/place_public_order/);
    // Clic WhatsApp compté (navigation bloquée par le test)
    await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(200);
    const waOk = await p.evaluate(() => { const a = document.querySelector('a[href^="https://wa.me/"]'); if (!a) return false; a.addEventListener('click', e => e.preventDefault(), { once: true }); a.click(); return true; });
    await p.waitForTimeout(300);
    check('Clic WhatsApp compté', waOk && events().includes('clic_whatsapp@boutique'), events().join(','));
    check('Parcours sans erreur JavaScript ni violation de sécurité', W.errs.length === 0 && W.csp.length === 0, W.errs.concat(W.csp).join(' | '));
    await ctx.close();

    // ================= 2. Visiteur qui a accepté : événements e-commerce envoyés à Google, sans donnée personnelle
    TRACK.length = 0;
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx, { consent: 'accord' });
    p = await ctx.newPage(); W = watch(p);
    await p.goto(base + '/boutique'); await p.waitForTimeout(1500);
    check('Accord déjà donné : pas de bandeau, Tag Manager chargé une fois', !(await p.$('.mc-bar')) && await p.evaluate(() => window.__gtm) === 1);
    await p.click(`[data-open="${card.id}"]`); await p.waitForTimeout(400); await p.click('#pdAdd'); await p.waitForTimeout(300);
    await p.click('#cartBar'); await p.waitForTimeout(300); await p.click('#toCheckout'); await p.waitForTimeout(300);
    await fillOrder(p); await send(p); await p.waitForTimeout(1200);
    const dl = await p.evaluate(() => window.dataLayer.filter(x => x && x.event).map(x => ({ event: x.event, ecommerce: x.ecommerce || null })));
    const ev = n => dl.find(x => x.event === n);
    check('Google : add_to_cart, begin_checkout et purchase (FCFA, montant, produits, numéro de commande)', ev('add_to_cart')?.ecommerce?.currency === 'XAF' && ev('add_to_cart').ecommerce.items?.[0]?.item_name === card.name && !!ev('begin_checkout') && ev('purchase')?.ecommerce?.transaction_id === DB.customer_orders[0].order_number && ev('purchase').ecommerce.value > 0, JSON.stringify(dl.map(x => x.event)));
    const all = JSON.stringify(await p.evaluate(() => window.dataLayer));
    check('Google : ni nom, ni téléphone, ni adresse dans les données envoyées', !/Grâce|Mabiala|77 88 99|Mbochis|Poto-Poto/.test(all), all.slice(0, 120));
    check('Mesure interne : comptée aussi avec l’accord (mêmes événements)', ['page_vue@boutique', 'ajout_panier@boutique', 'debut_commande@boutique', 'commande_envoyee@boutique'].every(e => events().includes(e)), events().join(','));
    check('Accord : aucune erreur ni violation de sécurité', W.errs.length === 0 && W.csp.length === 0, W.errs.concat(W.csp).join(' | '));
    await ctx.close();

    // ================= 3. Pages légales : informations venant de la base, « Non renseigné » si absentes
    ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await visitor(ctx);
    let legalFail = false;
    await ctx.route(/rest\/v1\/rpc\/get_public_legal/, r => legalFail ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"indisponible"}' })
      : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Les Saveurs de Myra', legal_form: null, share_capital: '', rccm: null, niu: null, address: 'Centre-ville, Brazzaville', phone: '+242069007022', email: null, director: null, vat_registered: false, whatsapp: '+242069007022', hours: 'Du lundi au samedi' }) }));
    p = await ctx.newPage(); W = watch(p);
    let r = await p.goto(base + '/mentions-legales'); await p.waitForTimeout(1200);
    const h = r.headers(), dlTxt = (await p.textContent('#mlId')).replace(/\s+/g, ' ');
    check('/mentions-legales : servie, CSP stricte sans Google, non indexée', r.status() === 200 && /script-src 'self';/.test(h['content-security-policy'] || '') && !/googletagmanager/.test(h['content-security-policy'] || '') && /noindex/.test(await p.getAttribute('meta[name=robots]', 'content')) && !(await p.$('.mc-bar')));
    const nrCount = (await p.$$('#mlId .nr')).length;
    check('/mentions-legales : données réelles affichées, manquantes marquées « Non renseigné » (rien d’inventé)', /Les Saveurs de Myra/.test(dlTxt) && /Centre-ville, Brazzaville/.test(dlTxt) && nrCount === 6 && !!(await p.$('#mlId a[href="tel:+242069007022"]')), `${nrCount} non renseignés ; ${dlTxt.slice(0, 160)}`);
    check('/mentions-legales : hébergeurs indiqués (Vercel, Supabase)', /Vercel Inc\./.test(await p.textContent('main')) && /Supabase/.test(await p.textContent('main')));
    await p.screenshot({ path: OUT + '/mentions-legales-mobile.png', fullPage: true });
    legalFail = true; await p.reload(); await p.waitForTimeout(1000);
    check('/mentions-legales : base indisponible, message honnête (aucune valeur inventée)', /Momentanément indisponibles/.test(await p.textContent('#mlId')));
    await ctx.route(/rest\/v1\/rpc\/get_public_catalog/, async rt => { const res = await rt.fetch(); const j = await res.json(); j.zones = [{ name: 'Zone A', fee: 1000, areas: ['Bacongo', 'Poto-Poto'] }, { name: 'Zone B', fee: 0, areas: [] }]; j.shop = { ...j.shop, min_order: 1500, free_delivery_from: 30000 }; return rt.fulfill({ response: res, body: JSON.stringify(j) }); });
    await p.evaluate(() => localStorage.removeItem('myra_shop_catalog'));
    r = await p.goto(base + '/cgu'); await p.waitForFunction(() => !/Chargement/.test(document.getElementById('cgPay')?.textContent || 'Chargement'), null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
    const cg = (await p.textContent('main')).replace(/\s+/g, ' ');
    check('/cgu : servie, CSP stricte, non indexée', r.status() === 200 && /script-src 'self';/.test(r.headers()['content-security-policy'] || '') && /noindex/.test(await p.getAttribute('meta[name=robots]', 'content')));
    const cgPay = (await p.textContent('#cgPay')).replace(/\s+/g, ' '), cgZ = (await p.textContent('#cgZones').catch(() => '')).replace(/\s+/g, ' ');
    check('/cgu : moyens de paiement, zones, minimum et livraison offerte lus dans la boutique (rien d’écrit en dur)', (await p.$$('#cgPay li')).length >= 1 && /livraison|Mobile Money/i.test(cgPay) && /Zone A : 1 000 FCFA \(Bacongo, Poto-Poto\)/.test(cgZ) && /Zone B : livraison offerte/.test(cgZ) && /1 500 FCFA/.test(cg) && /30 000 FCFA/.test(cg), cgPay + ' | zones : ' + cgZ);
    check('/cgu : paiement en ligne compté seulement après confirmation du partenaire', /confirm/i.test(cg));
    check('Pages légales : aucune erreur ni violation de sécurité', W.errs.length === 0 && W.csp.length === 0, W.errs.concat(W.csp).join(' | '));
    // Liens légaux du pied de page sur toutes les pages publiques
    const legalLinks = [];
    for (const u of ['/marinade', '/boutique', '/suivi', '/confidentialite', '/mentions-legales', '/cgu', '/404.html']) {
      await p.goto(base + u).catch(() => {}); await p.waitForTimeout(700);
      const l = await p.$$eval('footer a', a => a.map(x => x.getAttribute('href')));
      legalLinks.push([u, ['/mentions-legales', '/cgu', '/confidentialite'].every(x => l.includes(x))]);
    }
    check('Pied de page : Mentions légales, Conditions de vente, Confidentialité sur toutes les pages publiques', legalLinks.every(x => x[1]), legalLinks.filter(x => !x[1]).map(x => x[0]).join(', '));
    await ctx.close();

    // ================= 4. Photos allégées : copies réduites (srcset) et image principale préchargée
    ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await visitor(ctx);
    p = await ctx.newPage(); await p.goto(base + '/boutique'); await p.waitForTimeout(1000);
    const ss = await p.evaluate(() => window.MyraPhoto.srcset('/assets/photos/161102f4-9007-4dfe-9bcd-7b35e354f0ba.webp'));
    const smalls = fs.readdirSync(ROOT + '/assets/photos').filter(f => /-360\.webp$/.test(f));
    check('Photos produits : copie réduite 360 px proposée au navigateur (srcset), fichiers présents et légers', /-360\.webp 360w/.test(ss) && smalls.length >= 6 && smalls.every(f => fs.statSync(ROOT + '/assets/photos/' + f).size < 60 * 1024), ss + ' ; ' + smalls.length);
    check('Photos produits : bannière exclue, adresse inconnue sans srcset', await p.evaluate(() => window.MyraPhoto.srcset('/assets/photos/boutique-accueil-1795865072293.webp') === '' && window.MyraPhoto.srcset('/x.webp') === ''));
    const pre = fs.readFileSync(ROOT + '/marinade.html', 'utf8');
    check('Accueil : photo principale préchargée (priorité haute, tailles 560/720/960)', /rel="preload" as="image"[^>]*imagesrcset="[^"]*pot-500g-560\.webp 560w[^"]*pot-500g-720\.webp 720w/.test(pre) && /fetchpriority="high"/.test(pre) && fs.existsSync(ROOT + '/assets/marinade/pot-500g-720.webp'));
    await ctx.close();

    // ================= 5. Application : écran « Visites du site » (direction)
    ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await setup(ctx, true);
    await ctx.addInitScript(() => { try { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); } catch (_) {} });
    const STATS = { from: '2026-11-15', totals: { page_vue: 1200, ajout_panier: 180, debut_commande: 60, commande_envoyee: 24, clic_whatsapp: 41, clic_appel: 7, suivi_commande: 15 }, pages: { marinade: 700, boutique: 450, suivi: 50 }, days: [{ day: '2026-12-13', event: 'page_vue', n: 52 }, { day: '2026-12-14', event: 'page_vue', n: 61 }, { day: '2026-12-14', event: 'ajout_panier', n: 9 }], web_orders: 21 };
    const asked = [];
    await ctx.route(/rest\/v1\/rpc\/get_site_stats/, r => { asked.push(JSON.parse(r.request().postData() || '{}').p_days); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(STATS) }); });
    await ctx.route(/rest\/v1\/rpc\/get_abuse_summary/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ hits_24h: { commande: 3, avis: 1 }, alerts_7d: 0, last_alert: null }) }));
    p = await ctx.newPage(); W = watch(p); await p.goto(base + '/'); await p.waitForTimeout(2200);
    check('Menu Pilotage : entrée « Visites du site »', await p.evaluate(() => !!document.querySelector('[data-page="site_stats"], [data-nav="site_stats"], a[href="#/site_stats"]') || /Visites du site/.test(document.body.innerText)));
    await p.evaluate(() => window.MyraApp.navigate('site_stats')); await p.waitForTimeout(1200);
    const vs = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    check('Visites du site : pages vues, taux d’ajout au panier, commandes web lues dans la base, clics WhatsApp', /1 ?200/.test(vs) && /15 %/.test(vs) && /Commandes web enregistrées/.test(vs) && /\b21\b/.test(vs) && /\b41\b/.test(vs), vs.slice(0, 220));
    check('Visites du site : répartition par page et protection contre les abus', /Accueil Marinade/.test(vs) && /Protection contre les abus/.test(vs) && /3 commandes web/.test(vs));
    await p.selectOption('#ssDays', '7'); await p.waitForTimeout(600);
    check('Visites du site : changement de période (7 jours) relu sur le serveur', asked.includes(7) && asked.includes(30), JSON.stringify(asked));
    await p.screenshot({ path: OUT + '/visites-du-site.png', fullPage: true });
    check('Application : aucune erreur JavaScript', W.errs.length === 0, W.errs.join(' | '));
    await ctx.close();
  } catch (e) { check('Exécution du test', false, e.message.split('\n')[0]); }
  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
