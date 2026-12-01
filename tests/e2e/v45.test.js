// Tests V45 : reçu de vente en image JPEG (VTEJJMMAA-001.jpeg) envoyé au client (WhatsApp, partage du téléphone, téléchargement)
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,customers,sales};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, products, sales } = mod.exports; const OUT = path.join(__dirname, 'output', 'v45'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true }); await setup(ctx, true); await ctx.route(/wa\.me/, r => r.fulfill({ status: 200, contentType: 'text/html', body: 'WhatsApp' }));
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForTimeout(2500);
  const sale = sales.find(s => s.status === 'partially_paid') || sales.find(s => s.status !== 'draft');
  if (!sale.receipt_token) sale.receipt_token = 'a'.repeat(32);
  await p.evaluate(id => window.MyraApp.openSaleDetail(id), sale.id); await p.waitForTimeout(1200);
  await p.click('#sdShare'); await p.waitForTimeout(2500);
  const info = await p.evaluate(() => window.__myraLastReceipt);
  check('Reçu : image créée au format JPEG', info && info.type === 'image/jpeg' && info.size > 30000, JSON.stringify(info));
  check('Nom du fichier : VTEJJMMAA-NNN.jpeg', /^VTE\d{6}-\d{3}\.jpeg$/.test(info?.file || ''), info?.file);
  check('Aperçu de l’image et boutons d’envoi', await p.isVisible('.ri-img') && await p.isVisible('#riDl') && /\.jpeg/.test(await p.textContent('.ri-name')));
  const dataUrl = await p.evaluate(async () => { const b = await fetch(document.querySelector('.ri-img').src).then(r => r.blob()); return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); });
  fs.writeFileSync(OUT + '/recu.jpeg', Buffer.from(dataUrl.split(',')[1], 'base64'));
  await p.screenshot({ path: OUT + '/fenetre-recu.png' });
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), p.click('#riDl')]);
  check('Télécharger : fichier JPEG nommé comme le reçu', dl && /^VTE\d{6}-\d{3}\.jpeg$/.test(dl.suggestedFilename()), dl?.suggestedFilename());
  if (await p.isVisible('#riWa')) {
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), p.click('#riWa')]);
    check('WhatsApp du client : discussion ouverte avec le message du reçu', pop && /wa\.me\/242\d+/.test(pop.url()) && /re%C3%A7u|reçu/i.test(decodeURIComponent(pop.url())), pop?.url().slice(0, 120));
    await pop?.close();
  }
  check('Aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  await ctx.close();
  // Téléphone : partage natif de l'image
  const m = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await setup(m, true);
  await m.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now()));
    window.__shared = null; navigator.canShare = () => true; navigator.share = async d => { window.__shared = { files: (d.files || []).map(f => [f.name, f.type, f.size]), text: d.text }; }; });
  const q = await m.newPage(); await q.goto(base); await q.waitForTimeout(2500);
  await q.evaluate(id => window.MyraApp.openSaleDetail(id), sale.id); await q.waitForTimeout(1200); await q.click('#sdShare'); await q.waitForTimeout(2500);
  await q.click('#riShare'); await q.waitForTimeout(500);
  const sh = await q.evaluate(() => window.__shared);
  check('Téléphone : l’image du reçu est envoyée (WhatsApp, etc.) avec un message', sh && sh.files.length === 1 && sh.files[0][1] === 'image/jpeg' && /^VTE\d{6}-\d{3}\.jpeg$/.test(sh.files[0][0]) && /merci pour votre achat/i.test(sh.text), JSON.stringify(sh));
  await q.screenshot({ path: OUT + '/fenetre-recu-mobile.png' });
  await m.close(); await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
