// Tests V94 : barre du haut et barre du bas figées (taille et place à l'écran) au défilement et au zoom,
// sur téléphone et tablette ; aucune page plus large que l'écran sur tablette.
// Faux Supabase (aucune donnée réelle) ; zoom simulé par le protocole de Chrome (échelle de la page).
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v94'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const near = (a, b, t = 2) => a && b && ['x', 'y', 'w', 'h'].every(k => Math.abs(a[k] - b[k]) <= t);
const UA = devices['Pixel 7'].userAgent;
const VUES = {
  telephone: { viewport: { width: 412, height: 839 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true, userAgent: UA },
  tablette: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA },
  tablette_paysage: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA }
};
const PAGES = ['customers', 'dashboard', 'sales', 'profile'];

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  for (const [vue, opts] of Object.entries(VUES)) {
    for (const pg of PAGES) {
      const ctx = await b.newContext({ ...opts, serviceWorkers: 'block' }); await setup(ctx, true);
      const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.goto(base + '#/' + pg); await page.waitForTimeout(1800);
      const lire = () => page.evaluate(() => { const vv = visualViewport, s = vv.scale; const f = el => { if (!el || getComputedStyle(el).display === 'none') return null; const r = el.getBoundingClientRect(); return { x: (r.left - vv.offsetLeft) * s, y: (r.top - vv.offsetTop) * s, w: r.width * s, h: r.height * s }; };
        return { s, ox: vv.offsetLeft, oy: vv.offsetTop, large: document.documentElement.scrollWidth, ecran: document.documentElement.clientWidth, haut: f(document.querySelector('#appView .topbar')), bas: f(document.getElementById('bottomNav')) }; });
      const tag = `${vue} ${pg}`;
      const ref = await lire();
      check(`${tag} : page pas plus large que l'écran`, ref.large <= ref.ecran + 1, `${ref.large} pour ${ref.ecran}`);
      await page.evaluate(() => window.scrollTo(0, 99999)); await page.waitForTimeout(400);
      const bas = await lire();
      // Barre du haut : sur tablette elle est posée 9 px sous le bord en haut de page et se colle au bord en défilant.
      const hautColle = ref.haut && bas.haut && Math.abs(bas.haut.y) <= 1 && Math.abs(bas.haut.h - ref.haut.h) <= 1;
      check(`${tag} : barre du haut reste en haut en défilant`, hautColle, JSON.stringify(bas.haut));
      if (ref.bas) check(`${tag} : barre du bas reste en bas en défilant`, near(bas.bas, ref.bas), JSON.stringify(bas.bas));
      const cdp = await ctx.newCDPSession(page);
      for (const [s, dx, dy] of [[2, 0, 0], [2, 150, 300], [3, 250, 500], [1.6, 80, 60]]) {
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: s }); await page.waitForTimeout(250);
        if (dx || dy) { // un doigt qui glisse : déplace la zone visible dans la page agrandie
          const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
          const x0 = 200, y0 = 450; await t('touchStart', x0, y0);
          for (let i = 1; i <= 10; i++) await t('touchMove', x0 - dx * i / 10, y0 - dy * i / 10);
          await t('touchEnd'); }
        await page.waitForTimeout(500);
        const z = await lire();
        check(`${tag} zoom ${s} (zone visible ${Math.round(z.ox)},${Math.round(z.oy)}) : barre du haut même taille et place`, near(z.haut, bas.haut), JSON.stringify(z.haut));
        if (ref.bas) check(`${tag} zoom ${s} : barre du bas même taille et place`, near(z.bas, bas.bas), JSON.stringify(z.bas));
        if (pg === 'customers' && s === 3) await page.screenshot({ path: path.join(OUT, `${vue}-zoom3.png`) });
      }
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 }); await page.waitForTimeout(400);
      const fin = await lire();
      check(`${tag} : retour sans zoom, barres d'origine`, near(fin.haut, bas.haut) && (!ref.bas || near(fin.bas, bas.bas)), JSON.stringify(fin));
      check(`${tag} : aucune erreur`, !errs.length, errs.join(' | '));
      if (pg === 'customers') await page.screenshot({ path: path.join(OUT, `${vue}-defile.png`) });
      await ctx.close();
    }
  }
  await b.close(); srv.close();
  for (const r of results) console.log(r.join('  '));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`\n${results.length - ko}/${results.length} vérifications réussies`); process.exit(ko ? 1 : 0);
});
