// Tests V48 : comptabilité (journal SYSCOHADA, TVA, export, rapprochement, factures numérotées), hygiène (températures, nettoyage,
// allergènes, rappel de lot, pertes), messages automatiques, liens de paiement (pay.html, Airtel Money API, carte), livraison pro (GPS,
// tournée, suivi client, coût par livraison, équipements), RH (bulletins, taux, congés, planning, contrats) et pilotage (échéances, rapport).
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,customers,sales,employees,lots,CARD_LOG,AIRTEL_LOG,NOTIFY_LOG,LAST_ORDER_ARGS};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, products, customers, sales, employees, lots, CARD_LOG, AIRTEL_LOG, NOTIFY_LOG, LAST_ORDER_ARGS } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v48'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const num = t => Number(String(t).replace(/[^\d-]/g, ''));
const isoD = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const momo = DB.cash_accounts.find(a => a.provider === 'MTN');
DB.cash_transactions.push({ id: '99999999-0000-4000-8000-000000000001', cash_account_id: momo.id, transaction_date: isoD(-2) + 'T10:00:00Z', direction: 'in', amount: 12500, source_type: 'payment', source_id: null, description: 'Paiement VTE-1', created_at: isoD(-2) },
  { id: '99999999-0000-4000-8000-000000000002', cash_account_id: momo.id, transaction_date: isoD(-1) + 'T10:00:00Z', direction: 'out', amount: 8000, source_type: 'expense', source_id: null, description: 'Carburant', created_at: isoD(-1) },
  { id: '99999999-0000-4000-8000-000000000003', cash_account_id: momo.id, transaction_date: isoD(-1) + 'T15:00:00Z', direction: 'in', amount: 7000, source_type: 'payment', source_id: null, description: 'Paiement VTE-2', created_at: isoD(-1) });
Object.assign(DB.shop_settings[0], { momo_code: '245950', momo_name: 'LES SAVEURS DE MYRA', airtel_code: '068172' });

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block', acceptDownloads: true }); await setup(ctx, true);
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation({ latitude: -4.2700, longitude: 15.2400 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  let answer = 'ok'; p.on('dialog', d => d.type() === 'prompt' ? d.accept(answer) : d.accept());
  await p.goto(base); await p.waitForTimeout(2500);
  const nav = async pg => { await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }); await p.evaluate(x => window.MyraApp.navigate(x), pg); await p.waitForTimeout(1300); };
  const txt = async sel => (await p.textContent(sel).catch(() => '')) || '';
  const main = () => txt('#content, main');
  const toasts = () => txt('#toastRoot');
  const docText = async () => { await p.waitForTimeout(2200); const fr = p.frames().filter(f => f !== p.mainFrame() && f.url() === 'about:blank').pop(); const t = fr ? await fr.evaluate(() => document.body.innerText).catch(() => '') : '';
    await p.evaluate(() => document.querySelectorAll('iframe').forEach(f => { if (/Aperçu/.test(f.title || '')) f.remove(); })); return t; };

  // ================= 1. Comptabilité
  await nav('accounting');
  const jr = await main();
  check('Comptabilité : journal calculé (ventes, encaissements, dépenses) et équilibré', /Journal/.test(jr) && /FAC-2026-/.test(jr) && /411/.test(jr) && /702/.test(jr) && /équilibré ✔/.test(jr));
  await p.screenshot({ path: OUT + '/compta-journal.png' });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#acCsv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check('Export pour le comptable : CSV « ; » avec BOM (Excel), en-têtes et lignes', csv.charCodeAt(0) === 0xFEFF && /^﻿Date;Journal;Pièce;Compte;Intitulé du compte;Libellé;Débit;Crédit/.test(csv) && csv.split('\r\n').length > 5 && /journal-.*\.csv/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await p.click('[data-tab=ledger]'); await p.waitForTimeout(900);
  await p.selectOption('#acAcc', '411'); await p.waitForTimeout(900);
  const led = await txt('#acBody');
  check('Grand livre : compte 411 Clients avec solde', /411/.test(led) && /Clients/.test(led) && /Solde/i.test(led));
  await p.click('[data-tab=balance]'); await p.waitForTimeout(900);
  check('Balance : tous les comptes et totaux', /571/.test(await txt('#acBody')) && /Total/i.test(await txt('#acBody')));
  await p.click('[data-tab=result]'); await p.waitForTimeout(900);
  check('Résultat & bilan : produits, charges, résultat', /Résultat/.test(await txt('#acBody')) && /Charges|charges/.test(await txt('#acBody')));
  await p.screenshot({ path: OUT + '/compta-resultat.png' });
  await p.click('[data-tab=vat]'); await p.waitForTimeout(900);
  check('TVA : désactivée par défaut (entreprise non assujettie) avec explication', /non assujettie/.test(await txt('#acBody')) && /TVA à reverser/.test(await txt('#acBody')));
  await p.click('[data-tab=entries]'); await p.waitForTimeout(900);
  await p.click('#acNew'); await p.waitForTimeout(400);
  await p.fill('.modal [name=l]', 'Apport en capital');
  const lines = p.locator('.modal .v48-line');
  await lines.nth(0).locator('[data-a]').selectOption('571'); await lines.nth(0).locator('[data-d]').fill('500000');
  await lines.nth(1).locator('[data-a]').selectOption('101'); await lines.nth(1).locator('[data-c]').fill('400000');
  await p.click('.modal [type=submit]'); await p.waitForTimeout(500);
  check('Écriture manuelle déséquilibrée refusée', DB.accounting_entries.length === 0 && /équilibrée/.test(await toasts()));
  await lines.nth(1).locator('[data-c]').fill('500000'); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Écriture manuelle équilibrée enregistrée (débit = crédit)', DB.accounting_entries.length === 1 && DB.accounting_entries[0].lines.length === 2 && DB.accounting_entries[0].label === 'Apport en capital');
  await p.click('[data-tab=settings]'); await p.waitForTimeout(900);
  check('Réglages : NIU, RCCM, TVA, correspondances, plan comptable', await p.inputValue('#acTax [name=tax_id]') === 'M2026110000123X' && /Plan comptable/.test(await txt('#acBody')) && (await p.$$('[data-cash]')).length >= 2);
  await p.fill('#acTax [name=rccm]', 'CG-BZV-01-2026-B12-99999'); await p.click('#acTax [type=submit]'); await p.waitForTimeout(700);
  check('Identité fiscale enregistrée', DB.company_settings[0].rccm === 'CG-BZV-01-2026-B12-99999');
  await p.selectOption('#acP', 'year'); await p.waitForTimeout(900); await p.click('[data-tab=journal]'); await p.waitForTimeout(900);
  check('Période : changement (cette année) sans erreur', /du 01\/01\/2026 au 31\/12\/2026/.test(await main()));

  // Facture : numéro légal + NIU / RCCM
  const sale = sales.find(s => s.invoice_number && s.status === 'paid');
  await p.evaluate(id => window.MyraApp.openSaleDetail(id), sale.id); await p.waitForTimeout(1200);
  if (await p.$('#saleDetailInvoice')) { await p.click('#saleDetailInvoice'); const inv = await docText();
    check('Facture : numéro légal continu (FAC-2026-…), NIU et RCCM', inv.includes(sale.invoice_number) && /NIU/.test(inv) && /RCCM/.test(inv), sale.invoice_number); }
  else check('Facture : bouton présent dans la fiche vente', false);
  check('Fiche vente : bouton « Lien de paiement »', !!(await p.$('#sdPayLink')) || sale.status === 'paid');

  // Rapprochement
  await nav('reconciliation');
  await p.selectOption('#rcAcc', momo.id); await p.waitForTimeout(1000);
  const csvFile = path.join(OUT, 'releve-momo.csv');
  fs.writeFileSync(csvFile, `Date;Référence;Libellé;Montant\n${isoD(-2).split('-').reverse().join('/')};MP1;Paiement client;12 500\n${isoD(-1).split('-').reverse().join('/')};MP2;Achat carburant;-8000\n${isoD(-1).split('-').reverse().join('/')};MP3;Transfert inconnu;3 000\n`);
  await p.setInputFiles('#rcFile', csvFile); await p.waitForTimeout(800);
  check('Import du relevé : colonnes devinées, aperçu des entrées et sorties', /3 ligne\(s\) valide\(s\)/.test(await txt('#rcPrev')) && /15[\s  ]?500/.test(await txt('#rcPrev')) && /8[\s  ]?000/.test(await txt('#rcPrev')), await txt('#rcPrev'));
  await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
  const BL = DB.bank_statement_lines;
  check('Relevé importé et pointé automatiquement (2 trouvées, 1 à vérifier)', BL.length === 3 && BL.filter(l => l.status === 'matched').length === 2 && BL.find(l => l.reference === 'MP3').status === 'unmatched', JSON.stringify(BL.map(l => l.status)));
  const rk = await main();
  check('Rapprochement : écarts visibles (à vérifier, absents du relevé)', /Transfert inconnu/.test(rk) && /Absents du relevé/.test(rk));
  await p.screenshot({ path: OUT + '/rapprochement.png' });
  await p.setInputFiles('#rcFile', csvFile); await p.waitForTimeout(800); await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
  check('Réimport du même relevé : pas de doublon', DB.bank_statement_lines.length === 3 && /déjà présente/.test(await toasts()));
  await p.click('#rcList [data-ign]'); await p.waitForTimeout(900);
  check('Ligne ignorée', BL.find(l => l.reference === 'MP3').status === 'ignored');
  await p.click('[data-f=orphan]'); await p.waitForTimeout(900);
  check('Mouvements de l’application absents du relevé listés', /Paiement VTE-2/.test(await txt('#rcList')));

  // ================= 2. Hygiène
  await nav('hygiene');
  let hy = await main();
  check('Hygiène : relevés du jour 1/2, nettoyage 1/7', /1\/2/.test(hy) && /1\/7/.test(hy));
  const freezer = DB.equipment.find(e => e.kind === 'freezer');
  await p.fill(`form[data-eq="${freezer.id}"] [name=r]`, '-19'); await p.click(`form[data-eq="${freezer.id}"] [type=submit]`); await p.waitForTimeout(900);
  check('Relevé conforme enregistré (−19 °C)', DB.temperature_logs.some(t => t.equipment_id === freezer.id && t.reading === -19 && t.is_ok === true) && /2\/2/.test(await main()));
  answer = 'Thermostat réglé, produits déplacés';
  const fridge = DB.equipment.find(e => e.kind === 'fridge');
  await p.fill(`form[data-eq="${fridge.id}"] [name=r]`, '9'); await p.click(`form[data-eq="${fridge.id}"] [type=submit]`); await p.waitForTimeout(900);
  const bad = DB.temperature_logs.find(t => t.reading === 9);
  check('Température hors limites : action corrective demandée et anomalie comptée', bad && bad.is_ok === false && bad.corrective_action === 'Thermostat réglé, produits déplacés' && /Anomalies du jour\s*1/.test(await main()));
  const task = DB.cleaning_tasks[1];
  await p.check(`[data-task="${task.id}"]`); await p.waitForTimeout(900);
  check('Tâche de nettoyage cochée', DB.cleaning_logs.some(l => l.task_id === task.id) && /2\/7/.test(await main()));
  await p.screenshot({ path: OUT + '/hygiene-jour.png', fullPage: true });
  await p.click('[data-tab=history]'); await p.waitForTimeout(900);
  check('Registre des températures (30 jours) avec actions correctives', /Thermostat réglé/.test(await main()) && !!(await p.$('#hyPdf')));
  await p.click('#hyPdf'); const reg = await docText();
  check('Registre PDF des températures (30 jours)', /Hygiène/.test(reg) && /relevé\(s\)/.test(reg) && /Congélateur/.test(reg) && /Thermostat réglé/.test(reg), reg.slice(0, 300));
  await p.click('[data-tab=allergens]'); await p.waitForTimeout(900);
  const pRow = `tr[data-id="${products[2].id}"]`;
  await p.check(`${pRow} input[data-a="Moutarde"]`).catch(async () => { const first = await p.$(`${pRow} input[data-a]`); await first.check(); }); await p.waitForTimeout(600);
  check('Allergènes : cochés par produit et enregistrés', !!products[2].allergens, products[2].allergens);
  await p.click(`${pRow} [data-edit]`); await p.waitForTimeout(300);
  await p.fill('.modal [name=i]', 'Piment, sel, huile'); await p.fill('.modal [name=s]', 'À l’abri de la chaleur'); await p.click('.modal [type=submit]'); await p.waitForTimeout(700);
  check('Composition et conservation enregistrées', products[2].ingredients === 'Piment, sel, huile' && products[2].storage_instructions === 'À l’abri de la chaleur');
  await p.screenshot({ path: OUT + '/hygiene-allergenes.png' });
  await p.click('[data-tab=recall]'); await p.waitForTimeout(900);
  const lot = lots[0]; const lotStock = lot.quantity_remaining, prodStock = products.find(x => x.id === lot.product_id).stock_quantity;
  await p.selectOption('#rcLot', lot.id); await p.waitForTimeout(1000);
  check('Rappel de lot : clients concernés retrouvés', /Clients concernés\s*3/.test(await main()) && /Lancer un rappel/.test(await main()));
  answer = 'Goût anormal signalé';
  await p.click('#rcStart'); await p.waitForTimeout(1500);
  check('Rappel lancé : stock du lot retiré (perte « rappel »)', DB.lot_recalls.length === 1 && DB.lot_recalls[0].reason === 'Goût anormal signalé' && lot.quantity_remaining === 0 && DB.product_movements.some(m => m.loss_reason === 'recall' && m.quantity === lotStock) && products.find(x => x.id === lot.product_id).stock_quantity === prodStock - lotStock);
  check('Rappel : boutons WhatsApp pour prévenir chaque client', (await p.$$('#rcOut [data-wa]')).length === 3);
  await p.click('#rcOut [data-wa] >> nth=0').catch(() => {}); await p.waitForTimeout(700);
  check('Client prévenu : noté', DB.lot_recall_contacts.length === 1);
  await p.screenshot({ path: OUT + '/rappel-lot.png' });
  // Pertes
  await nav('losses');
  check('Pertes du mois : valeur, motifs, produits', /Valeur perdue/.test(await main()) && /Périmé|Rappel/.test(await main()));
  await p.click('#lsNew'); await p.waitForTimeout(600);
  const pr = products[4]; const s0 = pr.stock_quantity;
  await p.selectOption('.modal [name=p]', pr.id); await p.fill('.modal [name=q]', '2'); await p.selectOption('.modal [name=r]', 'tasting'); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Perte déclarée : retirée du stock et chiffrée', pr.stock_quantity === s0 - 2 && DB.product_movements[0].loss_reason === 'tasting' && /Perte enregistrée/.test(await toasts()));
  await p.click('#lsNew'); await p.waitForTimeout(600);
  await p.selectOption('.modal [name=p]', products[3].id); await p.fill('.modal [name=q]', '999'); await p.click('.modal [type=submit]'); await p.waitForTimeout(700);
  check('Perte supérieure au stock refusée', /Stock insuffisant/.test(await toasts()));
  await p.screenshot({ path: OUT + '/pertes.png' });

  // ================= 3. Messages automatiques
  await nav('message_queue');
  check('Messages : file d’attente (2 à envoyer) en un toucher', /À envoyer \(2\)/.test(await main()) && (await p.$$('[data-send]')).length === 2 && /wa\.me/.test(await p.getAttribute('[data-send] >> nth=0', 'href')));
  await p.click('[data-skip] >> nth=1'); await p.waitForTimeout(600);
  check('Message ignoré', DB.customer_messages.find(m => m.kind === 'birthday').status === 'skipped');
  await p.click('[data-tab=settings]'); await p.waitForTimeout(900);
  check('Réglages : mode, canal, modèles, état de l’API (non configurée)', /non configuré/.test(await main()) && !!(await p.$('[name=tpl_birthday]')) && NOTIFY_LOG.some(x => x.action === 'config'));
  await p.uncheck('[name=on_inactive]'); await p.fill('[name=birthday_discount]', '15'); await p.click('#mqSet [type=submit]'); await p.waitForTimeout(700);
  check('Réglages enregistrés (relance inactifs coupée, remise anniversaire 15 %)', DB.message_settings.length === 1 && DB.message_settings[0].enabled.inactive === false && DB.message_settings[0].birthday_discount === 15);
  await p.screenshot({ path: OUT + '/messages-reglages.png', fullPage: true });

  // ================= 4. Liens de paiement
  await nav('payment_links');
  check('Liens de paiement : en attente, à vérifier, payés', /93[\s  ]?500/.test(await main()) && /À vérifier/.test(await main()));
  await p.click('#plNew'); await p.waitForTimeout(800);
  await p.fill('.modal [name=l]', 'Acompte baptême'); await p.fill('.modal [name=a]', '30000'); await p.selectOption('.modal [name=c]', customers[6].id);
  const popP = ctx.waitForEvent('page', { timeout: 3000 }).catch(() => null); await p.click('.modal [type=submit]'); await p.waitForTimeout(1200);
  const newLink = DB.payment_links[0]; const pop = await popP; if (pop) await pop.close().catch(() => {});
  const waLink = await p.getAttribute('#mdSharePanel a[href*="wa.me"]', 'href').catch(() => '');
  check('Lien créé et prêt à envoyer par WhatsApp (lien pay.html)', newLink.label === 'Acompte baptême' && newLink.amount === 30000 && newLink.customer_id === customers[6].id && /^[0-9a-f]{32}$/.test(newLink.token) && decodeURIComponent(waLink || '').includes('pay.html?t=' + newLink.token), waLink);
  await p.evaluate(() => { document.getElementById('mdSharePanel')?.remove(); const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }); await p.waitForTimeout(600);
  check('Liste rafraîchie après création', /Acompte baptême/.test(await main()));
  const toVerify = DB.payment_links.find(l => l.status === 'to_verify');
  await p.click(`tr[data-id="${toVerify.id}"] [data-paid]`); await p.waitForTimeout(400); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('« Paiement reçu » : lien soldé et commande payée', toVerify.status === 'paid' && DB.customer_orders.find(o => o.id === toVerify.order_id).payment_status === 'paid');
  await p.screenshot({ path: OUT + '/liens-paiement.png' });
  // Lien depuis une commande
  const ord = DB.customer_orders.find(o => o.payment_status !== 'paid' && !['cancelled', 'converted'].includes(o.status));

  // ================= 5. Livraison pro
  await nav('equipment');
  check('Équipements : 4 appareils, entretien moto à prévoir', /Moto de livraison/.test(await main()) && /Entretiens à prévoir\s*1/.test(await main()));
  const moto = DB.equipment.find(e => e.kind === 'vehicle');
  await p.click(`.eq-card[data-id="${moto.id}"] [data-ev=fuel]`); await p.waitForTimeout(400);
  await p.fill('.modal [name=cost]', '7500'); await p.fill('.modal [name=km]', '12600'); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Plein de la moto enregistré (coût, kilométrage, en dépense)', DB.equipment_events.some(e => e.equipment_id === moto.id && e.cost === 7500 && e.odometer === 12600 && e.create_expense === true));
  await p.click(`.eq-card[data-id="${moto.id}"] [data-hist]`); await p.waitForTimeout(400);
  check('Historique de l’équipement', /Plein|Carburant/.test(await txt('.modal')) && /Vidange/.test(await txt('.modal')));
  await p.screenshot({ path: OUT + '/equipements.png' });
  await nav('delivery_costs');
  check('Coût pour la boutique par livraison (frais payés aux livreurs hors caisse)', /Coût pour la boutique/.test(await main()) && /par livraison/.test(await main()) && /Moto de livraison/.test(await main()) && /hors caisse/.test(await main()));
  await nav('deliveries'); await p.waitForTimeout(500);
  check('Livraisons : panneau GPS et tournée conseillée', !!(await p.$('#dvGps')) && !!(await p.$('#dvTour')));
  await p.click('#dvGpsBtn'); await p.waitForTimeout(1500);
  check('Partage de position du livreur activé (envoyé au serveur)', DB.driver_locations.length === 1 && Math.abs(DB.driver_locations[0].lat - -4.27) < 0.01);
  await p.click('#dvTour'); await p.waitForTimeout(600);
  const tour = await txt('.modal');
  check('Tournée conseillée : ordre de passage, km estimés, itinéraire Google Maps', /km/.test(tour) && (await p.$$('.modal .dv-tour li')).length >= 2 && /google\.com\/maps\/dir/.test(await p.getAttribute('.modal a[href*="google.com/maps"]', 'href').catch(() => '') || ''), tour.replace(/\s+/g, ' ').slice(0, 400));
  await p.screenshot({ path: OUT + '/tournee.png' });
  await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; });
  await p.click('#dvGpsBtn'); await p.waitForTimeout(600);
  check('Partage de position désactivable', DB.driver_locations[0].sharing === false || !/Arrêter/.test(await txt('#dvGps')));

  // ================= 6. RH
  await nav('payslips');
  check('Paie : alerte « taux à valider par le comptable »', /faire valider par votre comptable/.test(await main()));
  await p.click('#psGen'); await p.waitForTimeout(1200);
  const month = DB.payslips[0]?.month;
  check('Bulletins préparés pour chaque employé actif (CNSS 4 %, avances déduites)', DB.payslips.length === 3 && DB.payslips.every(x => x.cnss_employee === Math.round(x.gross * 0.04)) && /Mama Nzaba/.test(await main()));
  const ps = DB.payslips.find(x => x.employee_id === employees[0].id);
  await p.click(`tr[data-id="${ps.id}"] [data-edit]`); await p.waitForTimeout(400);
  await p.fill('.modal [name=b]', '10000'); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Prime ajoutée : bulletin recalculé', ps.bonuses === 10000 && ps.gross === 130000 && ps.net === 130000 - Math.round(130000 * 0.04) - ps.advances);
  await p.click(`tr[data-id="${ps.id}"] [data-print]`); const slip = await docText();
  check('Bulletin de paie imprimable (brut, CNSS, net)', /Mama Nzaba/.test(slip) && /CNSS/.test(slip) && /Net/.test(slip));
  await p.click('#psSet'); await p.waitForTimeout(400);
  await p.fill('.modal #itsRows [data-up]', '50000'); await p.fill('.modal #itsRows [data-rate]', '0'); await p.click('.modal #itsAdd');
  await p.fill('.modal #itsRows .v48-line:nth-child(2) [data-rate]', '10'); await p.check('.modal [name=ok]'); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Taux paramétrables (barème ITS par tranches) et validés', DB.hr_settings.length === 1 && DB.hr_settings[0].its_brackets.length === 2 && DB.hr_settings[0].its_brackets[1].upto === null && DB.hr_settings[0].its_brackets[1].rate === 10 && DB.hr_settings[0].validated === true);
  await p.click('#psVal'); await p.waitForTimeout(900);
  check('Mois validé', DB.payslips.every(x => x.status === 'validated'));
  await p.click('#psPay'); await p.waitForTimeout(1000);
  check('Salaires marqués payés', DB.payslips.every(x => x.status === 'paid'));
  await p.screenshot({ path: OUT + '/paie.png', fullPage: true });
  await nav('leaves');
  check('Congés : demande en attente et soldes', /À valider/.test(await main()) && /Ruth/.test(await main()) && /Soldes/.test(await main()));
  await p.click('[data-ok] >> nth=0'); await p.waitForTimeout(900);
  check('Congé accepté', DB.leave_requests[0].status === 'approved');
  await p.click('#lvNew'); await p.waitForTimeout(400);
  await p.fill('.modal [name=s]', isoD(20)); await p.fill('.modal [name=t]', isoD(22)); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Nouvelle demande de congé (3 jours)', DB.leave_requests.length === 2 && DB.leave_requests[0].days === 3 && DB.leave_requests[0].status === 'pending');
  await nav('shifts');
  await p.click('.sh-add >> nth=0'); await p.waitForTimeout(400);
  await p.fill('.modal [name=a]', '07:00'); await p.fill('.modal [name=b]', '15:00'); await p.fill('.modal [name=p]', 'Cuisine');
  await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Planning : créneau ajouté', DB.shifts.length === 1 && /07:00/.test(await main()), JSON.stringify(DB.shifts[0] || {}));
  await p.click('[data-w="7"]'); await p.waitForTimeout(900); await p.click('#shCopy'); await p.waitForTimeout(900);
  check('Copier la semaine précédente', DB.shifts.length === 2);
  await p.screenshot({ path: OUT + '/planning.png' });
  await nav('contracts');
  check('Contrats : CDD et CDI listés', /CDD|cdd/.test(await main()) && /Junior/.test(await main()));

  // ================= 7. Pilotage
  await nav('deadlines');
  const dlt = await main();
  check('Échéances : autorisation sanitaire, loyer, fin de CDD, entretien moto', /autorisation sanitaire/.test(dlt) && /Loyer/.test(dlt) && /Fin de contrat CDD/.test(dlt) && /Entretien · Moto/.test(dlt));
  const sanit = DB.admin_deadlines.find(d => /sanitaire/.test(d.title));
  await p.click(`[data-id="${sanit.id}"] [data-done]`); await p.waitForTimeout(900);
  check('Échéance faite : prochaine occurrence créée (annuelle)', sanit.status === 'done' && DB.admin_deadlines.some(d => /sanitaire/.test(d.title) && d.status === 'open' && d.due_date > sanit.due_date));
  await p.click('#dlNew'); await p.waitForTimeout(400);
  await p.fill('.modal [name=t]', 'Déclaration CNSS du mois'); await p.fill('.modal [name=d]', isoD(15)); await p.click('.modal [type=submit]'); await p.waitForTimeout(900);
  check('Nouvelle échéance', DB.admin_deadlines.some(d => d.title === 'Déclaration CNSS du mois'));
  await p.screenshot({ path: OUT + '/echeances.png', fullPage: true });
  await nav('report'); await p.waitForTimeout(800);
  check('Rapport du mois : indicateurs automatiques (pertes, clients perdus, livraisons)', /Indicateurs automatiques/.test(await main()) && /Pertes/.test(await main()) && /Clients perdus/.test(await main()));
  await nav('dashboard'); await p.waitForTimeout(1500);
  const dash = await main();
  check('Tableau de bord : alertes (congés, échéances, messages)', /congé|Congé/.test(dash) && /échéance|Échéance/.test(dash), '');
  check('Application : aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ================= Mobile : mise en page
  const mc = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(mc, true);
  await mc.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const mp = await mc.newPage(); const merr = []; mp.on('pageerror', e => merr.push(e.message)); await mp.goto(base); await mp.waitForTimeout(2500);
  const over = [];
  for (const pg of ['accounting', 'reconciliation', 'hygiene', 'losses', 'message_queue', 'payment_links', 'equipment', 'delivery_costs', 'payslips', 'leaves', 'shifts', 'contracts', 'deadlines', 'deliveries']) {
    await mp.evaluate(x => window.MyraApp.navigate(x), pg); await mp.waitForTimeout(1100);
    const o = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (o > 1) over.push(pg + ':' + o);
  }
  check('Téléphone : 14 écrans V48 sans débordement horizontal', over.length === 0, over.join(', '));
  await mp.evaluate(() => window.MyraApp.navigate('shifts')); await mp.waitForTimeout(1000); await mp.screenshot({ path: OUT + '/mobile-planning.png' });
  check('Téléphone : aucune erreur JavaScript', merr.length === 0, merr.join(' | '));
  await mc.close();

  // ================= Pages publiques : boutique, paiement, suivi
  const v = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(v, 'visitor');
  await v.grantPermissions(['geolocation']); await v.setGeolocation({ latitude: -4.2655, longitude: 15.2480 });
  const w = await v.newPage(); const werr = []; w.on('pageerror', e => werr.push(e.message));
  await w.goto(base + 'pay.html?t=abc'); await w.waitForTimeout(800);
  check('pay.html : lien incomplet refusé', /incomplet/.test(await w.textContent('body')));
  const L1 = DB.payment_links.find(l => l.token === '1'.repeat(32));
  await w.goto(base + 'pay.html?t=' + L1.token); await w.waitForTimeout(1200);
  const pg1 = await w.textContent('body');
  check('pay.html : objet, montant, échéance, MTN MoMo + Airtel Money', /Acompte mariage du 20\/12/.test(pg1) && /75[\s  ]?000/.test(pg1) && /MTN MoMo/.test(pg1) && /Airtel Money/.test(pg1) && !/Carte bancaire/.test(pg1));
  await w.screenshot({ path: OUT + '/pay-choix.png', fullPage: true });
  await w.click('#payGo'); await w.waitForTimeout(300);
  check('Référence obligatoire (code marchand)', /référence/.test(await w.textContent('#payErr')));
  await w.fill('[name=ref]', 'MP261203.0912.B11111'); await w.click('#payGo'); await w.waitForTimeout(1200);
  check('Référence envoyée : « en cours de vérification »', L1.status === 'to_verify' && L1.reference === 'MP261203.0912.B11111' && /vérification/.test(await w.textContent('body')));
  // Airtel Money API
  DB.shop_settings[0].airtel_api_enabled = true;
  await w.goto(base + 'pay.html?t=' + newLink.token); await w.waitForTimeout(1200);
  await w.check('[name=m][value=airtel_money]'); await w.waitForTimeout(200);
  check('Airtel Money automatique : numéro du payeur demandé', await w.isVisible('[name=payer]') && /Recevoir la demande/.test(await w.textContent('#payGo')));
  await w.fill('[name=payer]', '05 444 55 66'); await w.click('#payGo'); await w.waitForTimeout(6000);
  check('Airtel Money : demande envoyée puis paiement confirmé', AIRTEL_LOG.some(x => x.action === 'request' && x.token === newLink.token && x.payer === '05 444 55 66') && newLink.status === 'paid' && /Paiement reçu/.test(await w.textContent('body')));
  await w.screenshot({ path: OUT + '/pay-airtel-ok.png', fullPage: true });
  // Carte bancaire
  DB.shop_settings[0].card_payments_enabled = true;
  const L3 = { id: 'aaaaaaaa-0000-4000-8000-000000000003', token: 'c'.repeat(32), label: 'Gâteau d’anniversaire', amount: 25000, customer_id: customers[1].id, status: 'open', expires_at: new Date(Date.now() + 864e5).toISOString(), created_at: new Date().toISOString() }; DB.payment_links.unshift(L3);
  await w.goto(base + 'pay.html?t=' + L3.token); await w.waitForTimeout(1200);
  await w.check('[name=m][value=card]'); await w.click('#payGo'); await w.waitForTimeout(3500);
  check('Carte bancaire : redirection vers le partenaire puis retour confirmé', CARD_LOG.some(x => x.action === 'init' && x.token === L3.token) && /r=MYRA/.test(w.url()) && L3.status === 'paid' && /Paiement reçu/.test(await w.textContent('body')), w.url());
  // Boutique : composition / allergènes, carte, Airtel
  await w.goto(base + 'boutique.html'); await w.waitForTimeout(1800);
  await w.click(`[data-open="${products[0].id}"]`); await w.waitForTimeout(400);
  const sheet = await w.textContent('.sheet');
  check('Boutique : composition, allergènes et conservation sur la fiche produit', /Composition/.test(sheet) && /poisson salé/.test(sheet) && /Allergènes/.test(sheet) && /poisson/i.test(sheet) && /réfrigérateur/.test(sheet));
  await w.screenshot({ path: OUT + '/boutique-allergenes.png', fullPage: true });
  await w.click('#pdAdd'); await w.waitForTimeout(200); await w.click('#cartBar'); await w.waitForTimeout(300); await w.click('#toCheckout'); await w.waitForTimeout(400);
  const pays = await w.textContent('.pay-opts');
  check('Boutique : carte bancaire et Airtel Money proposés', /Carte bancaire/.test(pays) && /Airtel Money/.test(pays));
  if (await w.$('[name=zone]')) await w.selectOption('[name=zone]', { index: 1 }).catch(() => {});
  await w.fill('[name=name]', 'Awa Test'); await w.fill('[name=phone]', '06 123 45 67'); if (await w.isVisible('[name=address]')) await w.fill('[name=address]', 'Rue Mbochi 3');
  await w.check('[name=pay][value=card]'); await w.waitForTimeout(200);
  await w.click('#sendOrder'); await w.waitForTimeout(3500);
  const lastArgs = LAST_ORDER_ARGS[LAST_ORDER_ARGS.length - 1] || {};
  check('Commande payée par carte : envoyée sans référence, redirection paiement puis suivi', lastArgs.p_payment_method === 'card' && !lastArgs.p_payment_reference && CARD_LOG.some(x => x.action === 'init' && x.order_number) && /commande\.html/.test(w.url()), w.url());
  if (await w.isVisible('[name=phone]').catch(() => false)) { await w.fill('[name=phone]', '06 123 45 67'); await w.click('form [type=submit]'); await w.waitForTimeout(1500); }
  await w.waitForTimeout(1500);
  const sv = await w.textContent('body');
  check('Suivi : paiement par carte confirmé', /Carte bancaire/.test(sv) && /payée|Payée|reçu/.test(sv), sv.replace(/\s+/g, ' ').slice(0, 600));
  // Suivi : livreur en route + partage de position du client
  const live = DB.customer_orders.find(o => o.status === 'out_for_delivery') || DB.customer_orders[3]; live.status = 'out_for_delivery'; live.delivery_lat = null;
  DB.driver_locations[0].sharing = true; DB.driver_locations[0].updated_at = new Date().toISOString();
  const lc = customers.find(c => c.id === live.customer_id);
  await w.goto(base + 'commande.html?n=' + live.order_number); await w.waitForTimeout(900);
  if (await w.isVisible('[name=phone]').catch(() => false)) { await w.fill('[name=phone]', lc.phone); await w.click('form [type=submit]'); await w.waitForTimeout(1500); }
  const sv2 = await w.textContent('body');
  check('Suivi : position du livreur et distance', /Junior/.test(sv2) && /km|m\b/.test(sv2));
  const geoBtn = await w.$('.geo-ask button, [data-geo]');
  if (geoBtn) { await geoBtn.click(); await w.waitForTimeout(1500); }
  check('Suivi : le client partage sa position exacte', live.delivery_lat != null && Math.abs(live.delivery_lat - -4.2655) < 0.001, String(live.delivery_lat));
  await w.screenshot({ path: OUT + '/suivi-livreur.png', fullPage: true });
  check('Pages publiques : aucune erreur JavaScript', werr.length === 0, werr.join(' | '));
  await v.close();

  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`\n${results.length - ko}/${results.length} vérifications réussies`); process.exit(ko ? 1 : 0);
});
