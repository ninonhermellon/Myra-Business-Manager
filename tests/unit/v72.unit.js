const { JSDOM, VirtualConsole } = require('jsdom'); const path = require('path'); const fs = require('fs');
const root = process.argv[2];
async function page(file, q) {
  const vc = new VirtualConsole(); const errs = []; vc.on('jsdomError', e => errs.push(String(e.message || e))); vc.on('error', e => errs.push(String(e)));
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const dom = new JSDOM(html, { url: 'https://x.test/' + file + (q || ''), runScripts: 'dangerously', resources: new (class extends require('jsdom').ResourceLoader { fetch(u) { const p = new URL(u).pathname; if (p.endsWith('.js')) return Promise.resolve(fs.readFileSync(path.join(root, p))); return Promise.resolve(Buffer.from('')); } })(), virtualConsole: vc, pretendToBeVisual: true });
  await new Promise(r => dom.window.addEventListener('load', r)); await new Promise(r => setTimeout(r, 2200));
  return { dom, errs, w: dom.window, d: dom.window.document };
}
(async () => {
  let ok = 0, ko = 0; const t = (c, m) => { if (c) ok++; else { ko++; console.log('ECHEC', m); } };
  // Boutique : à l'ouverture, l'avis du moment d'abord
  let p = await page('apercu-annonces-v72.html');
  t(!p.errs.length, 'erreurs boutique ' + p.errs.join(' | '));
  let av = p.d.querySelector('.avis'); t(av && /50 % sur toute/.test(av.textContent), 'avis promo à l’ouverture');
  t(/NOEL26/.test(av?.textContent || '') && /dès 10\s000\sFCFA/.test((av?.textContent || '').replace(/ | /g, ' ')), 'code et conditions');
  t(/<b>50 % de remise<\/b>/.test(av?.innerHTML || ''), 'gras');
  t(p.d.getElementById('avisBtn'), 'bouton Annonces ajouté');
  p.d.querySelector('.avis [data-avis-close]').click(); t(!p.d.querySelector('.avis'), 'fermé');
  let seen = JSON.parse(p.w.localStorage.getItem('myra_notices_seen') || '{}'); t(seen.a1 === 1, 'avis marqué lu');
  p.w.MyraAnnonces.tick(); t(!p.d.querySelector('.avis'), 'une minute de pause entre deux fenêtres');
  p.w.MyraAnnonces._gap(); p.w.MyraAnnonces.tick();
  av = p.d.querySelector('.avis'); t(av && av.classList.contains('avis-cart'), 'puis rappel de panier (pas un 2e avis)');
  t(/il y a <b>35 minutes<\/b>/.test(av?.innerHTML || ''), 'durée affichée');
  t(/4\s500\sFCFA/.test((av?.textContent || '').replace(/ | /g, ' ')), 'total affiché');
  let rem = JSON.parse(p.w.localStorage.getItem('myra_cart_rem')); t(rem.count === 1, 'compteur 1');
  p.d.querySelector('.avis [data-avis-close]').click(); p.w.MyraAnnonces._gap();
  p.w.MyraAnnonces.tick(); t(!p.d.querySelector('.avis'), 'pas de nouveau rappel avant 10 min');
  rem.last = Date.now() - 10 * 60000 - 1000; p.w.localStorage.setItem('myra_cart_rem', JSON.stringify(rem)); p.w.MyraAnnonces.tick();
  av = p.d.querySelector('.avis-cart'); t(av && /rappel 2 sur 3/.test(av.textContent), 'deuxième rappel numéroté');
  p.d.querySelector('[data-avis-close]').click(); p.w.MyraAnnonces._gap();
  rem = JSON.parse(p.w.localStorage.getItem('myra_cart_rem')); rem.last = 0; rem.count = 3; p.w.localStorage.setItem('myra_cart_rem', JSON.stringify(rem)); p.w.MyraAnnonces.tick();
  t(!p.d.querySelector('.avis'), 'limite de 3 rappels respectée');
  rem.count = 1; p.w.localStorage.setItem('myra_cart_rem', JSON.stringify(rem)); p.w.MyraAnnonces.tick();
  p.d.querySelector('[data-avis-stop]').click(); rem = JSON.parse(p.w.localStorage.getItem('myra_cart_rem')); t(rem.stop, 'ne plus rappeler');
  p.w.MyraAnnonces._gap(); rem.last = 0; p.w.localStorage.setItem('myra_cart_rem', JSON.stringify(rem)); p.w.MyraAnnonces.tick(); t(!p.d.querySelector('.avis-cart'), 'plus de rappel après refus');
  p.w.MyraAnnonces.openList(); const rows = p.d.querySelectorAll('.an-row'); t(rows.length === 4, 'liste : 4 lignes (panier + 3 avis) ' + rows.length);
  t(p.d.querySelectorAll('.an-day').length >= 2, 'regroupé par jour');
  rows[2].click(); t(p.d.querySelector('.avis') && /Dégustation/.test(p.d.querySelector('.avis').textContent), 'clic ouvre le détail');
  p.w.MyraAnnonces.showNotice({ id: 'x', version: 1, kind: 'info', title: '<img src=x onerror=alert(1)>', body: '<script>x</script> **ok**' });
  t(!p.d.querySelector('.avis img') && !p.d.querySelector('.avis-body script'), 'texte échappé');
  // nouvelle visite : l'avis lu ne revient pas, un avis modifié revient
  p.w.sessionStorage.clear(); p.w.MyraAnnonces.showNotice; 
  // Gestion
  let g = await page('apercu-gestion-v72.html', '?vue=notifs');
  t(!g.errs.length, 'erreurs gestion ' + g.errs.join(' | '));
  t(g.d.querySelectorAll('.nc-row').length === 5, 'lignes de notification ' + g.d.querySelectorAll('.nc-row').length);
  t(g.d.querySelectorAll('.nc-row.unread').length === 2, 'non lues');
  t(/Il y a|Ce matin|Cet après|Ce soir/.test(g.d.querySelector('.nc-row em').textContent), 'heure lisible ' + g.d.querySelector('.nc-row em').textContent);
  g.d.querySelector('.nc-row').click(); const md = g.d.querySelector('#modalRoot .nc-detail'); t(md && /Grâce Mabiala/.test(md.textContent), 'détail ouvert');
  t(g.d.querySelector('#modalRoot [data-go]')?.textContent.includes('Voir la commande'), 'bouton voir la commande');
  t(g.d.querySelectorAll('.nc-row.unread').length === 1, 'marquée lue à l’ouverture');
  let h = await page('apercu-gestion-v72.html', '?vue=avis');
  t(!h.errs.length, 'erreurs avis ' + h.errs.join(' | '));
  t(h.d.querySelectorAll('.sn-card').length === 3, 'cartes avis');
  t(/En ligne/.test(h.d.querySelector('[data-id="s1"]').textContent) && /Programmé/.test(h.d.querySelector('[data-id="s2"]').textContent) && /Retiré/.test(h.d.querySelector('[data-id="s3"]').textContent), 'états');
  h.d.querySelector('[data-id="s1"] [data-prev]').click(); t(h.d.querySelector('#modalRoot .avis'), 'aperçu');
  t(/10 h 30, 10 h 40 et 10 h 50/.test(h.d.getElementById('snCartSum').textContent), 'exemple rappels: ' + h.d.getElementById('snCartSum').textContent);
  h.d.querySelector('[data-id="s1"] [data-ed]').click(); t(h.d.querySelector('#modalRoot form [name=body]').value.includes('**50 %'), 'formulaire');
  console.log(`${ok} réussis, ${ko} échecs`);
  process.exit(ko ? 1 : 0);
})();
