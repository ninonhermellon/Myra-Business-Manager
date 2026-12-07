// V54 : paiement en ligne SasPay (MTN MoMo, Airtel Money, carte bancaire ou prépayée) sur la boutique, le suivi de commande
// et les liens de paiement ; page de retour paiement.html ; écran « Paiements en ligne » (équipe).
// SasPay est entièrement simulé : la fonction serveur myra-saspay et la page de paiement hébergée sont remplacées par des fausses.
// Points vérifiés en priorité : le navigateur n'envoie jamais de montant, un paramètre d'URL ne confirme jamais un paiement,
// une commande n'est « payée » qu'après la vérification serveur, aucun secret SasPay dans le code public, CSP stricte.
const fs = require('fs'); const path = require('path'); const crypto = require('crypto'); const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,customers,rpc,LAST_ORDER_ARGS};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, rpc, LAST_ORDER_ARGS } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v54'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const flat = t => String(t || '').replace(/\s+/g, ' ');
const fcfa = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n).replace(/\s/g, ' ');
const hasAmt = (t, n) => flat(t).replace(/\s/g, '').includes(fcfa(n).replace(/\s/g, ''));

// En-têtes vercel.json appliqués comme sur Vercel (CSP par page, noindex…)
const vercel = JSON.parse(fs.readFileSync(ROOT + '/vercel.json', 'utf8')); const rx = s => new RegExp('^' + s + '$');
const handlers = srv.listeners('request'); srv.removeAllListeners('request');
srv.on('request', (req, res) => {
  const p = req.url.split('?')[0];
  for (const rule of vercel.headers) if (rx(rule.source).test(p)) rule.headers.forEach(h => res.setHeader(h.key, h.value));
  const rw = vercel.rewrites.find(r => rx(r.source).test(p)); if (rw) req.url = rw.destination + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
  handlers.forEach(h => h.call(srv, req, res));
});

// ---------- Faux SasPay (fonction serveur myra-saspay + page de paiement hébergée) ----------
const SH = () => DB.shop_settings[0];
Object.assign(SH(), { momo_code: '245950', momo_name: 'LES SAVEURS DE MYRA', airtel_code: '068172', saspay_enabled: false, saspay_methods: [] });
const LBL = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', card: 'Carte bancaire ou prépayée' };
const OPEN = { mtn_momo: true, airtel_money: true, card: true };
const FN = { calls: [], fail: null }; DB.saspay_payments = [];
const dig = s => String(s || '').replace(/\D/g, '');
const settle = (row, status, extra = {}) => {   // ce que fait saspay_apply en base après vérification auprès de SasPay
  Object.assign(row, { status, last_checked_at: new Date().toISOString() }, extra);
  if (status === 'SUCCESS') {
    Object.assign(row, { method: row.method_requested, transaction_id: crypto.randomUUID(), transaction_reference: row.transaction_reference || 'SP-' + crypto.randomBytes(4).toString('hex').toUpperCase(), paid_at: new Date().toISOString(), status_detail: 'Paiement confirmé par SasPay.', net_amount: row.amount - 200, fees: 200 });
    if (row.order_id) { const o = DB.customer_orders.find(x => x.id === row.order_id); Object.assign(o, { payment_status: 'paid', payment_method: row.method_requested, payment_reference: row.transaction_reference }); }
    if (row.link_id) { const l = DB.payment_links.find(x => x.id === row.link_id); Object.assign(l, { status: 'paid', method: row.method_requested, paid_at: row.paid_at }); }
  }
};
function saspay(b, auth) {
  FN.calls.push({ ...b, auth });
  if (b.action === 'config') return [200, { configured: true, webhook: false, open: { ...OPEN } }];
  if (b.action === 'start') {
    if (FN.fail) return [503, { error: FN.fail }];
    if (!SH().saspay_enabled) return [503, { error: 'Le paiement en ligne n’est pas encore ouvert. Choisissez le paiement à la livraison.' }];
    if (!LBL[b.method] || !SH().saspay_methods.includes(b.method)) return [400, { error: 'Ce moyen de paiement n’est pas disponible en ligne.' }];
    if (!OPEN[b.method]) return [503, { error: `${LBL[b.method]} n’est pas encore disponible en ligne. Choisissez un autre moyen ou le paiement à la livraison.` }];
    let order = null, link = null;
    if (b.retry) { const prev = DB.saspay_payments.find(x => x.public_token === b.retry); if (!prev) return [404, { error: 'Paiement introuvable.' }]; order = prev.order_id && DB.customer_orders.find(x => x.id === prev.order_id); link = prev.link_id && DB.payment_links.find(x => x.id === prev.link_id); }
    else if (b.link_token) link = DB.payment_links.find(x => x.token === b.link_token);
    else { order = DB.customer_orders.find(x => x.order_number === String(b.order_number || '').toUpperCase()); const c = order && mod.exports.customers.find(x => x.id === order.customer_id); if (!order || dig(b.phone).slice(-8) !== dig(c?.phone).slice(-8)) return [404, { error: 'Commande introuvable.' }]; }
    if (order?.payment_status === 'paid' || link?.status === 'paid') return [409, { error: 'Ce paiement est déjà réglé. Merci !' }];
    if (!order && !link) return [404, { error: 'Paiement introuvable.' }];
    const amount = order ? Number(order.total) : Number(link.amount);   // montant lu « dans la base », jamais dans la requête
    const token = crypto.randomBytes(16).toString('hex'); const c = order ? mod.exports.customers.find(x => x.id === order.customer_id) : mod.exports.customers.find(x => x.id === link.customer_id);
    DB.saspay_payments.unshift({ id: 'SPY' + crypto.randomBytes(8).toString('hex').toUpperCase(), public_token: token, session_id: crypto.randomUUID(), transaction_id: null, transaction_reference: null, external_reference: null,
      order_id: order?.id || null, link_id: link?.id || null, method_requested: b.method, method: null, network_name: null, amount, currency: 'XAF', paid_currency: null, requested_amount: null, charged: null, net_amount: null, fees: null,
      status: 'PENDING', status_detail: null, customer_name: c?.full_name || 'Client', customer_phone: c?.phone || null, paid_at: null, created_at: new Date().toISOString(), last_checked_at: null,
      customer_orders: order ? { order_number: order.order_number } : null, payment_links: link ? { label: link.label } : null });
    return [200, { url: 'https://checkout.saspay.test/c/' + token, token }];
  }
  if (b.action === 'status') {
    if (!/^[0-9a-f]{32}$/.test(String(b.token || ''))) return [400, { error: 'Lien de paiement invalide.' }];
    const r = DB.saspay_payments.find(x => x.public_token === b.token); if (!r) return [404, { error: 'Paiement introuvable.' }];
    const o = r.order_id && DB.customer_orders.find(x => x.id === r.order_id), l = r.link_id && DB.payment_links.find(x => x.id === r.link_id);
    return [200, { status: r.status, detail: r.status_detail, amount: r.amount, currency: 'FCFA', method: r.method || r.method_requested, method_label: LBL[r.method_requested], paid_at: r.paid_at, reference: r.transaction_reference, created_at: r.created_at,
      customer: String(r.customer_name || '').split(' ')[0], order_number: o?.order_number || null, fulfillment: o?.fulfillment || null, label: l?.label || null, link_token: l?.token || null, methods: SH().saspay_methods, whatsapp: '242066000000' }];
  }
  // Actions réservées à l'équipe : jeton de session d'un membre exigé (comme staffRole côté serveur)
  let sub = ''; try { sub = JSON.parse(Buffer.from(String(auth || '').replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub; } catch (_) {}
  if (sub !== '00000000-0000-4000-8000-000000000001') return [403, { error: 'Accès réservé à l’équipe.' }];
  if (b.action === 'refresh') { const r = DB.saspay_payments.find(x => x.id === b.id); if (!r) return [404, { error: 'Paiement introuvable.' }]; r.last_checked_at = new Date().toISOString(); return [200, { status: r.status }]; }
  if (b.action === 'diagnose') return [200, { key_mode: 'live', rates_status: 200, countries_status: 200, congo_listed: true, congo_currency: 'XAF', webhook_secret: false, open: { ...OPEN },
    webhooks_status: 200, webhooks: [{ active: true, environment: 'LIVE', with_hook_param: true, created_at: '2026-12-07T22:50:00Z', events: ['transaction.created', 'transaction.success', 'transaction.failed', 'transaction.cancelled'] }],
    deliveries: [{ event: 'webhook.test', status: 'DELIVERED', http_status: 200, attempt: 1, at: '2026-12-07T22:51:00Z' }],
    congo_networks: [{ network_code: 'mtn_cg', network_name: 'MTN Congo', currency: 'XAF', payin: OPEN.mtn_momo }, { network_code: 'airtel_cg', network_name: 'Airtel Congo', currency: 'XAF', payin: OPEN.airtel_money }] }];
  return [400, { error: 'Action inconnue' }];
}
const ORPC = []; // appels place_public_order vus par le faux serveur
async function routes(ctx, base) {
  await ctx.route(/checkout\.saspay\.test/, route => { const t = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><title>SasPay (simulé)</title><h1>Page de paiement SasPay simulée</h1><a id="back" href="${base}paiement.html?t=${t}&status=success&paid=1">Retour au marchand</a>` }); });
  await ctx.route(/supabase\.co/, async route => {
    const req = route.request(), u = new URL(req.url()); const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/functions/v1/myra-saspay') { const [st, body] = saspay(JSON.parse(req.postData() || '{}'), req.headers()['authorization']); return json(body, st); }
    const name = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u.pathname)?.[1]; if (!name) return route.fallback();
    const args = JSON.parse(req.postData() || '{}'); const pub = () => SH().saspay_enabled ? [...SH().saspay_methods] : [];
    if (name === 'place_public_order') {
      ORPC.push(args);
      if (args.p_payment_reference === 'SASPAY' && !(SH().saspay_enabled && SH().saspay_methods.includes(args.p_payment_method))) return json({ message: 'Le paiement en ligne n’est pas disponible pour ce moyen de paiement.' }, 400);
      // Comme en base : une commande SASPAY par carte ne dépend pas de l'ancien réglage « carte » (card_payments_enabled)
      const card0 = SH().card_payments_enabled; if (args.p_payment_reference === 'SASPAY') SH().card_payments_enabled = true;
      const out = rpc(name, args); SH().card_payments_enabled = card0; if (out.status !== 200 || args.p_payment_reference !== 'SASPAY') return json(out.body, out.status);
      const o = DB.customer_orders.find(x => x.order_number === out.body.order_number); Object.assign(o, { payment_status: 'unpaid', payment_reference: null });
      return json({ ...out.body, payment_status: 'unpaid', online: true });
    }
    if (['get_public_catalog', 'get_payment_link', 'get_public_payment_options'].includes(name)) { const out = rpc(name, args); if (out.status !== 200 || !out.body) return json(out.body, out.status);
      return json(name === 'get_public_catalog' ? { ...out.body, shop: { ...out.body.shop, saspay: pub() } } : { ...out.body, saspay: pub() }); }
    if (name === 'get_public_order_payment') { const out = rpc(name, args); if (!out.body) return json(null);
      const o = DB.customer_orders.find(x => x.order_number === String(args.p_number || '').toUpperCase()); const sp = DB.saspay_payments.find(x => x.order_id === o?.id);
      return json({ ...out.body, saspay: pub(), online: sp ? { status: sp.status, method: sp.method || sp.method_requested, at: sp.created_at } : null }); }
    return route.fallback();
  });
}
const startCalls = () => FN.calls.filter(c => c.action === 'start');

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const csp = [], perr = [];
  const visitor = async (w = 390) => { const ctx = await b.newContext({ viewport: { width: w, height: 860 }, serviceWorkers: 'block' }); await setup(ctx, 'visitor'); await routes(ctx, base);
    const p = await ctx.newPage(); p.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 160)); }); p.on('pageerror', e => perr.push(e.message)); return [ctx, p]; };
  const toCheckout = async w => {
    await w.goto(base + 'boutique.html'); await w.waitForTimeout(1600);
    await w.click('.card-hit >> nth=0'); await w.waitForTimeout(300); await w.click('#pdAdd'); await w.waitForTimeout(200); await w.click('#cartBar'); await w.waitForTimeout(300); await w.click('#toCheckout'); await w.waitForTimeout(400);
  };
  const fillOrder = async (w, phone) => {
    if (await w.$('select[name=zone]')) await w.selectOption('select[name=zone]', { index: 1 }).catch(() => {});
    await w.fill('[name=name]', 'Awa Test'); await w.fill('[name=phone]', phone); if (await w.isVisible('[name=address]')) await w.fill('[name=address]', 'Rue Mbochi 3');
  };
  const payText = w => w.textContent('#momoBox').catch(() => '');

  // ================= 1. Boutique : SasPay désactivé = parcours d'origine inchangé
  let [vc, w] = await visitor();
  await toCheckout(w); await fillOrder(w, '06 111 11 11');
  await w.check('[name=pay][value=mtn_momo]'); await w.waitForTimeout(250);
  check('SasPay désactivé : MTN MoMo garde les étapes du code marchand (aucun changement)', await w.isVisible('#momoBox .momo-steps') && !/SasPay/.test(await payText(w)) && !(await w.$('[name=momomode]')));
  check('SasPay désactivé : « À la livraison » (espèces) toujours proposé', /À la livraison/.test(await w.textContent('.pay-opts')) && !!(await w.$('[name=pay][value=cash_on_delivery]')));
  check('SasPay désactivé : pas de carte proposée (carte non activée)', !(await w.$('[name=pay][value=card]')));
  await vc.close();

  // ================= 2. Boutique : SasPay activé (MTN MoMo, Airtel Money, carte)
  Object.assign(SH(), { saspay_enabled: true, saspay_methods: ['mtn_momo', 'airtel_money', 'card'] });
  [vc, w] = await visitor();
  await toCheckout(w);
  const opts = flat(await w.textContent('.pay-opts'));
  check('Boutique : 4 moyens proposés (livraison, MTN MoMo, Airtel Money, carte bancaire ou prépayée)', /À la livraison/.test(opts) && /MTN MoMo/.test(opts) && /Airtel Money/.test(opts) && /Carte bancaire ou prépayée/.test(opts), opts.slice(0, 200));
  await fillOrder(w, '06 222 22 22');
  await w.check('[name=pay][value=mtn_momo]'); await w.waitForTimeout(250);
  const box = flat(await payText(w));
  check('MTN MoMo : « Payer maintenant en ligne » proposé par défaut, code marchand en second choix', (await w.isChecked('[name=momomode][value=online]')) && !!(await w.$('[name=momomode][value=manual]')) && /SasPay/.test(box), box.slice(0, 200));
  check('MTN MoMo en ligne : montant affiché = produits seulement, champ e-mail facultatif', /Montant à payer/.test(box) && await w.isVisible('#momoBox [name=email]'));
  await w.check('[name=momomode][value=manual]'); await w.waitForTimeout(200);
  check('Choix « code marchand » : référence demandée comme avant', await w.isVisible('#momoBox [name=ref]'));
  await w.check('[name=momomode][value=online]'); await w.waitForTimeout(200);
  await w.fill('#momoBox [name=email]', 'pas-un-email'); await w.click('#sendOrder'); await w.waitForTimeout(400);
  check('E-mail invalide refusé avant tout envoi', /e-mail invalide/i.test(await w.textContent('#formErr')) && ORPC.length === 0);
  // Moyen fermé chez SasPay : on prévient AVANT d'enregistrer la commande
  OPEN.mtn_momo = false; await w.fill('#momoBox [name=email]', 'awa@example.com'); await w.click('#sendOrder'); await w.waitForTimeout(900);
  check('Moyen fermé chez SasPay : message clair et aucune commande créée', /pas encore disponible en ligne/.test(await w.textContent('#formErr')) && ORPC.length === 0, await w.textContent('#formErr'));
  OPEN.mtn_momo = true;
  await w.click('#sendOrder'); await w.waitForURL(/checkout\.saspay\.test/, { timeout: 8000 }).catch(() => {});
  const A = ORPC[ORPC.length - 1] || {}; const sA = startCalls().pop() || {}; const oA = DB.customer_orders.find(o => o.order_number === sA.order_number) || {}; const rowA = DB.saspay_payments.find(r => r.order_id === oA.id) || {};
  check('Commande enregistrée « à payer en ligne » (référence SASPAY, MTN MoMo)', A.p_payment_method === 'mtn_momo' && A.p_payment_reference === 'SASPAY' && oA.payment_status === 'unpaid', JSON.stringify({ m: A.p_payment_method, r: A.p_payment_reference, s: oA.payment_status }));
  check('Paiement demandé au serveur sans aucun montant venant du navigateur', sA.order_number === oA.order_number && sA.method === 'mtn_momo' && sA.email === 'awa@example.com' && !('amount' in sA) && !('total' in sA), JSON.stringify(sA));
  check('Montant du paiement = total de la commande en base (produits, livraison au livreur)', rowA.amount === Number(oA.total) && oA.total > 0, `${rowA.amount} / ${oA.total}`);
  check('Redirection vers la page de paiement sécurisée SasPay (https)', /^https:\/\/checkout\.saspay\.test\/c\/[0-9a-f]{32}$/.test(w.url()), w.url());
  // Retour du client AVANT la confirmation, avec une URL trafiquée « status=success&paid=1 »
  await w.click('#back'); await w.waitForTimeout(1500);
  let pg = flat(await w.textContent('#spApp'));
  check('Retour avec « ?status=success » dans l’URL : le paiement N’EST PAS affiché confirmé', /en attente de confirmation/i.test(pg) && !/Paiement confirmé/.test(pg) && oA.payment_status === 'unpaid', pg.slice(0, 160));
  check('Page d’attente : n° de commande, montant, moyen et statut', pg.includes(oA.order_number) && hasAmt(pg, rowA.amount) && /MTN MoMo/.test(pg) && /Statut du paiement/.test(pg));
  check('Page d’attente : bouton « Reprendre le paiement »', /Reprendre le paiement/.test(pg));
  await w.screenshot({ path: OUT + '/paiement-attente.png', fullPage: true });
  // SasPay confirme (vérification serveur) : la page se met à jour toute seule
  const n0 = FN.calls.filter(c => c.action === 'status').length;
  settle(rowA, 'SUCCESS'); await w.waitForTimeout(6500);
  pg = flat(await w.textContent('#spApp'));
  check('Page de retour : interroge le serveur régulièrement (pas de confirmation locale)', FN.calls.filter(c => c.action === 'status').length > n0);
  check('Confirmation affichée seulement après vérification serveur : « Paiement confirmé »', /Paiement confirmé, merci Awa/.test(pg) && /Confirmé/.test(pg) && oA.payment_status === 'paid', pg.slice(0, 160));
  check('Confirmation : n° de commande, montant, moyen, statut, référence SasPay', pg.includes(oA.order_number) && hasAmt(pg, rowA.amount) && /MTN MoMo/.test(pg) && /Référence SasPay/.test(pg) && pg.includes(rowA.transaction_reference));
  check('Confirmation : lien « Suivre ma commande »', !!(await w.$(`a[href="commande.html?n=${encodeURIComponent(oA.order_number)}"]`)));
  check('Jeton de paiement en attente effacé de l’appareil après confirmation', await w.evaluate(() => localStorage.getItem('myra_saspay_last')) === null);
  await w.screenshot({ path: OUT + '/paiement-confirme.png', fullPage: true });
  // Suivi de la commande payée : plus de bouton de paiement en ligne
  await w.goto(base + 'commande.html?n=' + oA.order_number); await w.waitForTimeout(900);
  if (await w.isVisible('[name=phone]').catch(() => false)) { await w.fill('[name=phone]', '06 222 22 22'); await w.click('form [type=submit]'); await w.waitForTimeout(1500); }
  check('Suivi d’une commande payée en ligne : « reçu ✔ », aucun bouton « Payer »', /reçu ✔/.test(await w.textContent('body')) && !(await w.$('#payOnline')));

  // ================= 3. Boutique : carte bancaire ou prépayée via SasPay
  await toCheckout(w); await fillOrder(w, '06 333 33 33');
  await w.check('[name=pay][value=card]'); await w.waitForTimeout(250);
  const cb = flat(await payText(w));
  check('Carte : page SasPay annoncée, pas de choix de mode', /SasPay/.test(cb) && /par carte/.test(cb) && !(await w.$('[name=momomode]')), cb.slice(0, 160));
  await w.click('#sendOrder'); await w.waitForURL(/checkout\.saspay\.test/, { timeout: 8000 }).catch(() => {});
  const sC = startCalls().pop() || {}; const oC = DB.customer_orders.find(o => o.order_number === sC.order_number) || {}; const rowC = DB.saspay_payments.find(r => r.order_id === oC.id) || {};
  check('Carte : commande « à payer en ligne » puis page SasPay', ORPC[ORPC.length - 1]?.p_payment_reference === 'SASPAY' && sC.method === 'card' && /checkout\.saspay\.test/.test(w.url()));
  // Paiement refusé : la page le dit et propose de réessayer (MTN, Airtel, carte)
  settle(rowC, 'FAILED', { status_detail: 'Paiement refusé par la banque.' });
  await w.click('#back'); await w.waitForTimeout(1500); pg = flat(await w.textContent('#spApp'));
  check('Paiement refusé : « Paiement non abouti », commande non payée', /Paiement non abouti/.test(pg) && /Non abouti/.test(pg) && oC.payment_status === 'unpaid', pg.slice(0, 140));
  check('Paiement refusé : réessayer par MTN MoMo, Airtel Money ou carte', (await w.$$('#spApp [data-m]')).length === 3 && /régler à la livraison/.test(pg));
  await w.screenshot({ path: OUT + '/paiement-echec.png', fullPage: true });
  await w.click('#spApp [data-m="airtel_money"]'); await w.waitForURL(/checkout\.saspay\.test/, { timeout: 8000 }).catch(() => {});
  const sR = startCalls().pop() || {};
  check('Nouvel essai par Airtel Money : même commande, nouveau paiement, sans montant', sR.retry === rowC.public_token && sR.method === 'airtel_money' && !('amount' in sR) && DB.saspay_payments[0].order_id === oC.id && DB.saspay_payments[0].amount === rowC.amount && /checkout\.saspay\.test/.test(w.url()));
  // Session expirée
  settle(DB.saspay_payments[0], 'EXPIRED'); await w.click('#back'); await w.waitForTimeout(1500);
  check('Session expirée : message « expirée » et nouvel essai possible', /expirée/i.test(await w.textContent('#spApp')) && (await w.$$('#spApp [data-m]')).length === 3);
  // Paiement annulé
  settle(DB.saspay_payments[0], 'CANCELLED'); await w.reload(); await w.waitForTimeout(1500);
  check('Paiement annulé : « Paiement annulé »', /Paiement annulé/.test(await w.textContent('#spApp')));
  // Montant / devise anormal : contrôle manuel
  settle(DB.saspay_payments[0], 'REVIEW', { status_detail: 'Montant reçu différent du montant attendu.' }); await w.reload(); await w.waitForTimeout(1500);
  pg = flat(await w.textContent('#spApp'));
  check('Montant anormal : « vérification en cours », jamais « confirmé »', /vérification en cours/.test(pg) && !/Paiement confirmé/.test(pg) && oC.payment_status === 'unpaid');

  // ================= 4. Échec d'ouverture du paiement : la commande reste enregistrée
  FN.fail = 'Le paiement en ligne est momentanément indisponible. Réessayez ou payez à la livraison.';
  await toCheckout(w); await fillOrder(w, '06 444 44 44');
  await w.check('[name=pay][value=airtel_money]'); await w.waitForTimeout(250); await w.click('#sendOrder'); await w.waitForTimeout(2500);
  const oD = DB.customer_orders.find(o => o.order_number === (ORPC.length && DB.customer_orders[0].order_number)) || DB.customer_orders[0]; let body = flat(await w.textContent('body'));
  check('Paiement indisponible : commande bien enregistrée, message clair (livraison ou réessayer)', /momentanément indisponible/.test(body) && /commande est bien enregistrée/.test(body) && oD.payment_status === 'unpaid' && /localhost/.test(w.url()), body.slice(0, 200));
  FN.fail = null;
  // Suivi : payer en ligne plus tard
  await w.goto(base + 'commande.html?n=' + oD.order_number); await w.waitForTimeout(900);
  if (await w.isVisible('[name=phone]').catch(() => false)) { await w.fill('[name=phone]', '06 444 44 44'); await w.click('form [type=submit]'); await w.waitForTimeout(1500); }
  body = flat(await w.textContent('#payOnline').catch(() => ''));
  check('Suivi : « Payer maintenant en ligne » avec MTN MoMo, Airtel Money et carte', (await w.$$('#payOnline [data-pay]')).length === 3 && hasAmt(body, oD.total), body.slice(0, 200));
  await w.screenshot({ path: OUT + '/suivi-payer-en-ligne.png', fullPage: true });
  await w.click('#payOnline [data-pay="mtn_momo"]'); await w.waitForURL(/checkout\.saspay\.test/, { timeout: 8000 }).catch(() => {});
  const sS = startCalls().pop() || {};
  check('Suivi → SasPay : n° de commande et téléphone envoyés, jamais le montant', sS.order_number === oD.order_number && dig(sS.phone).endsWith('064444444'.slice(-8)) && sS.method === 'mtn_momo' && !('amount' in sS) && /checkout\.saspay\.test/.test(w.url()), JSON.stringify(sS));
  await w.goto(base + 'commande.html?n=' + oD.order_number); await w.waitForTimeout(900);
  if (await w.isVisible('[name=phone]').catch(() => false)) { await w.fill('[name=phone]', '06 444 44 44'); await w.click('form [type=submit]'); await w.waitForTimeout(1500); }
  body = flat(await w.textContent('body'));
  check('Suivi pendant le paiement : « en attente de confirmation » + lien vers l’état du paiement', /en attente de confirmation/.test(body) && !!(await w.$('#payOnline a[href^="paiement.html?t="]')));
  // Mauvais téléphone : refusé par le serveur
  const before = DB.saspay_payments.length; const [st404, b404] = saspay({ action: 'start', order_number: oD.order_number, phone: '06 999 99 99', method: 'card' });
  check('Serveur : un autre téléphone ne peut pas lancer le paiement d’une commande', st404 === 404 && /introuvable/.test(b404.error) && DB.saspay_payments.length === before);
  await vc.close();

  // ================= 5. Lien de paiement (pay.html)
  [vc, w] = await visitor();
  const L1 = DB.payment_links.find(l => l.token === '1'.repeat(32));
  await w.goto(base + 'pay.html?t=' + L1.token); await w.waitForTimeout(1300);
  check('pay.html : carte bancaire ou prépayée proposée par SasPay', /Carte bancaire ou prépayée/.test(await w.textContent('body')));
  await w.check('[name=m][value=airtel_money]'); await w.waitForTimeout(250);
  check('pay.html : Airtel Money « en ligne » choisi par défaut', await w.isChecked('[name=md][value=online]').catch(() => false) && /SasPay/.test(await w.textContent('body')));
  await w.click('#payGo'); await w.waitForURL(/checkout\.saspay\.test/, { timeout: 8000 }).catch(() => {});
  const sL = startCalls().pop() || {}; const rowL = DB.saspay_payments.find(r => r.link_id === L1.id) || {};
  check('pay.html → SasPay : jeton du lien envoyé, montant lu côté serveur (75 000 FCFA)', sL.link_token === L1.token && sL.method === 'airtel_money' && !('amount' in sL) && rowL.amount === 75000 && /checkout\.saspay\.test/.test(w.url()), JSON.stringify(sL));
  settle(rowL, 'SUCCESS'); await w.click('#back'); await w.waitForTimeout(1500); pg = flat(await w.textContent('#spApp'));
  check('Lien payé : confirmation avec l’objet du paiement et lien « Revenir au paiement »', /Paiement confirmé/.test(pg) && /Acompte mariage/.test(pg) && L1.status === 'paid' && !!(await w.$(`a[href="pay.html?t=${L1.token}"]`)));
  // Lien incomplet
  await w.evaluate(() => localStorage.removeItem('myra_saspay_last')); await w.goto(base + 'paiement.html'); await w.waitForTimeout(800);
  check('paiement.html sans jeton : « Lien de paiement incomplet »', /Lien de paiement incomplet/.test(await w.textContent('#spApp')));
  await w.goto(base + 'paiement.html?t=' + 'f'.repeat(32)); await w.waitForTimeout(1200);
  check('paiement.html avec un jeton inconnu : « Paiement introuvable », rien de confirmé', /introuvable/.test(await w.textContent('#spApp')) && !/confirmé/.test(await w.textContent('#spApp')));
  // En-têtes et affichage mobile
  const resp = await w.goto(base + 'paiement.html?t=' + rowA.public_token); await w.waitForTimeout(1300); const h = resp.headers();
  check('paiement.html : CSP stricte (script-src \'self\'), anti-iframe, non indexée', /script-src 'self'(;|$)/.test(h['content-security-policy'] || '') && h['x-frame-options'] === 'DENY' && /noindex/.test(h['x-robots-tag'] || ''), (h['content-security-policy'] || '').slice(0, 120));
  await vc.close();
  [vc, w] = await visitor(320);
  await w.goto(base + 'paiement.html?t=' + rowA.public_token); await w.waitForTimeout(1400);
  check('paiement.html à 320 px : pas de débordement horizontal', await w.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1);
  await w.screenshot({ path: OUT + '/paiement-320.png', fullPage: true }); await vc.close();
  check('Pages publiques : aucune violation de la CSP', csp.length === 0, csp.slice(0, 2).join(' | '));
  check('Pages publiques : aucune erreur JavaScript', perr.length === 0, perr.slice(0, 2).join(' | '));

  // ================= 6. Écran de l'équipe « Paiements en ligne »
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' }); await setup(ctx, true); await routes(ctx, base);
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); const dialogs = []; p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await p.goto(base); await p.waitForTimeout(2500);
  const nav = async pg => { await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }); await p.evaluate(x => window.MyraApp.navigate(x), pg); await p.waitForTimeout(1400); };
  check('Menu : « Paiements en ligne » dans SUIVI FINANCIER', /Paiements en ligne/.test(await p.textContent('#navigation')));
  DB.saspay_payments.push({ ...rowC, id: 'SPY0000000000000REV', public_token: 'a'.repeat(32), method: 'card', status: 'REVIEW', status_detail: 'Devise reçue USD, montant en FCFA à contrôler.', paid_currency: 'USD', requested_amount: 125.4, transaction_id: crypto.randomUUID(), transaction_reference: 'SP-USD-0001', created_at: new Date(Date.now() - 36e5).toISOString() });
  await nav('saspay'); let m = flat(await p.textContent('#pageContent'));
  check('Écran : indicateurs (reçus ce mois-ci, en attente, à vérifier, non aboutis)', /Reçus ce mois-ci/.test(m) && /En attente/.test(m) && /À vérifier/.test(m) && /Non aboutis/.test(m));
  check('Liste : n° de commande, identifiant SasPay, montant, moyen, date, statut, référence de transaction',
    m.includes(oA.order_number) && m.includes('ID SasPay ' + rowA.transaction_id.slice(0, 8)) && hasAmt(m, rowA.amount) && /MTN MoMo/.test(m) && /Reçu/.test(m) && m.includes(rowA.transaction_reference) && /Acompte mariage/.test(m), m.slice(0, 300));
  check('Liste : montant débité en devise étrangère signalé (carte en USD)', /débité 125\.4 USD/.test(m));
  await p.screenshot({ path: OUT + '/admin-paiements-en-ligne.png', fullPage: true });
  await p.click('[data-f="REVIEW"]'); await p.waitForTimeout(1000);
  const rowsReview = await p.$$eval('#pageContent tbody tr[data-id]', t => t.map(r => r.dataset.id)); const wantReview = DB.saspay_payments.filter(r => r.status === 'REVIEW').map(r => r.id);
  check('Filtre « À vérifier » : seulement les paiements à contrôler', rowsReview.length === wantReview.length && rowsReview.length >= 2 && rowsReview.every(id => wantReview.includes(id)), JSON.stringify(rowsReview));
  await p.click('[data-f="all"]'); await p.waitForTimeout(1000);
  // Vérifier un paiement en attente (jeton de l'utilisateur connecté envoyé)
  const pend = DB.saspay_payments.find(r => r.status === 'PENDING');
  await p.click(`#pageContent tr[data-id="${pend.id}"] [data-check]`); await p.waitForTimeout(1200);
  const rf = FN.calls.filter(c => c.action === 'refresh').pop() || {};
  check('« Vérifier » : nouvelle vérification serveur avec la session de l’équipe', rf.id === pend.id && /^Bearer /.test(rf.auth || '') && /Statut vérifié auprès de SasPay/.test(await p.textContent('#toastRoot').catch(() => '')));
  const [st403] = saspay({ action: 'refresh', id: pend.id }, 'Bearer ' + 'x.' + Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url') + '.y');
  check('Serveur : vérification refusée sans session de l’équipe (403)', st403 === 403);
  // Tester la connexion
  await p.click('#spDiag'); await p.waitForTimeout(1000); const dg = flat(await p.textContent('#modalRoot'));
  check('« Tester la connexion » : compte réel, réseaux du Congo, carte, notifications, aucune clé affichée', /compte réel/.test(dg) && /MTN Congo/.test(dg) && /Airtel Congo/.test(dg) && /Carte bancaire/.test(dg) && /secret de signature : non configuré/.test(dg) && !/sk_(live|test)_/.test(dg), dg.slice(0, 200));
  check('« Tester la connexion » : webhook déclaré chez SasPay et dernière notification reçue (200), sans contenu ni secret', /Webhook chez SasPay : actif \(LIVE\)/.test(dg) && /webhook\.test → 200/.test(dg) && /paiements couverts/.test(dg) && !/whsec|signing_secret/i.test(dg), dg.slice(0, 400));
  await p.screenshot({ path: OUT + '/admin-diagnostic.png' });
  await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
  // Réglages : moyen fermé chez SasPay = avertissement + confirmation
  OPEN.airtel_money = false; await nav('saspay'); m = flat(await p.textContent('#pageContent'));
  check('Réglages : Airtel Money signalé « pas encore ouvert chez SasPay »', /Pas encore ouvert chez SasPay/.test(m) && /Airtel Money : coché mais pas encore ouvert/.test(m));
  await p.uncheck('#spForm [name=m][value=card]'); await p.click('#spForm [type=submit]'); await p.waitForTimeout(1200);
  check('Réglages : confirmation demandée pour un moyen fermé, puis enregistrés', dialogs.some(d => /Airtel Money n’est pas encore ouvert/.test(d)) && JSON.stringify(SH().saspay_methods) === '["mtn_momo","airtel_money"]' && SH().saspay_enabled === true, JSON.stringify(SH().saspay_methods));
  await nav('saspay'); for (const k of ['mtn_momo', 'airtel_money']) await p.uncheck(`#spForm [name=m][value=${k}]`); await p.click('#spForm [type=submit]'); await p.waitForTimeout(800);
  check('Réglages : activé sans aucun moyen refusé', /Cochez au moins un moyen/.test(await p.textContent('#toastRoot').catch(() => '')) && SH().saspay_methods.length === 2);
  await nav('saspay'); await p.uncheck('#spForm [name=on]'); await p.click('#spForm [type=submit]'); await p.waitForTimeout(1200);
  check('Réglages : paiement en ligne désactivable d’un clic', SH().saspay_enabled === false);
  Object.assign(SH(), { saspay_enabled: true, saspay_methods: ['mtn_momo', 'airtel_money', 'card'] }); OPEN.airtel_money = true;
  // Fiche commande : paiements en ligne rattachés
  await nav('commandes'); await p.click(`#orderRows tr[data-id="${oC.id}"]`).catch(() => {}); await p.waitForTimeout(1500);
  const det = flat(await p.textContent('.record-detail').catch(() => ''));
  check('Fiche commande : section « Paiements en ligne (SasPay) » avec les essais', /Paiements en ligne \(SasPay\)/.test(det) && /Échoué/.test(det) && /À vérifier/.test(det), det.slice(-300));
  await p.screenshot({ path: OUT + '/admin-fiche-commande.png' });
  await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
  // Écran Boutique : état SasPay + accès direct
  await nav('shop'); const sh = flat(await p.textContent('#shopPlus'));
  check('Écran Boutique : état du paiement en ligne SasPay', /Paiement en ligne SasPay/.test(sh) && /MTN MoMo, Airtel Money, carte/.test(sh));
  await p.click('#spGo'); await p.waitForTimeout(1400);
  check('Écran Boutique : « Régler » ouvre « Paiements en ligne »', /Paiements en ligne/.test(await p.textContent('#pageTitle')));
  await nav('permissions');
  check('Droits par rôle : « Paiements en ligne » attribuable au gérant ou au comptable', /Paiements en ligne/.test(await p.textContent('#pageContent')));
  check('Équipe : aucune erreur JavaScript', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();

  // ================= 7. Aucun secret SasPay dans le code envoyé au navigateur
  const pub = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const f = path.join(d, e.name); if (e.isDirectory()) { if (!/node_modules|supabase|tests|\.git|vendor|tools/.test(e.name)) walk(f); } else if (/\.(js|html|json|css)$/.test(e.name)) pub.push(f); });
  walk(ROOT); const leak = pub.filter(f => /SASPAY_API_KEY|SASPAY_WEBHOOK_SECRET|sk_live_|sk_test_|api\.saspay\.me/.test(fs.readFileSync(f, 'utf8')));
  check('Aucune clé ni adresse d’API SasPay dans les fichiers publics', leak.length === 0 && pub.length > 50, leak.map(f => path.relative(ROOT, f)).join(', '));

  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`\n${results.length - ko}/${results.length} vérifications réussies`); process.exit(ko ? 1 : 0);
});
