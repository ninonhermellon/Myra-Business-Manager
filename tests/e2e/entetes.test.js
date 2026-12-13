// En-têtes de sécurité (vercel.json) : présence des en-têtes demandés par l'audit, et vérification que
// l'isolation inter-origines (Cross-Origin-Embedder-Policy) ne casse rien : application, documents imprimables,
// service worker, boutique avec photo hébergée sur Supabase (sans en-tête CORP, comme le stockage public).
// Le serveur de test applique les règles « headers » de vercel.json, dans le même ordre que Vercel.
const fs = require('fs'); const path = require('path'); const os = require('os'); const https = require('https'); const { execSync } = require('child_process');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const VERCEL = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);

let coepOverride = null; // témoin négatif : « require-corp » doit bloquer la photo Supabase sans CORP
const headersFor = p => {
  const h = {};
  for (const rule of VERCEL.headers) if (new RegExp('^' + rule.source + '$').test(p)) rule.headers.forEach(x => { h[x.key] = x.value; });
  if (coepOverride) h['Cross-Origin-Embedder-Policy'] = coepOverride;
  return h;
};

// 1. Contrôle statique de vercel.json
const site = (VERCEL.headers.find(r => r.source === '/(.*)') || { headers: [] }).headers.reduce((o, x) => (o[x.key] = x.value, o), {});
check('COEP présent sur tout le site (credentialless)', site['Cross-Origin-Embedder-Policy'] === 'credentialless');
check('COOP same-origin conservé (isolation complète avec COEP)', site['Cross-Origin-Opener-Policy'] === 'same-origin');
check('X-DNS-Prefetch-Control : off', site['X-DNS-Prefetch-Control'] === 'off');
check('X-XSS-Protection : 0 (filtre obsolète désactivé, la CSP protège)', site['X-XSS-Protection'] === '0');
check('Clear-Site-Data jamais envoyé sur tout le site (déconnecterait et effacerait les ventes hors ligne)', !VERCEL.headers.some(r => r.headers.some(x => x.key.toLowerCase() === 'clear-site-data')));

// 2. Serveur de test = banc d'essai habituel + en-têtes de vercel.json
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8')
  .replace("r.writeHead(200, { 'Content-Type'", "r.writeHead(200, { ...__H(decodeURIComponent(q.url.split('?')[0])), 'Content-Type'")
  .replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,sales,products,customers};');
if (!src.includes('__H(')) throw new Error('Banc d’essai : point d’injection des en-têtes introuvable');
const mod = { exports: {} };
new Function('require', 'module', 'process', '__dirname', '__H', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname, headersFor);
const { srv, setup, sales, products } = mod.exports;
const PHOTO = 'https://fvpvfmlmszcoyhjlgago.supabase.co/storage/v1/object/public/products/test-coep.png';
products[0].images = [PHOTO];
const PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'p0.png'));
// Faux stockage Supabase : vrai serveur HTTPS local (certificat jetable), photo servie SANS en-tête CORP.
// Le navigateur y est redirigé par résolution DNS, pour que ses contrôles inter-origines s'appliquent vraiment.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'myra-coep-'));
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=fvpvfmlmszcoyhjlgago.supabase.co" -keyout ${tmp}/k.pem -out ${tmp}/c.pem`, { stdio: 'ignore' });
const storage = https.createServer({ key: fs.readFileSync(tmp + '/k.pem'), cert: fs.readFileSync(tmp + '/c.pem') }, (q, r) => { r.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); r.end(PNG); });

storage.listen(0, '127.0.0.1', () => srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k))); // accès direct au faux stockage local
  const b = await chromium.launch({ env, args: ['--no-proxy-server', `--host-resolver-rules=MAP fvpvfmlmszcoyhjlgago.supabase.co:443 127.0.0.1:${storage.address().port}`] });
  let phase = 'réel'; const blocked = []; const watch = pg => pg.on('console', m => { if (/Embedder|ERR_BLOCKED_BY_RESPONSE|NotSameOrigin|Cross-Origin-Resource-Policy/i.test(m.text())) blocked.push([phase, m.text()]); });

  // Application (propriétaire), service worker autorisé
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } }); await setup(ctx, true);
  await ctx.addInitScript(() => { try { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); } catch (_) {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); watch(p);
  const resp = await p.goto(base); await p.waitForTimeout(2500);
  const h = resp.headers();
  check('En-têtes reçus par le navigateur', h['cross-origin-embedder-policy'] === 'credentialless' && h['x-dns-prefetch-control'] === 'off' && h['x-xss-protection'] === '0', JSON.stringify({ coep: h['cross-origin-embedder-policy'], dns: h['x-dns-prefetch-control'], xss: h['x-xss-protection'] }));
  check('Page isolée des autres origines (crossOriginIsolated)', await p.evaluate(() => self.crossOriginIsolated === true));
  check('Application chargée (tableau de bord)', await p.evaluate(() => !!window.MyraApp && document.querySelector('#content, main')?.textContent.length > 50));
  const sw = await p.evaluate(async () => { try { const r = await Promise.race([navigator.serviceWorker.ready, new Promise(z => setTimeout(() => z(null), 5000))]); return !!(r && r.active); } catch (_) { return false; } });
  check('Service worker actif (mode hors ligne)', sw);
  await p.evaluate(() => window.MyraApp.navigate('sales')); await p.waitForTimeout(1300);
  await p.evaluate(id => window.MyraApp.printInvoice(id), sales[0].id); await p.waitForTimeout(1500);
  const fr = p.frames().find(f => f !== p.mainFrame() && f.url() === 'about:blank' && f.parentFrame());
  const docTxt = fr ? await fr.evaluate(() => document.body.innerText) : '';
  check('Facture imprimable affichée (cadre interne)', /FACTURE|Facture/.test(docTxt) && /Total/.test(docTxt));
  check('Aucune erreur JavaScript dans l’application', errs.length === 0, errs.join(' | ').slice(0, 300));

  // Boutique (téléphone) avec une photo servie par le stockage Supabase, sans en-tête CORP
  const shop = async label => {
    const m = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', ignoreHTTPSErrors: true }); await setup(m, 'visitor');
    await m.route(u => u.href === PHOTO, r => r.continue()); // vers le réseau (le faux stockage), pas la simulation
    const q = await m.newPage(); const qerr = []; q.on('pageerror', e => qerr.push(e.message)); watch(q);
    await q.goto(base + 'boutique.html'); await q.waitForTimeout(1800);
    await q.evaluate(() => document.querySelectorAll('img').forEach(i => { i.loading = 'eager'; }));
    await q.waitForTimeout(1200);
    const r = await q.evaluate(u => { const i = [...document.images].find(x => x.src === u); return i ? { found: true, ok: i.complete && i.naturalWidth > 0 } : { found: false }; }, PHOTO);
    const iso = await q.evaluate(() => self.crossOriginIsolated);
    await m.close(); return { ...r, iso, qerr };
  };
  const ok = await shop('credentialless');
  check('Boutique : photo Supabase affichée avec COEP « credentialless »', ok.found && ok.ok, JSON.stringify(ok));
  check('Boutique : aucune erreur JavaScript', ok.qerr.length === 0, ok.qerr.join(' | ').slice(0, 300));
  phase = 'témoin'; coepOverride = 'require-corp'; const strict = await shop('require-corp'); coepOverride = null; phase = 'réel';
  check('Témoin : « require-corp » bloquerait cette photo (d’où le choix de « credentialless »)', strict.found && !strict.ok, JSON.stringify(strict));
  const realBlocks = blocked.filter(x => x[0] === 'réel').map(x => x[1]);
  check('Aucun blocage inter-origines signalé avec la configuration réelle', realBlocks.length === 0 && blocked.some(x => x[0] === 'témoin'), realBlocks.join(' | ').slice(0, 300));

  await b.close(); srv.close(); storage.close(); fs.rmSync(tmp, { recursive: true, force: true });
  results.forEach(r => console.log(r.join(' · ')));
  const n = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${n}/${results.length} vérifications réussies`); process.exit(n === results.length ? 0 : 1);
}));
