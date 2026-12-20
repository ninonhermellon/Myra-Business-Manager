// Tests V93 : la barre du bas garde sa taille et sa place quand la page est agrandie avec deux doigts.
// Faux Supabase (aucune donnée réelle) ; zoom simulé par le protocole de Chrome (échelle de la page).
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v93'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const near = (a, b, t = 2) => Math.abs(a - b) <= t;

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const run = async (label, scale, panX, panY) => {
    const ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    await setup(ctx, true);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto(base); await page.waitForTimeout(1500);
    await page.evaluate(() => window.MyraApp.navigate('profile')); await page.waitForTimeout(1200);
    const before = await page.evaluate(() => { const r = document.getElementById('bottomNav').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    const cdp = await ctx.newCDPSession(page);
    if (scale > 1) {
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: scale }); await page.waitForTimeout(400);
      if (panX || panY) { await page.evaluate(([x, y]) => window.scrollBy(x, y), [panX, panY]); }
      await page.waitForTimeout(500);
    }
    // Position et taille de la barre à l'écran (repère de l'écran visible, en pixels non agrandis)
    const st = await page.evaluate(() => { const vv = visualViewport, r = document.getElementById('bottomNav').getBoundingClientRect(), s = vv.scale;
      return { s, x: (r.left - vv.offsetLeft) * s, y: (r.top - vv.offsetTop) * s, w: r.width * s, h: r.height * s, ox: vv.offsetLeft, oy: vv.offsetTop }; });
    await page.screenshot({ path: path.join(OUT, label + '.png') });
    await ctx.close();
    return { before, st, errs };
  };
  const ref = await run('normal', 1);
  check('Sans zoom : barre visible en bas', ref.before.h > 40 && ref.before.y > 600, JSON.stringify(ref.before));
  check('Sans zoom : rien ne change (pas de décalage)', near(ref.st.x, ref.before.x) && near(ref.st.y, ref.before.y) && near(ref.st.w, ref.before.w), JSON.stringify(ref.st));
  for (const [label, s, px, py] of [['zoom-2x', 2, 0, 0], ['zoom-2x-deplace', 2, 120, 300], ['zoom-3x-deplace', 3, 200, 500], ['zoom-1-5x', 1.5, 60, 100]]) {
    const r = await run(label, s, px, py);
    check(`${label} : même taille qu'avant le zoom`, near(r.st.w, ref.before.w) && near(r.st.h, ref.before.h), `${r.st.w.toFixed(1)}x${r.st.h.toFixed(1)} contre ${ref.before.w.toFixed(1)}x${ref.before.h.toFixed(1)} (échelle ${r.st.s})`);
    check(`${label} : même place à l'écran`, near(r.st.x, ref.before.x) && near(r.st.y, ref.before.y), `x ${r.st.x.toFixed(1)} y ${r.st.y.toFixed(1)} (zone visible décalée de ${r.st.ox.toFixed(0)}, ${r.st.oy.toFixed(0)})`);
    check(`${label} : aucune erreur`, !r.errs.length, r.errs.join(' | '));
  }
  await b.close(); srv.close();
  for (const r of results) console.log(r.join('  '));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`\n${results.length - ko}/${results.length} vérifications réussies`); process.exit(ko ? 1 : 0);
});
