// Banc d'essai visuel : sert l'app, simule Supabase avec des données de démo, capture les écrans.
// Usage : node tests/e2e/screens.js . tests/e2e/output   (PAGES=sales,lots… pour limiter les écrans)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');
const [, , appArg, outArg, ...only] = process.argv; const appDir = path.resolve(appArg || '.'), outDir = path.resolve(outArg || 'tests/e2e/output');
fs.mkdirSync(outDir, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  let f = path.join(appDir, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(appDir) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});

// ---------- Données de démonstration ----------
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = { id: uid(1), email: 'myra@example.com', aud: 'authenticated', role: 'authenticated' };
const PROFILE = { id: USER.id, full_name: 'Myra Mabiala', role: 'owner', is_active: true, email: USER.email, phone: '+242 06 600 00 00' };
const day = d => new Date(Date.now() - d * 864e5).toISOString();
const names = ['Grâce Nkounkou', 'Prisca Mabiala', 'Jean-Didier Massamba', 'Hôtel Le Méridien Brazza', 'Christelle Ngouabi', 'Restaurant Mami Wata', 'Arsène Okemba', 'Divine Moukoko', 'Ruth Bouanga', 'Supermarché Casino Poto-Poto', 'Fabrice Loemba', 'Nadège Itoua'];
const customers = names.map((n, i) => ({ id: uid(100 + i), full_name: n, company_name: i % 3 === 0 ? 'SARL ' + n.split(' ')[0] : null, phone: '06 ' + (500 + i * 7) + ' ' + (10 + i) + ' ' + (20 + i), email: i % 2 ? n.toLowerCase().replace(/[^a-z]/g, '') + '@mail.cg' : null, address: ['Poto-Poto', 'Bacongo', 'Moungali', 'Ouenzé', 'Talangaï'][i % 5] + ', Brazzaville', created_at: day(90 - i * 5) }));
const prodNames = [['Saka-saka au poisson salé', 'Pot 500 g', 4500], ['Pondu épicé', 'Pot 500 g', 4000], ['Piment Myra extra-fort', 'Bocal 250 g', 2500], ['Moambé de poulet', 'Barquette 1 kg', 7500], ['Jus de gingembre', 'Bouteille 1 L', 2000], ['Bissap hibiscus', 'Bouteille 1 L', 1800], ['Poisson fumé mbessi', 'Sachet 300 g', 6000], ['Chikwangue artisanale', 'Lot de 5', 3000], ['Sauce arachide', 'Pot 500 g', 3500], ['Beignets (mikate)', 'Sachet de 20', 1500]];
const categories = [{ id: uid(50), name: 'Plats cuisinés', description: 'Plats traditionnels prêts à réchauffer' }, { id: uid(51), name: 'Condiments', description: 'Piments et sauces' }, { id: uid(52), name: 'Boissons', description: 'Jus naturels' }];
const products = prodNames.map(([n, u, p], i) => ({ id: uid(200 + i), name: n, unit: u, sku: 'MYR-' + String(i + 1).padStart(3, '0'), sale_price: p, stock_quantity: [42, 3, 18, 0, 65, 27, 6, 12, 33, 80][i], min_stock: 5, is_active: true, category_id: categories[i % 3].id, image_url: null, created_at: day(120 - i) }));
const statuses = ['paid', 'paid', 'partially_paid', 'confirmed', 'paid', 'draft', 'paid', 'cancelled', 'paid', 'partially_paid'];
const sales = Array.from({ length: 46 }, (_, i) => { const total = [12500, 45000, 8000, 150000, 23500, 7500, 61000, 9000, 33000, 18500][i % 10] + i * 500; const st = statuses[i % 10]; return { id: uid(300 + i), sale_number: 'VTE-2026' + String(1123 - i).padStart(4, '0') + '-' + (1000 + i), customer_id: customers[i % customers.length].id, customers: { full_name: customers[i % customers.length].full_name, company_name: customers[i % customers.length].company_name, phone: customers[i % customers.length].phone }, sale_date: day(i * 1.7), created_at: day(i * 1.7), status: st, subtotal: total, discount: 0, total, amount_paid: st === 'paid' ? total : st === 'partially_paid' ? Math.round(total / 2) : 0, notes: null }; });
const payments = sales.filter(s => s.amount_paid > 0).map((s, i) => ({ id: uid(500 + i), sale_id: s.id, amount: s.amount_paid, payment_method: ['cash', 'mtn_momo', 'airtel_money', 'bank_transfer'][i % 4], direction: 'incoming', payment_date: s.sale_date, created_at: s.sale_date, reference: 'REF' + (8000 + i) }));
const expenses = Array.from({ length: 9 }, (_, i) => ({ id: uid(600 + i), expense_number: 'DEP-' + (100 + i), expense_date: day(i * 3), created_at: day(i * 3), description: ['Achat de poisson', 'Gaz de cuisine', 'Emballages', 'Transport', 'Électricité'][i % 5], amount: [35000, 12000, 18000, 7500, 22000][i % 5], payment_method: 'cash', payee: 'Marché Total' }));
const cash_accounts = [{ id: uid(700), name: 'Caisse principale', account_type: 'cash', provider: null, opening_balance: 50000, current_balance: 412500, is_active: true, created_at: day(200) }, { id: uid(701), name: 'MTN Mobile Money', account_type: 'mobile_money', provider: 'MTN', opening_balance: 0, current_balance: 238000, is_active: true, created_at: day(200) }, { id: uid(702), name: 'Airtel Money', account_type: 'mobile_money', provider: 'Airtel', opening_balance: 0, current_balance: 91500, is_active: true, created_at: day(200) }];
const customer_orders = Array.from({ length: 8 }, (_, i) => ({ id: uid(800 + i), order_number: 'CMD-' + (2400 + i), customer_id: customers[i].id, customers: { full_name: customers[i].full_name, phone: customers[i].phone }, order_date: day(i), created_at: day(i), status: ['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled', 'pending', 'confirmed'][i], subtotal: 20000 + i * 3500, discount: 0, delivery_fee: 1500, total: 20000 + i * 3500, delivery_zone: ['Poto-Poto', 'Bacongo', 'Moungali'][i % 3], delivery_address: 'Rue ' + (10 + i), requested_delivery_at: day(-1 - i), notes: null }));
const loyalty_accounts = customers.map((c, i) => ({ customer_id: c.id, points_balance: [12, 340, 55, 610, 8, 140, 0, 220, 75, 900, 30, 5][i], lifetime_points_earned: [12, 340, 55, 610, 8, 140, 0, 220, 75, 900, 30, 5][i] }));
const promo_campaigns = [{ id: uid(900), code: 'BIENVENUE10', name: 'Bienvenue', discount_type: 'percent', discount_value: 10, min_order_amount: 5000, max_uses: 100, uses_count: 23, is_active: true, starts_at: day(30), ends_at: day(-30), created_at: day(30) }, { id: uid(901), code: 'NOEL2026', name: 'Fêtes de fin d’année', discount_type: 'fixed', discount_value: 2000, min_order_amount: 15000, max_uses: 50, uses_count: 0, is_active: false, starts_at: day(-20), ends_at: day(-50), created_at: day(2) }];
const company_settings = [{ id: uid(950), company_name: 'Les Saveurs de Myra', currency: 'XAF', currency_label: 'FCFA', phone: '+242 06 600 00 00', email: 'contact@saveursdemyra.cg', address: 'Avenue de la Paix, Poto-Poto, Brazzaville', logo_url: null, invoice_prefix: 'FAC', quote_prefix: 'DEV', sale_prefix: 'VTE', purchase_prefix: 'ACH', created_at: day(300) }];
const sale_items = sales.flatMap((s, i) => [0, 1].map(k => ({ id: uid(2000 + i * 2 + k), sale_id: s.id, product_id: products[(i + k) % 10].id, quantity: 1 + k, unit_price: products[(i + k) % 10].sale_price, discount: 0, line_total: products[(i + k) % 10].sale_price * (1 + k), products: { name: products[(i + k) % 10].name, unit: products[(i + k) % 10].unit } })));
const DB = { push_subscriptions: [], shop_settings: [{ id: true, is_open: true, open: true, headline: 'Le secret de nos marmites', intro: 'Plats et produits traditionnels faits maison à Brazzaville. Commandez en ligne, nous vous livrons.', delivery_info: 'Livraison à Brazzaville sous 24 à 48 h. Frais de livraison confirmés par téléphone.', delivery: 'Livraison à Brazzaville sous 24 à 48 h. Frais de livraison confirmés par téléphone.', min_order: 0, whatsapp: null }], customers, products, product_categories: categories, sales, payments, expenses, cash_accounts, customer_orders, loyalty_accounts, promo_campaigns, company_settings, profiles: [PROFILE], sale_items, customer_order_items: [], suppliers: [], raw_materials: [], raw_material_categories: [], product_movements: [], raw_material_movements: [], production_batches: [], recipes: [], quotes: [], purchase_orders: [], purchase_order_items: [], cash_transactions: [], loyalty_transactions: [] };


// ---------- Données V29 ----------
const nowIso = () => new Date().toISOString();
const TILELOG = []; const TILE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89eHDfwAJ3QPw5Jtk2wAAAABJRU5ErkJggg==', 'base64');
customers.forEach((c, i) => { c.price_tier = i % 4 === 3 ? 'wholesale' : 'retail'; c.credit_limit = i === 4 ? 100000 : null; c.payment_terms_days = 30; c.birth_date = i === 1 ? new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10).replace(/^\d{4}/, '1990') : null; });
products.forEach((p, i) => { p.barcode = '61300000000' + i; p.wholesale_price = Math.round(p.sale_price * 0.85); });
sales.forEach((s, i) => { s.created_by = i % 3 === 0 ? uid(2) : USER.id; });
const TEAMLOG = [], LAST_ORDER_ARGS = [], POS_LOG = [], PLAN_LOG = [], MOMO_LOG = [];
const PROFILES = [PROFILE, { id: uid(2), full_name: 'Grâce Vendeuse', role: 'sales', is_active: true }];
const lots = products.slice(0, 6).map((p, i) => ({ id: uid(3000 + i), product_id: p.id, lot_number: 'LOT-202611' + (10 + i) + '-01', production_date: day(20 - i), expiry_date: new Date(Date.now() + (i * 6 - 3) * 864e5).toISOString().slice(0, 10), quantity_initial: 50, quantity_remaining: i === 5 ? 0 : 20 - i, created_at: day(20 - i) }));
const employees = ['Mama Nzaba (cuisinière)', 'Ruth (vendeuse)', 'Junior (livreur)'].map((n, i) => ({ id: uid(4000 + i), full_name: n.split(' (')[0], job_title: n.split('(')[1].replace(')', ''), phone: '06 400 00 0' + i, monthly_salary: [120000, 90000, 80000][i], is_active: true, created_at: day(100) }));
Object.assign(DB, {
  profiles: PROFILES, product_lots: lots,
  complaints: [{ id: uid(5000), customer_id: customers[0].id, product_id: products[1].id, category: 'damaged', description: 'Pot fissuré à la livraison', resolution: 'replacement', resolution_amount: 0, status: 'open', created_at: day(2) }],
  customer_prices: [{ id: uid(5100), customer_id: customers[3].id, product_id: products[0].id, price: 3900, created_at: day(10) }],
  volume_prices: [{ id: uid(5200), product_id: products[0].id, min_quantity: 10, price: 4000, created_at: day(10) }],
  recurring_orders: [{ id: uid(5300), customer_id: customers[3].id, label: 'Livraison du lundi', frequency: 'weekly', next_date: new Date().toISOString().slice(0, 10), items: [{ product_id: products[0].id, quantity: 20 }, { product_id: products[2].id, quantity: 5 }], delivery_fee: 1500, is_active: true, created_at: day(30) }],
  payment_schedules: [{ id: uid(5400), sale_id: sales[2].id, due_date: day(-5).slice(0, 10), amount: 4500, is_paid: false, created_at: day(3) }],
  catering_events: [{ id: uid(5500), customer_id: customers[4].id, title: 'Mariage Ngouabi', event_type: 'wedding', event_date: new Date(Date.now() + 9 * 864e5).toISOString(), location: 'Salle Mafoua', guests: 150, price_per_guest: 6500, extra_fees: 50000, total_amount: 1025000, deposit_amount: 300000, deposit_paid: 150000, status: 'confirmed', menu: 'Saka-saka, poulet moambé, poisson braisé', created_at: day(15) }, { id: uid(5501), customer_id: customers[0].id, title: 'Séminaire SARL Grâce', event_type: 'corporate', event_date: new Date(Date.now() + 20 * 864e5).toISOString(), guests: 40, price_per_guest: 5000, extra_fees: 0, total_amount: 200000, deposit_amount: 50000, deposit_paid: 0, status: 'quote', created_at: day(4) }],
  gift_cards: [{ id: uid(5600), code: 'MYRA-ABC-123', initial_amount: 10000, balance: 6000, buyer_name: 'Prisca', expires_at: day(-90).slice(0, 10), status: 'active', created_at: day(20) }],
  gift_card_transactions: [], sales_targets: [{ id: uid(5700), profile_id: USER.id, month: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10), target_amount: 500000, commission_rate: 3 }],
  employees, attendance: [{ id: uid(5800), employee_id: employees[0].id, work_date: new Date().toISOString().slice(0, 10), status: 'present', check_in: '07:45' }],
  salary_advances: [{ id: uid(5900), employee_id: employees[1].id, advance_date: new Date().toISOString().slice(0, 10), amount: 15000, reason: 'Transport', created_at: nowIso() }],
  stock_locations: [{ id: uid(6000), name: 'Cuisine', kind: 'kitchen', is_active: true, created_at: day(50) }, { id: uid(6001), name: 'Boutique Poto-Poto', kind: 'shop', is_active: true, created_at: day(50) }],
  location_stock: [{ location_id: uid(6001), product_id: products[0].id, quantity: 12 }, { location_id: uid(6000), product_id: products[0].id, quantity: 20 }],
  stock_transfers: [{ id: uid(6100), from_location_id: uid(6000), to_location_id: uid(6001), product_id: products[0].id, quantity: 12, created_at: day(1) }],
  inventory_sessions: [], inventory_lines: [],
  recurring_expenses: [{ id: uid(6200), label: 'Loyer de la cuisine', amount: 150000, day_of_month: 1, payment_method: 'cash', payee: 'Propriétaire', is_active: true, created_at: day(60) }, { id: uid(6201), label: 'Électricité (E2C)', amount: 35000, day_of_month: 28, payment_method: 'mtn_momo', is_active: true, created_at: day(60) }],
  expense_budgets: [{ id: uid(6300), month: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10), amount: 400000 }],
  message_campaigns: []
});
customers[2].referred_by = customers[0].id; customers[5].referred_by = customers[0].id; customers[7].referred_by = customers[3].id;
sales.forEach((x, i) => { x.location_id = i % 3 === 0 ? uid(6001) : i % 3 === 1 ? uid(6000) : null; });
products.forEach((p, i) => { p.cost_price = i < 6 ? Math.round(p.sale_price * 0.55) : null; });
customers.forEach((c, i) => { c.created_at = i < 3 ? new Date().toISOString() : c.created_at; });
const TOK = 'a'.repeat(64);
Object.assign(DB, {
  customer_portal_links: [{ id: uid(7000), customer_id: customers[0].id, token: TOK, expires_at: new Date(Date.now() + 300 * 864e5).toISOString(), revoked: false, last_seen_at: day(1), created_at: day(10) }],
  order_reviews: [{ id: uid(7100), sale_id: sales[1].id, customer_id: sales[1].customer_id, token: 'b'.repeat(64), rating: 5, comment: 'Délicieux, livraison rapide !', requested_at: day(4), submitted_at: day(3) }, { id: uid(7101), sale_id: sales[4].id, customer_id: sales[4].customer_id, token: 'c'.repeat(64), rating: null, requested_at: day(2) }],
  referral_rewards: [], business_goals: [{ id: uid(7200), month: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10), sales_target: 900000, new_customers_target: 5 }],
  product_ratings: [{ product_id: products[0].id, name: products[0].name, average: 4.7, reviews: 6 }, { product_id: products[2].id, name: products[2].name, average: 3.5, reviews: 2 }]
});
const NOTIFS = [['orders', '🛒 Nouvelle commande en ligne', 'Awa Test · 6 000 FCFA · Bacongo\n2 × Saka-saka', './#/commandes', 0.1], ['sales', '✅ Nouvelle vente', 'VTE-20261126-1042 · Grâce Mabiala · 12 500 FCFA', './#/sales', 3], ['payments', '💰 Paiement reçu', '5 000 FCFA · Client · VTE-20261120-1003 · MTN MoMo', './#/sales', 26], ['reviews', '⭐ Nouvel avis : 5/5', 'Prisca : « Délicieux, livraison rapide ! »', './#/reviews', 30], ['stock', '⚠️ Stock bas', 'Piment Myra extra-fort : 2 bocal restant(s) (seuil 5)', './#/products', 50], ['orders', '📦 Nouvelle commande', 'Divine Moukoko · 46 000 FCFA · Bacongo', './#/commandes', 75]];
DB.promo_campaigns = (DB.promo_campaigns || []).concat([{ id: uid(8100), name: 'Fête des saveurs', code: 'FETE10', description: '10 % de remise sur toute la boutique pour les fêtes.', discount_type: 'percent', discount_value: 10, min_order_amount: 5000, uses_count: 0, max_uses: null, starts_at: null, ends_at: new Date(Date.now() + 3 * 864e5 + 5 * 3600e3).toISOString(), is_active: true, show_on_shop: true }, { id: uid(8101), name: 'Client fidèle', code: 'VIP2000', description: null, discount_type: 'fixed', discount_value: 2000, min_order_amount: 0, uses_count: 0, max_uses: null, starts_at: null, ends_at: null, is_active: true, show_on_shop: false }]);
DB.app_notifications = NOTIFS.map(([kind, title, body, url, h], i) => ({ id: uid(8000 + i), kind, title, body, url, tag: kind + i, actor: null, created_at: new Date(Date.now() - h * 3600e3).toISOString() }));
DB.app_notification_reads = [{ notification_id: uid(8003), user_id: USER.id, read_at: day(1) }, { notification_id: uid(8005), user_id: USER.id, read_at: day(2) }];
DB.order_reviews.push({ id: uid(7102), sale_id: sales[6].id, customer_id: sales[6].customer_id || customers[1].id, token: 'f'.repeat(64), rating: null, requested_at: day(6), submitted_at: null, reminder_count: 0 });
DB.order_reviews[0].rating_product = 5; DB.order_reviews[0].rating_delivery = 4; DB.order_reviews[0].rating_service = 5;
DB.product_reviews = [
  { id: uid(7300), product_id: products[0].id, customer_id: customers[2].id, author_name: 'Prisca Mabiala', phone_digits: '066000003', verified: true, rating: 5, rating_product: 5, rating_shop: 5, rating_service: 4, rating_delivery: 5, rating_after_sales: null, comment: 'La meilleure marinade de Brazzaville !', status: 'published', reply: null, created_at: day(1) },
  { id: uid(7301), product_id: products[0].id, customer_id: null, author_name: 'Paul Ndinga', phone_digits: '055551111', verified: false, rating: 2, rating_product: 3, rating_shop: 3, rating_service: 2, rating_delivery: 1, rating_after_sales: 2, comment: 'Bon produit mais livraison très en retard.', status: 'published', reply: null, created_at: day(3) }];
const credit = () => customers.map(c => { const mine = sales.filter(s => s.customer_id === c.id && ['confirmed', 'partially_paid'].includes(s.status)); return { customer_id: c.id, full_name: c.full_name, phone: c.phone, credit_limit: c.credit_limit, payment_terms_days: c.payment_terms_days, outstanding: mine.reduce((n, s) => n + s.total - s.amount_paid, 0), oldest_unpaid_at: mine.map(s => s.sale_date).sort()[0] || null, unpaid_sales: mine.length }; });
const REQLOG = [];
function cmp(rv, op, val) {
  if (op === 'is') return val === 'null' ? rv == null : val === 'true' ? rv === true : rv === false;
  if (op === 'in') { const set = val.replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/"/g, '')); return set.includes(String(rv)); }
  const n = typeof rv === 'number' && !isNaN(+val); const a = n ? rv : String(rv ?? ''), b = n ? +val : val;
  return op === 'eq' ? String(rv) === val : op === 'neq' ? String(rv) !== val : op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : op === 'lte' ? a <= b : true;
}
function filterRows(rows, u) {
  for (const [k, v] of u.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'or', 'on_conflict', 'columns'].includes(k)) continue;
    const m = /^(not\.)?(eq|neq|gt|gte|lt|lte|in|is)\.(.*)$/.exec(v); if (!m) continue;
    const [, neg, op, val] = m;
    rows = rows.filter(r => { const rv = k.includes('.') ? k.split('.').reduce((o, p) => o?.[p], r) : r[k]; const ok = cmp(rv, op, val); return neg ? !ok : ok; });
  }
  return rows;
}
function tableRows(table, u) {
  if (process.env.NO_V29 && ['product_lots','complaints','customer_prices','volume_prices','recurring_orders','payment_schedules','catering_events','gift_cards','gift_card_transactions','sales_targets','employees','attendance','salary_advances','stock_locations','location_stock','stock_transfers','inventory_sessions','inventory_lines','recurring_expenses','expense_budgets','message_campaigns','customer_credit'].includes(table)) return null;
  if (table === 'customer_credit') return credit();
  let rows = DB[table]; if (!rows) return null; rows = rows.slice();
  const sel = u.searchParams.get('select') || '';
  if (table === 'sale_items' && /sales!inner/.test(sel)) rows = rows.map(r => ({ ...r, sales: sales.find(s => s.id === r.sale_id) })).filter(r => r.sales);
  if (table === 'app_notifications' && /app_notification_reads\(/.test(sel)) rows = rows.map(r => ({ ...r, app_notification_reads: DB.app_notification_reads.filter(x => x.notification_id === r.id && x.user_id === USER.id).map(x => ({ read_at: x.read_at })) }));
  if (['payment_links', 'customer_messages'].includes(table) && /customers\(/.test(sel)) rows = rows.map(r => ({ ...r, customers: customers.find(c => c.id === r.customer_id) || null }));
  if (table === 'customer_orders' && /customers\(/.test(sel)) rows = rows.map(r => ({ ...r, customers: customers.find(c => c.id === r.customer_id) }));
  return rows;
}
function query(table, u, single, method = 'GET', body = null, prefer = '') {
  REQLOG.push(method + ' ' + table);
  let rows = tableRows(table, u);
  if (rows == null) return { status: 404, body: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } };
  if (method === 'POST') {
    const DEF = { customer_portal_links: { token: 'd'.repeat(64), revoked: false, expires_at: new Date(Date.now() + 365 * 864e5).toISOString() }, order_reviews: { token: 'e'.repeat(64) }, inventory_sessions: { status: 'open' }, lot_recalls: { status: 'open' }, admin_deadlines: { status: 'open', recurrence: 'none', remind_days: 7 }, equipment: { is_active: true }, gift_cards: { status: 'active' }, recurring_orders: { is_active: true }, complaints: { status: 'open' } };
    const list = (Array.isArray(body) ? body : [body]).map(r => ({ id: r.id || require('crypto').randomUUID(), created_at: nowIso(), ...(DEF[table] || {}), ...r }));
    if (table === 'temperature_logs') list.forEach(r => { const e = (DB.equipment || []).find(x => x.id === r.equipment_id); r.taken_at = r.taken_at || nowIso(); r.is_ok = !e || ((e.temp_min == null || r.reading >= e.temp_min) && (e.temp_max == null || r.reading <= e.temp_max)); });
    if (table === 'bank_statement_lines') { const dup = list.find(r => DB.bank_statement_lines.some(x => x.cash_account_id === r.cash_account_id && x.line_date === r.line_date && Number(x.amount) === Number(r.amount) && (x.reference || '') === (r.reference || ''))); if (dup) return { status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint "bank_statement_lines_unique_idx"' } }; list.forEach(r => { r.status = r.status || 'unmatched'; }); }
    const conflict = (u.searchParams.get('on_conflict') || (/merge-duplicates/.test(prefer) ? (table === 'monthly_reports' ? 'month' : 'id') : '')).split(',').filter(Boolean);
    const out = list.map(r => { const ex = conflict.length && DB[table].find(x => conflict.every(k => String(x[k]) === String(r[k]))); if (ex) { Object.assign(ex, r, { id: ex.id }); return ex; } DB[table].push(r); return r; });
    return { status: 201, body: single ? out[0] : out };
  }
  { const ord = (u.searchParams.get('order') || '').split(',').filter(Boolean).map(o => o.split('.')[0]); const sample = (DB[table] || [])[0];
    const bad = sample && ord.find(c => !(c in sample) && !['created_at'].includes(c)); if (method === 'GET' && bad) return { status: 400, body: { code: '42703', message: `column ${table}.${bad} does not exist` } }; }
  rows = filterRows(rows, u);
  if (method === 'PATCH') { rows.forEach(r => Object.assign(DB[table].find(x => x === r || x.id === r.id) || r, body)); return { status: 200, body: single ? rows[0] : rows }; }
  if (method === 'DELETE') { DB[table] = DB[table].filter(x => !rows.some(r => r.id === x.id)); return { status: 200, body: [] }; }
  if (table === 'sales' && single && rows[0]) rows[0] = { ...rows[0], customers: customers.find(c => c.id === rows[0].customer_id), sale_items: sale_items.filter(x => x.sale_id === rows[0].id) };
  const off = +u.searchParams.get('offset') || 0, lim = u.searchParams.get('limit');
  if (lim) rows = rows.slice(off, off + +lim);
  return { status: 200, body: single ? (rows[0] || null) : rows };
}
/* V39 : droits, caisse, zones, coffrets, paniers, journal */
const ALLP = ['dashboard','sync_center','sales','commandes','customers','marketing','deliveries','products','product_categories','bundles','costing','finances','cash_closing','daily_summary','shop','delivery_zones','carts','reviews','notifications','profile','settings','display'];
Object.assign(DB, {
  role_permissions: [['manager', ALLP, true, true, 30], ['sales', ['dashboard','sync_center','sales','commandes','customers','deliveries','products','cash_closing','carts','notifications','profile','settings','display'], false, false, 10], ['stock_manager', ['dashboard','products','bundles','costing','notifications','profile','display'], false, true, 0], ['accountant', ['dashboard','finances','cash_closing','daily_summary','costing','notifications','profile','display'], false, true, 0], ['employee', ['dashboard','sales','deliveries','cash_closing','notifications','profile','display'], false, false, 5], ['driver', ['deliveries','notifications','profile','display'], false, false, 0]].map(([role, pages, can_delete, see_costs, max_discount_pct]) => ({ role, pages, can_delete, see_costs, max_discount_pct }))
    .flatMap(r => [r, ...({ manager: ['site_manager'], sales: ['cashier'], employee: ['cook', 'agent'] }[r.role] || []).map(role => ({ ...r, role, pages: [...r.pages] }))]), // V66 : rôles métiers
  cash_closings: [], delivery_zones: [], product_bundle_items: [], shop_carts: [],
  audit_logs: [
    { id: 'al1', created_at: new Date(Date.now() - 36e5).toISOString(), user_id: uid(2), user_name: 'Grâce Vendeuse', action: 'update', table_name: 'products', record_id: null, summary: 'Saka-saka', details: { sale_price: { avant: 4500, 'après': 5000 } } },
    { id: 'al2', created_at: new Date(Date.now() - 72e5).toISOString(), user_id: USER.id, user_name: 'Myra Mabiala', action: 'delete', table_name: 'sales', record_id: null, summary: 'VTE-20261120-1003', details: { total: 9000 } },
    { id: 'al3', created_at: new Date(Date.now() - 9e6).toISOString(), user_id: uid(2), user_name: 'Grâce Vendeuse', action: 'insert', table_name: 'payments', record_id: null, summary: '9 000 FCFA', details: { amount: 9000, payment_method: 'cash' } }]
});
DB.recurring_orders = DB.recurring_orders || [];
/* V41 : trésorerie, retours, sauvegardes, partage */
if (!DB.expense_categories) DB.expense_categories = [['Matières premières', true], ['Emballages', true], ['Loyer & charges', false], ['Transport', false], ['Salaires', false]].map(([name, s], i) => ({ id: 'ec' + i, name, is_stock_purchase: s, sort_order: i }));
Object.assign(DB, { sale_returns: [], shared_documents: [], backups: [{ id: 'bk1', created_at: new Date(Date.now() - 6 * 36e5).toISOString(), kind: 'auto', size_bytes: 245000, counts: { sales: sales.length, customers: customers.length, products: products.length } }] });
DB.cash_transactions = (DB.cash_transactions || []);
if (!DB.cash_accounts.some(a => a.provider === 'MTN')) DB.cash_accounts.push({ id: uid(710), name: 'MTN MoMo', account_type: 'mobile_money', provider: 'MTN', opening_balance: 0, current_balance: 0, is_active: true, created_at: day(1) });
const acct = m => DB.cash_accounts.find(a => a.is_active && (m === 'mtn_momo' ? a.provider === 'MTN' : a.account_type === 'cash')) || DB.cash_accounts[0];
const postTx = (acc, dir, amount, type, label) => { const id = require('crypto').randomUUID(); acc.current_balance = Number(acc.current_balance) + (dir === 'in' ? amount : -amount); DB.cash_transactions.unshift({ id, cash_account_id: acc.id, transaction_date: nowIso(), direction: dir, amount, source_type: type, source_id: id, description: label, created_at: nowIso() }); return id; };
/* V48 : hygiène, équipements, messages auto, liens de paiement, GPS, RH (paie, congés, planning, contrats), échéances, comptabilité */
const isoD = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
Object.assign(products[0], { ingredients: 'Feuilles de manioc, poisson salé, huile de palme, oignon, ail, piment', allergens: 'poisson', storage_instructions: 'Au réfrigérateur entre 0 et 4 °C, 5 jours après ouverture.', shelf_life_days: 30 });
Object.assign(products[3], { ingredients: 'Poulet, sauce graine de palme, arachide, céleri', allergens: 'arachide, céleri', shelf_life_days: 4 });
Object.assign(company_settings[0], { tax_id: 'M2026110000123X', rccm: 'CG-BZV-01-2026-B12-00345', vat_registered: false, vat_rate: 18, vat_extra_rate: 5, legal_mentions: null });
sales.filter(s => ['confirmed', 'partially_paid', 'paid'].includes(s.status)).forEach((s, i) => { s.invoice_number = 'FAC-2026-' + String(i + 1).padStart(5, '0'); });
customer_orders.forEach((o, i) => { if (i % 2 === 1) Object.assign(o, { delivery_lat: -4.2634 + i * 0.004, delivery_lng: 15.2429 + i * 0.003, delivery_geo_at: day(0) }); });
const EQ = [
  { id: uid(9000), name: 'Réfrigérateur cuisine', kind: 'fridge', identifier: 'LG-GN-B422', location: 'Cuisine', check_temperature: true, temp_min: 0, temp_max: 4, purchase_date: '2025-03-01', purchase_cost: 450000, maintenance_every_days: 180, next_maintenance: isoD(20), odometer: null, is_active: true, notes: null, created_at: day(300) },
  { id: uid(9001), name: 'Congélateur coffre', kind: 'freezer', identifier: null, location: 'Réserve', check_temperature: true, temp_min: -25, temp_max: -18, purchase_date: '2025-06-10', purchase_cost: 320000, maintenance_every_days: 365, next_maintenance: isoD(90), odometer: null, is_active: true, notes: null, created_at: day(250) },
  { id: uid(9002), name: 'Moto de livraison', kind: 'vehicle', identifier: 'BZ-4521-KL', location: null, check_temperature: false, temp_min: null, temp_max: null, purchase_date: '2025-09-01', purchase_cost: 850000, maintenance_every_days: 60, next_maintenance: isoD(3), odometer: 12450, is_active: true, notes: null, created_at: day(200) },
  { id: uid(9003), name: 'Four mixte', kind: 'kitchen', identifier: null, location: 'Cuisine', check_temperature: false, temp_min: null, temp_max: null, purchase_date: null, purchase_cost: null, maintenance_every_days: 365, next_maintenance: isoD(200), odometer: null, is_active: true, notes: null, created_at: day(200) }];
const CLEAN = [['Plans de travail', 'Cuisine', 'daily'], ['Sols de la cuisine', 'Cuisine', 'daily'], ['Ustensiles et marmites', 'Plonge', 'daily'], ['Poubelles', 'Cuisine', 'daily'], ['Réfrigérateurs (intérieur)', 'Froid', 'weekly'], ['Hotte et filtres', 'Cuisine', 'weekly'], ['Congélateur (dégivrage)', 'Froid', 'monthly']]
  .map(([name, zone, frequency], i) => ({ id: uid(9100 + i), name, zone, frequency, instructions: null, is_active: true, sort_order: i, created_at: day(30) }));
Object.assign(DB, {
  equipment: EQ,
  equipment_events: [{ id: uid(9200), equipment_id: EQ[2].id, kind: 'fuel', event_date: isoD(-2), cost: 8000, odometer: 12450, description: 'Plein d’essence', create_expense: true, expense_id: null, created_at: day(2) },
    { id: uid(9201), equipment_id: EQ[2].id, kind: 'maintenance', event_date: isoD(-40), cost: 25000, odometer: 11200, description: 'Vidange + plaquettes', create_expense: true, expense_id: null, created_at: day(40) }],
  temperature_logs: [{ id: uid(9300), equipment_id: EQ[0].id, reading: 3.2, taken_at: new Date(Date.now() - 2 * 36e5).toISOString(), is_ok: true, corrective_action: null, created_at: day(0) },
    { id: uid(9301), equipment_id: EQ[1].id, reading: -15, taken_at: day(1), is_ok: false, corrective_action: 'Porte mal fermée, joint vérifié', created_at: day(1) }],
  cleaning_tasks: CLEAN, cleaning_logs: [{ id: uid(9400), task_id: CLEAN[0].id, done_on: isoD(0), done_at: new Date().toISOString(), note: null, created_at: new Date().toISOString() }],
  lot_recalls: [], lot_recall_contacts: [],
  message_settings: [{ id: true, mode: 'manual', channel: 'whatsapp', site_url: 'https://lessaveursdemyra.vercel.app', enabled: { order_confirmed: true, order_ready: true, out_for_delivery: true, delivered: true, birthday: true, inactive: true, receipt: false }, inactive_days: 45, birthday_discount: 10, birthday_valid_days: 14, templates: {}, updated_at: day(3) }],
  customer_messages: [{ id: uid(9500), customer_id: customers[0].id, phone: customers[0].phone, kind: 'order_confirmed', body: 'Bonjour Grâce ! Votre commande CMD-2401 (12 500 FCFA) est confirmée. Suivez-la ici : https://lessaveursdemyra.vercel.app/suivi.html?n=CMD-2401', related_type: 'order', related_id: customer_orders[1].id, status: 'pending', created_at: new Date(Date.now() - 36e5).toISOString() },
    { id: uid(9501), customer_id: customers[1].id, phone: customers[1].phone, kind: 'birthday', body: 'Joyeux anniversaire Prisca ! 🎉 Les saveurs de Myra vous offrent -10 % avec le code ANNIV-PRISCA, valable 14 jours.', related_type: 'customer', related_id: customers[1].id, status: 'pending', created_at: new Date(Date.now() - 2 * 36e5).toISOString() },
    { id: uid(9502), customer_id: customers[2].id, phone: customers[2].phone, kind: 'delivered', body: 'Merci Jean-Didier pour votre commande CMD-2402 ! Votre avis compte beaucoup pour nous.', related_type: 'order', related_id: customer_orders[2].id, status: 'sent', channel: 'whatsapp', sent_at: day(1), created_at: day(1) }],
  payment_links: [{ id: uid(9600), token: '1'.repeat(32), label: 'Acompte mariage du 20/12', amount: 75000, customer_id: customers[3].id, phone: customers[3].phone, sale_id: null, order_id: null, status: 'open', expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), created_at: day(2) },
    { id: uid(9601), token: '2'.repeat(32), label: 'Commande CMD-2403', amount: 18500, customer_id: customers[4].id, phone: customers[4].phone, sale_id: null, order_id: customer_orders[3].id, status: 'to_verify', method: 'mtn_momo', reference: 'MP261201.1234.A56789', payer: '06 555 12 34', expires_at: new Date(Date.now() + 3 * 864e5).toISOString(), created_at: day(1) },
    { id: uid(9602), token: '3'.repeat(32), label: 'Plateau traiteur', amount: 45000, customer_id: customers[5].id, phone: customers[5].phone, sale_id: null, order_id: null, status: 'paid', method: 'airtel_money', paid_at: day(3), expires_at: day(-4), created_at: day(5) }],
  driver_locations: [], driver_location_points: [],
  hr_settings: [{ id: true, cnss_employee_rate: 4, cnss_employer_rate: 20.285, cnss_ceiling: 1200000, its_brackets: [], working_days_per_month: 26, leave_days_per_year: 26, validated: false, updated_at: day(1) }],
  payslips: [],
  leave_requests: [{ id: uid(9700), employee_id: employees[1].id, kind: 'paid', start_date: isoD(10), end_date: isoD(14), days: 5, reason: 'Mariage d’un proche', status: 'pending', created_at: day(1) }],
  shifts: [], employee_contracts: [{ id: uid(9800), employee_id: employees[2].id, kind: 'cdd', start_date: isoD(-160), end_date: isoD(20), trial_end: null, salary: 80000, document_url: null, notes: 'CDD 6 mois', created_at: day(160) },
    { id: uid(9801), employee_id: employees[0].id, kind: 'cdi', start_date: isoD(-400), end_date: null, trial_end: null, salary: 120000, document_url: null, notes: null, created_at: day(400) }],
  admin_deadlines: [{ id: uid(9900), title: 'Renouvellement de l’autorisation sanitaire', category: 'sanitary', due_date: isoD(5), amount: 50000, recurrence: 'yearly', remind_days: 15, status: 'open', notes: null, created_at: day(20) },
    { id: uid(9901), title: 'Loyer de la cuisine', category: 'rent', due_date: isoD(12), amount: 150000, recurrence: 'monthly', remind_days: 5, status: 'open', notes: null, created_at: day(60) },
    { id: uid(9902), title: 'Assurance de la moto', category: 'insurance', due_date: isoD(45), amount: 60000, recurrence: 'yearly', remind_days: 15, status: 'open', notes: null, created_at: day(60) }],
  monthly_reports: [],
  accounting_accounts: [['101', 'Capital'], ['244', 'Matériel et mobilier'], ['401', 'Fournisseurs'], ['411', 'Clients'], ['421', 'Personnel, rémunérations dues'], ['431', 'CNSS'], ['4431', 'TVA facturée'], ['4452', 'TVA récupérable'], ['447', 'État, impôts retenus (ITS)'], ['521', 'Banques'], ['552', 'Mobile Money'], ['571', 'Caisse'], ['601', 'Achats de marchandises'], ['602', 'Achats de matières premières'], ['605', 'Autres achats'], ['622', 'Locations'], ['618', 'Transports'], ['661', 'Rémunérations du personnel'], ['664', 'Charges sociales'], ['702', 'Ventes de produits finis'], ['706', 'Services vendus']].map(([code, name]) => ({ code, name, is_active: true })),
  accounting_entries: [], bank_statement_lines: [], invoice_counters: []
});
DB.cash_accounts.forEach(a => { a.ledger_code = a.account_type === 'cash' ? '571' : a.account_type === 'mobile_money' ? '552' : '521'; });
DB.product_movements.push({ id: uid(9950), product_id: products[1].id, movement_type: 'out', quantity: 2, unit_cost: 2200, loss_reason: 'expired', notes: 'DLC dépassée', created_at: day(1) }, { id: uid(9951), product_id: products[4].id, movement_type: 'out', quantity: 1, unit_cost: 1100, loss_reason: 'damaged', notes: 'Bouteille cassée', created_at: day(2) });
const NOTIFY_LOG = [], CARD_LOG = [], AIRTEL_LOG = [], PAYREF = {};
const v48sum = (arr, f) => arr.reduce((n, x) => n + Number(f(x) || 0), 0);
function v48journal(from, to) {
  const ok = d => (!from || d >= from) && (!to || d <= to); const rows = [];
  sales.filter(s => ['confirmed', 'partially_paid', 'paid'].includes(s.status)).forEach(s => { const d = String(s.sale_date).slice(0, 10); if (!ok(d)) return;
    rows.push({ entry_date: d, journal: 'VT', piece: s.invoice_number || s.sale_number, account: '411', label: 'Vente ' + s.sale_number, debit: s.total, credit: 0, source: 'sale' }, { entry_date: d, journal: 'VT', piece: s.invoice_number || s.sale_number, account: '702', label: 'Vente ' + s.sale_number, debit: 0, credit: s.total, source: 'sale' }); });
  payments.forEach(p => { const d = String(p.payment_date).slice(0, 10); if (!ok(d)) return; const acc = p.payment_method === 'cash' ? '571' : p.payment_method === 'bank_transfer' ? '521' : '552';
    rows.push({ entry_date: d, journal: acc === '571' ? 'CA' : 'BQ', piece: p.reference, account: acc, label: 'Encaissement client', debit: p.amount, credit: 0, source: 'payment' }, { entry_date: d, journal: acc === '571' ? 'CA' : 'BQ', piece: p.reference, account: '411', label: 'Encaissement client', debit: 0, credit: p.amount, source: 'payment' }); });
  expenses.forEach(e => { const d = String(e.expense_date).slice(0, 10); if (!ok(d)) return;
    rows.push({ entry_date: d, journal: 'CA', piece: e.expense_number, account: '605', label: e.description, debit: e.amount, credit: 0, source: 'expense' }, { entry_date: d, journal: 'CA', piece: e.expense_number, account: '571', label: e.description, debit: 0, credit: e.amount, source: 'expense' }); });
  return rows.sort((a, b) => a.entry_date.localeCompare(b.entry_date));
}
function v48payslip(e, month) {
  const adv = v48sum((DB.salary_advances || []).filter(a => a.employee_id === e.id && String(a.advance_date).slice(0, 7) === month.slice(0, 7)), a => a.amount);
  const gross = Number(e.monthly_salary || 0), cnss = Math.round(Math.min(gross, 1200000) * 0.04), employer = Math.round(Math.min(gross, 1200000) * 0.20285);
  return { employee_id: e.id, month, base_salary: gross, worked_days: 26, absent_days: 0, leave_days: 0, absence_deduction: 0, bonuses: 0, overtime: 0, gross, cnss_employee: cnss, its: 0, advances: adv, other_deductions: 0, net: gross - cnss - adv, employer_charges: employer, status: 'draft' };
}
/* V56 : suivi GPS (mêmes règles que supabase/myra_v56_suivi_gps.sql, simplifiées) */
const V56 = { role: () => PROFILE.role };
const hav = (a, b, c, d) => { const R = 6371000, r = x => x * Math.PI / 180; const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
function v56rpc(args) {
  return {
    push_driver_position: () => {
      if (args.p_lat < -6 || args.p_lat > 5 || args.p_lng < 10 || args.p_lng > 20) return { error: 'Position hors du Congo.' };
      if (args.p_accuracy != null && args.p_accuracy > 1500) return { saved: false, reason: 'imprecise' };
      const ex = DB.driver_locations.find(x => x.profile_id === USER.id);
      const row = { profile_id: USER.id, lat: args.p_lat, lng: args.p_lng, accuracy: args.p_accuracy ?? null, speed: args.p_speed ?? null, heading: args.p_heading ?? null, sharing: true, updated_at: nowIso() };
      if (ex) Object.assign(ex, row); else DB.driver_locations.push(row);
      DB.driver_location_points.push({ profile_id: USER.id, lat: args.p_lat, lng: args.p_lng, recorded_at: nowIso() });
      return { saved: true, at: nowIso(), en_route: DB.customer_orders.filter(o => o.driver_id === USER.id && o.status === 'out_for_delivery').length };
    },
    get_live_map: () => {
      if (!['owner', 'admin', 'manager', 'sales'].includes(V56.role())) return { error: 'Accès refusé.' };
      const all = [...DB.profiles, ...PROFILES].filter((x, i, a) => a.findIndex(y => y.id === x.id) === i);
      const drivers = all.filter(p => p.is_active !== false && (p.role === 'driver' || DB.driver_locations.some(d => d.profile_id === p.id))).map(p => { const d = DB.driver_locations.find(x => x.profile_id === p.id) || {};
        const live = !!d.sharing && Date.now() - new Date(d.updated_at) < 20 * 60000;
        return { id: p.id, name: p.full_name, role: p.role, phone: p.phone || null, lat: d.lat ?? null, lng: d.lng ?? null, accuracy: d.accuracy ?? null, speed: d.speed ?? null, heading: d.heading ?? null, sharing: !!d.sharing, updated_at: d.updated_at || null, live,
          en_route: DB.customer_orders.filter(o => o.driver_id === p.id && o.status === 'out_for_delivery').length,
          trail: args.p_trail_minutes > 0 ? DB.driver_location_points.filter(t => t.profile_id === p.id && Date.now() - new Date(t.recorded_at) < args.p_trail_minutes * 60000).map(t => [t.lat, t.lng, Math.floor(new Date(t.recorded_at) / 1000)]) : [] }; });
      const sh = DB.shop_settings[0];
      return { now: nowIso(), shop: sh.shop_lat != null ? { lat: sh.shop_lat, lng: sh.shop_lng, address: sh.pickup_address || 'Poto-Poto, Brazzaville' } : null, drivers,
        orders: DB.customer_orders.filter(o => (o.fulfillment || 'delivery') === 'delivery' && ['confirmed', 'processing', 'ready', 'out_for_delivery'].includes(o.status)).map(o => { const c = customers.find(x => x.id === o.customer_id) || {};
          return { id: o.id, number: o.order_number, status: o.status, customer: c.full_name, phone: c.phone, address: o.delivery_address || null, zone: o.delivery_zone || null, lat: o.delivery_lat ?? null, lng: o.delivery_lng ?? null, driver_id: o.driver_id || null, requested: o.requested_delivery_at || null, out_at: o.out_for_delivery_at || null }; }) };
    },
    get_public_tracking: () => {
      const o = DB.customer_orders.find(x => x.order_number === String(args.p_number || '').trim().toUpperCase()); const c = o && customers.find(x => x.id === o.customer_id);
      if (!o || !c || String(c.phone).replace(/\D/g, '').slice(-8) !== String(args.p_phone).replace(/\D/g, '').slice(-8)) return { error: 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.' };
      const f = o.fulfillment || 'delivery'; const d = DB.driver_locations.find(x => x.profile_id === o.driver_id) || DB.driver_locations[0];
      const live = o.status === 'out_for_delivery' && f === 'delivery' && d && d.sharing && Date.now() - new Date(d.updated_at) < 20 * 60000;
      const dist = live && o.delivery_lat != null ? hav(d.lat, d.lng, o.delivery_lat, o.delivery_lng) : null; const sh = DB.shop_settings[0];
      return { number: o.order_number, status: o.status, fulfillment: f, now: nowIso(), out_at: o.out_for_delivery_at || null,
        destination: f === 'delivery' && o.delivery_lat != null ? { lat: o.delivery_lat, lng: o.delivery_lng } : null,
        shop: f === 'pickup' && sh.shop_lat != null ? { lat: sh.shop_lat, lng: sh.shop_lng } : null,
        driver: live ? { lat: d.lat, lng: d.lng, accuracy: d.accuracy ?? null, heading: d.heading ?? null, speed: d.speed ?? null, updated_at: d.updated_at, age_s: Math.max(0, Math.floor((Date.now() - new Date(d.updated_at)) / 1000)), name: 'Junior', distance_m: dist, eta_min: dist != null ? Math.max(1, Math.ceil(dist * 1.35 / 5 / 60)) : null } : null,
        poll_after: o.status === 'out_for_delivery' ? 10 : ['delivered', 'cancelled', 'converted'].includes(o.status) ? 0 : 60 };
    }
  };
}
function v48rpc(args) {
  return {
    declare_loss: () => { const p = products.find(x => x.id === args.p_product); if (!p) return { error: 'Produit introuvable.' }; if (p.stock_quantity < args.p_quantity) return { error: `Stock insuffisant : ${p.stock_quantity} disponible(s).` };
      p.stock_quantity -= args.p_quantity; const l = lots.find(x => x.id === args.p_lot); if (l) l.quantity_remaining = Math.max(0, l.quantity_remaining - args.p_quantity);
      const id = require('crypto').randomUUID(); DB.product_movements.unshift({ id, product_id: p.id, movement_type: 'adjustment_out', quantity: args.p_quantity, unit_cost: p.cost_price || 0, loss_reason: args.p_reason, notes: args.p_note, created_at: nowIso() }); return { id, value: Math.round(args.p_quantity * (p.cost_price || 0)), stock: p.stock_quantity }; },
    get_lot_customers: () => { const l = lots.find(x => x.id === args.p_lot); if (!l) return { error: 'Lot introuvable.' };
      const rc = DB.lot_recalls.filter(r => r.lot_id === l.id).map(r => r.id);
      return { lot: l, product: products.find(p => p.id === l.product_id)?.name, from: l.production_date, to: null, customers: customers.slice(0, 3).map((c, i) => ({ id: c.id, name: c.full_name, phone: c.phone, quantity: 3 - i, last: day(i + 1), contacted: DB.lot_recall_contacts.some(x => rc.includes(x.recall_id) && x.customer_id === c.id) })) }; },
    mark_customer_message: () => { const m = DB.customer_messages.find(x => x.id === args.p_id); if (m) Object.assign(m, { status: args.p_status, sent_at: nowIso() }); return null; },
    queue_customer_message: () => { const c = customers.find(x => x.id === args.p_customer); const id = require('crypto').randomUUID(); DB.customer_messages.unshift({ id, customer_id: c?.id, phone: args.p_phone || c?.phone, kind: args.p_kind || 'custom', body: args.p_text, status: 'pending', created_at: nowIso() }); return id; },
    create_payment_link: () => { if (!args.p_label || String(args.p_label).trim().length < 2) return { error: 'Indiquez l’objet du paiement.' };
      const s = args.p_sale && sales.find(x => x.id === args.p_sale), o = args.p_order && DB.customer_orders.find(x => x.id === args.p_order);
      const amount = args.p_amount || (s ? s.total - s.amount_paid : o ? o.total : 0); if (!(amount > 0)) return { error: 'Montant invalide.' };
      const customer_id = args.p_customer || s?.customer_id || o?.customer_id || null; const c = customers.find(x => x.id === customer_id);
      const l = { id: require('crypto').randomUUID(), token: require('crypto').randomBytes(16).toString('hex'), label: args.p_label, amount, customer_id, phone: args.p_phone || c?.phone || null, sale_id: s?.id || null, order_id: o?.id || null, status: 'open', expires_at: new Date(Date.now() + (args.p_days || 7) * 864e5).toISOString(), created_at: nowIso() };
      DB.payment_links.unshift(l); return { id: l.id, token: l.token, amount: l.amount, phone: l.phone, customer_id: l.customer_id }; },
    get_payment_link: () => { const l = DB.payment_links.find(x => x.token === args.p_token); if (!l) return { error: 'Lien de paiement introuvable.' }; const sh = DB.shop_settings[0];
      return { label: l.label, amount: l.amount, status: l.status === 'open' && new Date(l.expires_at) < new Date() ? 'expired' : l.status, expires_at: l.expires_at, paid_at: l.paid_at || null, method: l.method || null, customer: (customers.find(c => c.id === l.customer_id)?.full_name || '').split(' ')[0],
        reference: sales.find(s => s.id === l.sale_id)?.sale_number || DB.customer_orders.find(o => o.id === l.order_id)?.order_number || null, company: { name: 'Les Saveurs de Myra', phone: '+242 06 600 00 00' },
        momo: { code: sh.momo_code || '245950', name: sh.momo_name || 'LES SAVEURS DE MYRA', number: null, api: !!sh.momo_api_enabled }, airtel: { code: sh.airtel_code || '068172', api: !!sh.airtel_api_enabled }, card: !!sh.card_payments_enabled, whatsapp: '242066000000' }; },
    submit_payment_link_reference: () => { const l = DB.payment_links.find(x => x.token === args.p_token); if (!l) return { error: 'Lien de paiement introuvable.' }; if (l.status === 'paid') return { status: 'paid' };
      Object.assign(l, { status: 'to_verify', method: args.p_method, reference: args.p_reference, payer: args.p_payer }); return { status: 'to_verify' }; },
    settle_payment_link: () => { const l = DB.payment_links.find(x => x.id === args.p_link); if (!l) return { error: 'Lien introuvable.' }; Object.assign(l, { status: 'paid', method: args.p_method, paid_at: nowIso() });
      if (l.order_id) { const o = DB.customer_orders.find(x => x.id === l.order_id); if (o) o.payment_status = 'paid'; } return { status: 'paid' }; },
    get_public_payment_options: () => ({ momo_api: !!DB.shop_settings[0].momo_api_enabled, airtel_api: !!DB.shop_settings[0].airtel_api_enabled, card: !!DB.shop_settings[0].card_payments_enabled }),
    set_order_location: () => { const o = DB.customer_orders.find(x => x.order_number === String(args.p_number || '').toUpperCase()); if (!o) return { error: 'Commande introuvable.' }; Object.assign(o, { delivery_lat: args.p_lat, delivery_lng: args.p_lng, delivery_geo_at: nowIso() }); return true; },
    update_driver_location: () => { const ex = DB.driver_locations.find(x => x.profile_id === USER.id); const row = { profile_id: USER.id, lat: args.p_lat, lng: args.p_lng, accuracy: args.p_accuracy, sharing: args.p_sharing !== false, updated_at: nowIso() }; if (ex) Object.assign(ex, row); else DB.driver_locations.push(row); return null; },
    get_delivery_costs: () => { const n = 42, fees = 52500, exp = 18000, eqp = v48sum(DB.equipment_events, e => e.cost), staff = 80000; return { deliveries: n, fees, transport_expenses: exp, vehicle_costs: eqp, driver_salaries: staff, total_cost: exp + eqp + staff, cost_per_delivery: Math.round((exp + eqp + staff) / n), fee_per_delivery: Math.round(fees / n), margin: null, fees_paid_to_drivers: true,
      by_vehicle: EQ.filter(e => e.kind === 'vehicle').map(e => ({ name: e.name, fuel: v48sum(DB.equipment_events.filter(x => x.equipment_id === e.id && x.kind === 'fuel'), x => x.cost), other: v48sum(DB.equipment_events.filter(x => x.equipment_id === e.id && x.kind !== 'fuel'), x => x.cost), odometer: e.odometer })) }; },
    generate_payslips: () => { let n = 0; employees.filter(e => e.is_active).forEach(e => { const ex = DB.payslips.find(p => p.employee_id === e.id && p.month === args.p_month); if (ex && ex.status !== 'draft') return; const p = v48payslip(e, args.p_month);
      if (ex) Object.assign(ex, p); else DB.payslips.push({ id: require('crypto').randomUUID(), created_at: nowIso(), ...p }); n++; }); return n; },
    update_payslip: () => { const p = DB.payslips.find(x => x.id === args.p_id); if (!p) return { error: 'Bulletin introuvable.' }; if (p.status !== 'draft') return { error: 'Bulletin déjà validé.' };
      Object.assign(p, { bonuses: +args.p_bonuses || 0, overtime: +args.p_overtime || 0, other_deductions: +args.p_other || 0, note: args.p_note }); p.gross = p.base_salary + p.bonuses + p.overtime; p.cnss_employee = Math.round(Math.min(p.gross, 1200000) * 0.04); p.net = p.gross - p.cnss_employee - p.its - p.advances - p.other_deductions; return null; },
    set_payslips_status: () => { const list = DB.payslips.filter(p => p.month === args.p_month && (!args.p_ids || args.p_ids.includes(p.id))); list.forEach(p => { p.status = args.p_status; if (args.p_status === 'paid') p.paid_at = nowIso(); }); return list.length; },
    request_leave: () => { if (args.p_end < args.p_start) return { error: 'Dates invalides.' }; const id = require('crypto').randomUUID(); DB.leave_requests.unshift({ id, employee_id: args.p_employee, kind: args.p_kind, start_date: args.p_start, end_date: args.p_end, days: Math.round((new Date(args.p_end) - new Date(args.p_start)) / 864e5) + 1, reason: args.p_reason, status: 'pending', created_at: nowIso() }); return id; },
    decide_leave: () => { const l = DB.leave_requests.find(x => x.id === args.p_id); if (!l) return { error: 'Demande introuvable.' }; Object.assign(l, { status: args.p_approve ? 'approved' : 'refused', decided_at: nowIso(), decision_note: args.p_note }); return null; },
    copy_week_shifts: () => { const dd = (new Date(args.p_to_monday) - new Date(args.p_from_monday)) / 864e5; const src = DB.shifts.filter(s => s.shift_date >= args.p_from_monday && s.shift_date < isoFrom(args.p_from_monday, 7));
      src.forEach(s => DB.shifts.push({ ...s, id: require('crypto').randomUUID(), shift_date: isoFrom(s.shift_date, dd) })); return src.length; },
    complete_deadline: () => { const d = DB.admin_deadlines.find(x => x.id === args.p_id); if (!d) return { error: 'Échéance introuvable.' }; Object.assign(d, { status: 'done', done_at: nowIso() });
      if (d.recurrence !== 'none') { const nx = new Date(d.due_date + 'T12:00'); nx.setMonth(nx.getMonth() + ({ monthly: 1, quarterly: 3, yearly: 12 }[d.recurrence])); const id = require('crypto').randomUUID(); DB.admin_deadlines.push({ ...d, id, status: 'open', done_at: null, due_date: nx.toISOString().slice(0, 10), created_at: nowIso() }); return id; } return null; },
    get_upcoming_deadlines: () => { const to = isoD(args.p_days || 60); return [
      ...DB.admin_deadlines.filter(d => d.status === 'open' && d.due_date <= to).map(d => ({ source: 'deadline', id: d.id, title: d.title, category: d.category, due: d.due_date, amount: d.amount, recurrence: d.recurrence })),
      ...DB.employee_contracts.filter(c => c.end_date && c.end_date <= to).map(c => ({ source: 'contract', id: c.id, title: 'Fin de contrat ' + c.kind.toUpperCase() + ' · ' + employees.find(e => e.id === c.employee_id)?.full_name, category: 'contract', due: c.end_date })),
      ...EQ.filter(e => e.is_active && e.next_maintenance && e.next_maintenance <= to).map(e => ({ source: 'equipment', id: e.id, title: 'Entretien · ' + e.name, category: e.kind === 'vehicle' ? 'vehicle' : 'other', due: e.next_maintenance }))].sort((a, b) => a.due.localeCompare(b.due)); },
    get_monthly_report: () => ({ month: args.p_month, revenue: 1250000, previous_revenue: 1100000, sales_count: 86, average_basket: 14535, cogs: 610000, gross_margin: 640000, expenses: 310000, net_result: 300600, cash_flow: 280000, losses: 5500, returns: 0,
      losses_by_reason: { expired: 4400, damaged: 1100 }, top_products: [{ name: products[0].name, qty: 120, revenue: 540000 }, { name: products[3].name, qty: 40, revenue: 300000 }], new_customers: 9, lost_customers: 2, deliveries: 42, delivery_fees: 52500, web_orders: 18, treasury: 1450000 }),
    get_accounting_journal: () => v48journal(args.p_from, args.p_to),
    get_trial_balance: () => { const m = {}; v48journal(args.p_from, args.p_to).forEach(r => { m[r.account] = m[r.account] || { account: r.account, debit: 0, credit: 0 }; m[r.account].debit += r.debit; m[r.account].credit += r.credit; }); return Object.values(m); },
    get_vat_summary: () => { const j = v48journal(args.p_from, args.p_to); const s = (a, f) => v48sum(j.filter(r => a.includes(r.account)), f); return { collected: s(['4431'], r => r.credit - r.debit), deductible: s(['4452'], r => r.debit - r.credit), due: 0, sales_ht: s(['702', '706'], r => r.credit - r.debit) }; },
    auto_match_statement: () => { let n = 0; DB.bank_statement_lines.filter(l => l.cash_account_id === args.p_account && l.status === 'unmatched').forEach(l => {
        const t = DB.cash_transactions.find(x => x.cash_account_id === args.p_account && Number(x.amount) === Math.abs(l.amount) && x.direction === (l.amount > 0 ? 'in' : 'out') && !DB.bank_statement_lines.some(o => o.matched_transaction_id === x.id));
        if (t) { Object.assign(l, { status: 'matched', matched_transaction_id: t.id, matched_at: nowIso() }); n++; } }); return n; },
    match_statement_line: () => { const l = DB.bank_statement_lines.find(x => x.id === args.p_line); if (!l) return { error: 'Ligne introuvable.' }; Object.assign(l, args.p_ignore ? { status: 'ignored' } : args.p_transaction ? { status: 'matched', matched_transaction_id: args.p_transaction } : { status: 'unmatched', matched_transaction_id: null }); return null; }
  };
}
const isoFrom = (d, n) => { const x = new Date(String(d).slice(0, 10) + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
function rpc(name, args) {
  REQLOG.push('RPC ' + name);
  const R = {
    generate_due_recurring_orders: () => 1, get_team_members: () => PROFILES,
    get_team_accounts: () => DB.profiles.map(p => ({ last_sign_in_at: null, created_at: '2026-11-01T08:00:00Z', avatar_url: null, phone: null, ...p })),
    set_team_member: () => { if (args.p_user === USER.id) return { error: 'Vous ne pouvez pas modifier vos propres droits.' }; const t = DB.profiles.find(x => x.id === args.p_user); if (!t) return { error: 'Membre introuvable.' }; Object.assign(t, { role: args.p_role, is_active: args.p_active }); return { id: t.id, role: t.role, is_active: t.is_active }; },
    redeem_gift_card: () => { const g = DB.gift_cards.find(x => x.code === String(args.p_code).toUpperCase()); if (!g || g.balance < args.p_amount) return { error: 'Solde insuffisant' }; g.balance -= args.p_amount; return g.balance; },
    transfer_stock: () => require('crypto').randomUUID(), apply_inventory: () => DB.inventory_lines.length, resolve_price: () => 4000,
    get_customer_portal: () => args.p_token === TOK ? { company: { name: 'Les Saveurs de Myra', phone: '06 600 00 00', address: 'Poto-Poto, Brazzaville', currency: 'FCFA' }, customer: { name: customers[0].full_name }, points: 340, outstanding: 23500, sales: sales.filter(x => x.customer_id === customers[0].id && x.status !== 'draft').slice(0, 4).map(x => ({ number: x.sale_number, date: x.sale_date, status: x.status, total: x.total, paid: x.amount_paid, discount: 0, shipping: x.shipping_fee || 0, items: sale_items.filter(i => i.sale_id === x.id).map(i => ({ name: i.products.name, unit: i.products.unit, quantity: i.quantity, price: i.unit_price, total: i.line_total })) })) } : { error: 'Lien invalide ou expiré' },
    get_review_request: () => { const r = DB.order_reviews.find(x => x.token === args.p_token); return r ? { company: 'Les Saveurs de Myra', customer: 'Grâce', reference: 'VTE-20261120-1003', items: ['Saka-saka au poisson salé', 'Bissap hibiscus'], submitted: !!r.submitted_at, rating: r.rating } : { error: 'Lien invalide' }; },
    submit_review: () => { const r = DB.order_reviews.find(x => x.token === args.p_token && !x.submitted_at); if (!r) return { error: 'Ce lien a déjà été utilisé' }; const d = args.p_details || {}; const vals = ['product', 'shop', 'service', 'delivery', 'after_sales'].map(k => d[k]).filter(Boolean); r.rating = args.p_rating || Math.round(vals.reduce((n, v) => n + v, 0) / vals.length); ['product', 'shop', 'service', 'delivery', 'after_sales'].forEach(k => { r['rating_' + k] = d[k] || null; }); r.comment = args.p_comment; r.submitted_at = nowIso(); return true; },
    get_product_reviews: () => { const pr = (DB.product_reviews || []).filter(x => x.product_id === args.p_product_id && x.status !== 'hidden'); const rs = pr.map(x => x.rating); const avg = a => a.length ? Math.round(a.reduce((n, v) => n + v, 0) / a.length * 10) / 10 : null; const crit = k => avg(pr.map(x => x['rating_' + k]).filter(Boolean)); return { summary: { rating: avg(rs), count: rs.length, product: crit('product'), shop: crit('shop'), service: crit('service'), delivery: crit('delivery'), after_sales: crit('after_sales'), stars: Object.fromEntries([1, 2, 3, 4, 5].map(n => [n, rs.filter(v => v === n).length])) }, reviews: pr.map(x => ({ author: x.author_name.split(' ')[0], rating: x.rating, shop: x.rating_shop, service: x.rating_service, delivery: x.rating_delivery, after_sales: x.rating_after_sales, comment: x.comment, created_at: x.created_at, verified: x.verified, reply: x.reply })) }; },
    submit_product_review: () => { const d = args.p_details || {}; if (!d.product) return { error: 'Notez au moins le produit.' }; const vals = ['product', 'shop', 'service', 'delivery', 'after_sales'].map(k => d[k]).filter(Boolean); const row = { id: require('crypto').randomUUID(), product_id: args.p_product_id, author_name: args.p_name, phone_digits: String(args.p_phone).replace(/\D/g, ''), verified: customers.some(c => String(c.phone || '').replace(/\D/g, '').slice(-8) === String(args.p_phone).replace(/\D/g, '').slice(-8)), rating: Math.round(vals.reduce((n, v) => n + v, 0) / vals.length), comment: args.p_comment, status: 'published', created_at: nowIso() }; ['product', 'shop', 'service', 'delivery', 'after_sales'].forEach(k => { row['rating_' + k] = d[k] || null; }); (DB.product_reviews = DB.product_reviews || []).push(row); return { id: row.id, verified: row.verified, rating: row.rating }; },
    get_public_catalog: () => ({ shop: DB.shop_settings[0], company: { name: 'Les Saveurs de Myra', phone: '06 600 00 00', email: 'contact@saveursdemyra.cg', address: 'Poto-Poto, Brazzaville', currency: 'FCFA' }, categories: categories.filter(c => products.some(p => p.category_id === c.id && p.is_active !== false)).map(c => ({ id: c.id, name: c.name, description: c.description, image: '/tests/e2e/fixtures/p' + products.findIndex(p => p.category_id === c.id) + '.png', count: products.filter(p => p.category_id === c.id).length })), products: products.filter(p => p.is_active !== false && p.sale_price > 0).map((p, i) => ({ id: p.id, name: p.name, description: p.description || null, unit: p.unit, price: p.sale_price, image: DB.shop_settings[0].noImages ? null : (p.images?.[0] || '/tests/e2e/fixtures/p' + i + '.png'), images: DB.shop_settings[0].noImages ? [] : (p.images || ['/tests/e2e/fixtures/p' + i + '.png']), category_id: p.category_id, available: p.stock_quantity > 0, is_new: i === 2, rating: p.name.startsWith('Saka') ? 4.8 : null, reviews: p.name.startsWith('Saka') ? 12 : 0, bundle: p.is_bundle ? (DB.product_bundle_items || []).filter(b => b.bundle_id === p.id).map(b => ({ name: products.find(x => x.id === b.component_id)?.name, quantity: b.quantity })) : null, value: p.is_bundle ? (DB.product_bundle_items || []).filter(b => b.bundle_id === p.id).reduce((n, b) => n + products.find(x => x.id === b.component_id).sale_price * b.quantity, 0) : null })), zones: (DB.delivery_zones || []).filter(z => z.is_active !== false).map(z => ({ name: z.name, fee: z.fee, delay: z.delay, color: z.color, areas: z.neighborhoods || [] })), popular: [products[0].id, products[4].id, products[2].id, products[1].id], promos: DB.promo_campaigns.filter(x => x.show_on_shop && x.is_active).map(x => ({ name: x.name, code: x.code, description: x.description, type: x.discount_type, value: x.discount_value, min_order: x.min_order_amount, ends_at: x.ends_at })) }),
    check_public_promo: () => { const pr = DB.promo_campaigns.find(x => x.code === String(args.p_code || '').trim().toUpperCase() && x.is_active); if (!pr) return { error: 'Code promo invalide ou expiré.' }; if (args.p_subtotal < pr.min_order_amount) return { error: 'Ce code est valable dès ' + pr.min_order_amount + ' FCFA d’achat.' }; return { code: pr.code, name: pr.name, discount: pr.discount_type === 'percent' ? Math.round(args.p_subtotal * pr.discount_value / 100) : Math.min(args.p_subtotal, pr.discount_value) }; },
    get_public_order: () => { const o = DB.customer_orders.find(x => x.order_number === String(args.p_number || '').trim().toUpperCase()); const c = o && customers.find(x => x.id === o.customer_id); if (!o || !c || String(c.phone).replace(/\D/g, '').slice(-8) !== String(args.p_phone).replace(/\D/g, '').slice(-8)) return { error: 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.' }; return { number: o.order_number, status: o.status, created_at: o.created_at || o.order_date, updated_at: o.updated_at || o.created_at, order_date: o.order_date, requested_delivery_at: o.requested_delivery_at, delivery_zone: o.delivery_zone, delivery_address: o.delivery_address, fulfillment: o.fulfillment || 'delivery', pickup_address: o.fulfillment === 'pickup' ? 'Poto-Poto, Brazzaville' : null, customer: (c.full_name || '').split(' ')[0], subtotal: o.subtotal, discount: o.discount, delivery_fee: o.delivery_fee, total: o.total, items: DB.customer_order_items.filter(i => i.order_id === o.id).map(i => ({ name: i.product_name, unit: i.unit, quantity: i.quantity, price: i.unit_price, total: i.line_total })), company: { name: 'Les Saveurs de Myra', phone: '06 600 00 00', currency: 'FCFA' }, whatsapp: null }; },
    place_public_order: () => {
      if (DB.shop_settings[0].open === false) return { error: 'La boutique est momentanément fermée. Contactez-nous sur WhatsApp.' };
      const phone = String(args.p_phone || '').replace(/\D/g, ''); if ((args.p_name || '').trim().length < 2) return { error: 'Indiquez votre nom.' }; if (phone.length < 8) return { error: 'Numéro de téléphone invalide.' };
      if (!Array.isArray(args.p_items) || !args.p_items.length) return { error: 'Votre panier est vide.' };
      let c = customers.find(x => String(x.phone || '').replace(/\D/g, '') === phone); if (!c) { c = { id: require('crypto').randomUUID(), full_name: args.p_name, phone: args.p_phone, address: args.p_address }; customers.push(c); }
      const id = require('crypto').randomUUID(), number = 'WEB-20261124-' + id.slice(0, 6).toUpperCase(); let sub = 0;
      for (const it of args.p_items) { const p = products.find(x => x.id === it.product_id); if (!p) return { error: 'Un produit de votre panier n’est plus disponible. Actualisez la page.' }; sub += p.sale_price * it.quantity; DB.customer_order_items.push({ id: require('crypto').randomUUID(), order_id: id, product_id: p.id, product_name: p.name, unit: p.unit, quantity: it.quantity, unit_price: p.sale_price, line_total: p.sale_price * it.quantity }); }
      const nrm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’\-_.]/g, ' ').replace(/\s+/g, ' ').trim();
      const pickup = args.p_fulfillment === 'pickup'; let zoneName = args.p_zone || null, todo = false;
      if (!pickup && String(args.p_address || '').trim().length < 3) return { error: 'Indiquez votre adresse de livraison.' };
      let fee = 0; const zones = (DB.delivery_zones || []).filter(z => z.is_active !== false);
      if (pickup) zoneName = 'Retrait sur place';
      else if (zones.length) { const z = zones.find(x => nrm(x.name) === nrm(args.p_zone) || (x.neighborhoods || []).some(a => nrm(a) === nrm(args.p_zone)));
        if (z) { const a = (z.neighborhoods || []).find(n => nrm(n) === nrm(args.p_zone)); zoneName = a ? a + ' · ' + z.name : z.name; fee = z.fee; }
        else if (/^autre/i.test(args.p_zone || '')) todo = true; else return { error: 'Choisissez votre quartier de livraison.' }; }
      if (DB.shop_settings[0].free_delivery_from && sub >= DB.shop_settings[0].free_delivery_from) fee = 0;
      const pay = args.p_payment_method || 'cash_on_delivery'; if (pay === 'card' && !DB.shop_settings[0].card_payments_enabled) return { error: 'Le paiement par carte n’est pas disponible.' }; if (!['cash_on_delivery', 'card'].includes(pay) && String(args.p_payment_reference || '').length < 4) return { error: 'Indiquez la référence (ID de transaction) reçue par SMS après le paiement.' };
      let disc = 0; if (args.p_promo_code) { const pr = DB.promo_campaigns.find(x => x.code === args.p_promo_code); if (!pr) return { error: 'Code promo invalide ou expiré.' }; disc = pr.discount_type === 'percent' ? Math.round(sub * pr.discount_value / 100) : Math.min(sub, pr.discount_value); pr.uses_count = (pr.uses_count || 0) + 1; }
      DB.customer_orders.unshift({ id, order_number: number, customer_id: c.id, customers: { full_name: c.full_name, phone: c.phone }, order_date: nowIso(), delivery_address: args.p_address || null, delivery_zone: zoneName, fulfillment: pickup ? 'pickup' : 'delivery', requested_delivery_at: args.p_delivery_date, delivery_fee: fee, discount: disc, subtotal: sub, total: sub - disc, status: 'draft', source: 'web', payment_method: pay, payment_reference: args.p_payment_reference || null, payer_phone: args.p_payer_phone || null, payment_status: ['cash_on_delivery', 'card'].includes(pay) ? 'unpaid' : 'to_verify', customer_whatsapp: String(args.p_whatsapp || args.p_phone).replace(/\D/g, ''), notes: 'Commande passée sur la boutique en ligne par ' + args.p_name + (args.p_notes ? '\n' + args.p_notes : ''), created_at: nowIso() });
      if (args.p_subscription) (DB.recurring_orders = DB.recurring_orders || []).push({ id: require('crypto').randomUUID(), customer_id: c.id, label: 'Abonnement boutique · ' + args.p_name, frequency: args.p_subscription, next_date: '2026-12-24', items: args.p_items, delivery_zone: args.p_zone, is_active: false, created_at: nowIso() });
      const cart = (DB.shop_carts || []).find(x => x.token === args.p_cart_token); if (cart) cart.status = 'converted';
      LAST_ORDER_ARGS.push(args);
      return { order_number: number, subtotal: sub, discount: disc, delivery_fee: fee, total: sub - disc, delivery_to_driver: fee > 0, lines: args.p_items.length, payment_method: pay, payment_status: ['cash_on_delivery', 'card'].includes(pay) ? 'unpaid' : 'to_verify', subscription: !!args.p_subscription, fulfillment: pickup ? 'pickup' : 'delivery', zone: zoneName, fee_to_confirm: todo };
    },
    save_push_subscription: () => { const ex = DB.push_subscriptions.find(x => x.endpoint === args.p_endpoint); if (ex) { Object.assign(ex, { device: args.p_device, p256dh: args.p_p256dh, auth: args.p_auth }); return ex.id; } const r = { id: require('crypto').randomUUID(), user_id: USER.id, endpoint: args.p_endpoint, p256dh: args.p_p256dh, auth: args.p_auth, device: args.p_device, prefs: args.p_prefs || { orders: true, sales: true, payments: true, reviews: true, stock: true }, created_at: nowIso(), last_success_at: null }; DB.push_subscriptions.push(r); return r.id; },
    mark_all_notifications_read: () => { let n = 0; DB.app_notifications.forEach(x => { if (!DB.app_notification_reads.some(r => r.notification_id === x.id)) { DB.app_notification_reads.push({ notification_id: x.id, user_id: USER.id, read_at: nowIso() }); n++; } }); return n; },
    confirm_sale: () => null, register_sale_payment: () => { (DB._salePays = DB._salePays || []).push({ sale_id: args.p_sale_id, amount: args.p_amount }); return { amount: args.p_amount }; },
    get_my_permissions: () => { const me = DB.profiles.find(x => x.id === USER.id) || PROFILE; if (['owner', 'admin'].includes(me.role)) return { role: me.role, all: true, can_delete: true, see_costs: true, max_discount_pct: 100 }; const r = (DB.role_permissions || []).find(x => x.role === me.role) || { pages: [] }; return { role: me.role, all: false, pages: r.pages, can_delete: !!r.can_delete, see_costs: !!r.see_costs, max_discount_pct: r.max_discount_pct || 0 }; },
    set_role_permissions: () => { const r = DB.role_permissions.find(x => x.role === args.p_role); if (!r) return { error: 'Rôle non modifiable.' }; Object.assign(r, { pages: args.p_pages, can_delete: args.p_can_delete, see_costs: args.p_see_costs, max_discount_pct: args.p_max_discount }); return null; },
    update_team_profile: () => null,
    get_cash_expected: () => ({ date: args.p_date, methods: { cash: 45000, mtn_momo: 12000 }, sales_count: 6, delivery_cash: 0, closing: (DB.cash_closings || []).find(x => x.closing_date === args.p_date && x.user_id === USER.id) || null }),
    close_cash: () => { const c = args.p_counted; const ct = Object.values(c).reduce((n, v) => n + v, 0); const row = { id: require('crypto').randomUUID(), closing_date: args.p_date, user_id: USER.id, expected: { cash: 45000, mtn_momo: 12000 }, counted: c, expected_total: 57000, counted_total: ct, difference: ct - 57000, sales_count: 6, notes: args.p_notes || null, status: 'submitted', created_at: nowIso() }; DB.cash_closings = (DB.cash_closings || []).filter(x => !(x.closing_date === row.closing_date && x.user_id === USER.id)); DB.cash_closings.push(row); return row; },
    validate_cash_closing: () => { const c = DB.cash_closings.find(x => x.id === args.p_id); if (!c || c.user_id === USER.id) return { error: 'Clôture introuvable (vous ne pouvez pas valider votre propre caisse).' }; c.status = 'validated'; return null; },
    get_daily_summary: () => ({ date: args.p_date, revenue: 87500, sales_count: 9, cash_in: 64000, by_method: { cash: 52000, mtn_momo: 12000 }, by_seller: [{ name: 'Myra Mabiala', count: 6, total: 61500 }, { name: 'Grâce Vendeuse', count: 3, total: 26000 }], top_products: [{ name: products[0].name, quantity: 7 }], orders_new: 4, orders_web: 2, to_deliver_tomorrow: 3, to_deliver_late: 1, payments_to_verify: 1, out_of_stock: [products[3].name], low_stock: [], unpaid_total: 18000, unpaid_count: 2, expenses: 5000, cash_closings: [{ name: 'Grâce Vendeuse', counted: 26000, difference: -500, status: 'submitted' }], carts_open: 1 }),
    get_deliveries: () => DB.customer_orders.filter(o => ['confirmed', 'processing', 'ready', 'out_for_delivery', 'delivered'].includes(o.status) && (args.p_scope === 'all' || o.driver_id === USER.id)).slice(0, 20).map(o => { const c = customers.find(x => x.id === o.customer_id) || {}; return { id: o.id, order_number: o.order_number, status: o.status, total: o.total, delivery_fee: o.delivery_fee || 0, address: o.delivery_address || 'Rue Mbochi', zone: o.delivery_zone, customer: c.full_name, phone: c.phone, whatsapp: o.customer_whatsapp, payment_method: o.payment_method, payment_status: o.payment_status || 'unpaid', to_collect: o.payment_status === 'paid' ? 0 : o.total, driver_id: o.driver_id || null, cash_collected: o.cash_collected, delivered_at: o.delivered_at, proof: o.delivery_proof_url, items: '2 × Saka-saka' }; }),
    assign_driver: () => { const o = DB.customer_orders.find(x => x.id === args.p_order); o.driver_id = args.p_driver; return null; },
    update_delivery: () => { const o = DB.customer_orders.find(x => x.id === args.p_order); if (args.p_proof && !/^deliveries\/[0-9a-f-]{36}\//.test(args.p_proof)) return { error: 'Photo invalide.' }; if (args.p_cash != null && Number(args.p_cash) > Number(o.total) + 0.5) return { error: 'Montant trop élevé : saisissez seulement le prix des produits. Les frais de livraison reviennent au livreur.' }; if (args.p_action === 'start') o.status = 'out_for_delivery'; if (args.p_action === 'delivered') Object.assign(o, { status: 'delivered', cash_collected: args.p_cash, delivery_proof_url: args.p_proof, delivered_at: nowIso() }); if (args.p_action === 'failed') Object.assign(o, { status: 'ready', delivery_note: args.p_note }); return { status: o.status }; },
    verify_order_payment: () => { const o = DB.customer_orders.find(x => x.id === args.p_order); o.payment_status = args.p_ok ? 'paid' : 'refused'; return null; },
    get_product_costing: () => products.filter(p => p.is_active !== false).map((p, i) => ({ id: p.id, name: p.name, unit: p.unit, sale_price: p.sale_price, cost_price: p.cost_price || Math.round(p.sale_price * 0.45), is_bundle: !!p.is_bundle, material_cost: i === 0 ? 1200 : null, recipe_lines: i === 0 ? 3 : 0, missing_costs: 0, bundle_cost: null, packaging_cost: p.packaging_cost || 0, labour_cost: p.labour_cost || 0, target_margin_pct: p.target_margin_pct || 40, sold_30d: 10 - i, revenue_30d: (10 - i) * p.sale_price })),
    assemble_bundle: () => { const b = products.find(x => x.id === args.p_bundle); b.stock_quantity = (b.stock_quantity || 0) + args.p_qty; return { bundle: b.name, assembled: args.p_qty, stock: b.stock_quantity }; },
    save_shop_cart: () => { DB.shop_carts = DB.shop_carts || []; const ex = DB.shop_carts.find(x => x.token === args.p_token); const row = { token: args.p_token, customer_name: args.p_name, phone: String(args.p_phone).replace(/\D/g, ''), items: args.p_items.map(i => ({ ...i, name: products.find(p => p.id === i.product_id)?.name, price: products.find(p => p.id === i.product_id)?.sale_price })), total: args.p_items.reduce((n, i) => n + products.find(p => p.id === i.product_id).sale_price * i.quantity, 0), status: 'open', updated_at: nowIso() }; if (ex) Object.assign(ex, row); else DB.shop_carts.push({ id: require('crypto').randomUUID(), reminded_count: 0, created_at: nowIso(), ...row }); return null; },
    mark_cart_reminded: () => { const c = DB.shop_carts.find(x => x.id === args.p_id); if (args.p_dismiss) c.status = 'dismissed'; else c.reminded_count++; return null; },
    cash_movement: () => { const a = DB.cash_accounts.find(x => x.id === args.p_account); if (!a) return { error: 'Compte introuvable ou inactif.' }; if (args.p_kind === 'transfer') { const b = DB.cash_accounts.find(x => x.id === args.p_to_account); if (!b || b === a) return { error: 'Choisissez un autre compte de destination.' }; postTx(a, 'out', args.p_amount, 'transfer', 'Transfert vers ' + b.name); return postTx(b, 'in', args.p_amount, 'transfer', 'Transfert depuis ' + a.name); } return postTx(a, args.p_kind === 'contribution' ? 'in' : 'out', args.p_amount, args.p_kind, (args.p_kind === 'contribution' ? 'Apport' : 'Retrait') + (args.p_note ? ' : ' + args.p_note : '')); },
    cancel_cash_movement: () => { const t = DB.cash_transactions.filter(x => x.source_id === args.p_source); t.forEach(x => { const a = DB.cash_accounts.find(c => c.id === x.cash_account_id); a.current_balance -= x.direction === 'in' ? x.amount : -x.amount; }); DB.cash_transactions = DB.cash_transactions.filter(x => x.source_id !== args.p_source); return null; },
    reconcile_cash_account: () => { const a = DB.cash_accounts.find(x => x.id === args.p_account); const d = args.p_actual - Number(a.current_balance); if (d) postTx(a, d > 0 ? 'in' : 'out', Math.abs(d), 'adjustment', 'Rapprochement'); return { account: a.name, expected: a.current_balance - d, actual: args.p_actual, difference: d }; },
    get_profit_report: () => ({ start: '2026-06-01', cost_method: 'cogs', months: ['2026-09', '2026-10', '2026-11'].map((m, i) => ({ month: m, revenue: 300000 + i * 50000, sales_count: 40 + i * 5, returns: i === 2 ? 2500 : 0, cogs: 120000 + i * 20000, expenses: { 'Loyer & charges': 50000, 'Communication & marketing': 4000 + i * 1000 }, stock_purchases: 20000 })), top_products: [{ name: products[0].name, quantity: 60, revenue: 270000, profit: 150000 }] }),
    pos_checkout: () => { let sub = 0; const id = require('crypto').randomUUID(); for (const it of args.p_items) { const p = products.find(x => x.id === it.product_id); if (p.stock_quantity < it.quantity) return { error: 'Stock insuffisant pour ' + p.name }; p.stock_quantity -= it.quantity; sub += p.sale_price * it.quantity; sale_items.push({ id: require('crypto').randomUUID(), sale_id: id, product_id: p.id, quantity: it.quantity, unit_price: p.sale_price, line_total: p.sale_price * it.quantity }); }
      if (args.p_method === 'credit' && !args.p_customer) return { error: 'Choisissez le client pour une vente à crédit.' };
      const total = sub - (args.p_discount || 0); const paid = args.p_method === 'credit' ? 0 : Math.min(total, args.p_received ?? total); const num = 'VTE-20261128-' + id.slice(0, 6).toUpperCase(); const token = id.replace(/-/g, '');
      sales.unshift({ id, sale_number: num, customer_id: args.p_customer, sale_date: nowIso(), status: paid >= total ? 'paid' : paid > 0 ? 'partially_paid' : 'confirmed', subtotal: sub, discount: args.p_discount || 0, total, amount_paid: paid, receipt_token: token, notes: 'Caisse rapide', created_by: USER.id, created_at: nowIso() });
      if (paid) postTx(acct(args.p_method), 'in', paid, 'payment', 'Encaissement de la vente ' + num); POS_LOG.push(args);
      return { id, sale_number: num, subtotal: sub, discount: args.p_discount || 0, total, paid, change: Math.max(0, (args.p_received || 0) - total), remaining: total - paid, receipt_token: token }; },
    get_public_receipt: () => { const s = sales.find(x => x.receipt_token === args.p_token); if (!s) return { error: 'Reçu introuvable.' }; return { number: s.sale_number, date: s.sale_date, status: s.status, subtotal: s.subtotal, discount: s.discount, total: s.total, paid: s.amount_paid, remaining: s.total - s.amount_paid, shipping: s.shipping_fee || 0, customer: 'Awa', items: sale_items.filter(i => i.sale_id === s.id).map(i => ({ name: products.find(p => p.id === i.product_id)?.name, quantity: i.quantity, price: i.unit_price, total: i.line_total })), payments: s.amount_paid ? [{ date: s.sale_date, amount: s.amount_paid, method: 'cash' }] : [], returns: [], company: { name: 'Les saveurs de Myra', phone: '+242 06 900 70 22', address: 'Centre-ville, Brazzaville', currency: 'FCFA' } }; },
    get_sale_for_return: () => { const s = sales.find(x => x.sale_number === String(args.p_number).trim().toUpperCase()); if (!s) return { error: 'Vente introuvable : vérifiez le numéro (ex. VTE-20261127-AB12CD).' }; return { id: s.id, sale_number: s.sale_number, sale_date: s.sale_date, total: s.total, amount_paid: s.amount_paid, customer: customers.find(c => c.id === s.customer_id)?.full_name, refunded: DB.sale_returns.filter(r => r.sale_id === s.id).reduce((n, r) => n + r.refund_amount, 0), items: sale_items.filter(i => i.sale_id === s.id).map(i => ({ product_id: i.product_id, name: products.find(p => p.id === i.product_id)?.name, quantity: i.quantity, unit_price: i.unit_price, returned: 0 })) }; },
    create_sale_return: () => { const s = sales.find(x => x.id === args.p_sale); let total = 0; args.p_items.forEach(i => { const si = sale_items.find(x => x.sale_id === s.id && x.product_id === i.product_id); total += si.unit_price * i.quantity; if (args.p_restock) products.find(p => p.id === i.product_id).stock_quantity += i.quantity; });
      if (args.p_refund > Math.min(total, s.amount_paid) + 0.01) return { error: 'Remboursement maximum : ' + Math.min(total, s.amount_paid) + ' FCFA (valeur retournée et montant encaissé).' };
      const id = require('crypto').randomUUID(); const num = 'RET-20261128-' + id.slice(0, 5).toUpperCase(); if (args.p_refund > 0 && args.p_method !== 'voucher') postTx(acct(args.p_method), 'out', args.p_refund, 'refund', 'Remboursement ' + num);
      DB.sale_returns.unshift({ id, return_number: num, sale_id: s.id, customer_id: s.customer_id, reason: args.p_reason, restock: args.p_restock, items_total: total, refund_amount: args.p_refund, refund_method: args.p_refund ? args.p_method : null, created_at: nowIso(), sales: { sale_number: s.sale_number }, customers: null, sale_return_items: args.p_items.map(i => ({ product_name: products.find(p => p.id === i.product_id)?.name, quantity: i.quantity, unit_price: 0, line_total: 0 })) });
      return { id, return_number: num, items_total: total, refund: args.p_refund, lines: args.p_items.length }; },
    get_production_plan: () => ({ days: args.p_days, products: products.slice(0, 4).map((p, i) => ({ id: p.id, name: p.name, unit: p.unit, stock: p.stock_quantity, min_stock: 5, orders: i === 0 ? 6 : 0, avg_daily: 1.5, forecast: Math.ceil(1.5 * args.p_days), planned: 0, has_recipe: i === 0, recipe_id: i === 0 ? 'r1' : null, yield: 10, to_produce: i < 2 ? 12 - i * 4 : 0 })), materials: [{ id: 'rm1', name: 'Gingembre', unit: 'kg', stock: 1, min_stock: 0, unit_cost: 2000, supplier_id: null, supplier: 'Marché Total', required: 2.4, to_buy: 2 }] }),
    create_production_batches: () => { PLAN_LOG.push(['batches', args.p_items]); return args.p_items.length; },
    create_purchase_orders_from_plan: () => { PLAN_LOG.push(['po', args.p_items]); return ['ACH-20261128-AB12C']; },
    list_backups: () => DB.backups, run_backup_now: () => { const b = { id: 'bk' + (DB.backups.length + 1), created_at: nowIso(), kind: 'manual', size_bytes: 250000, counts: { sales: sales.length, customers: customers.length } }; DB.backups.unshift(b); return b.id; },
    get_backup: () => ({ created_at: nowIso(), kind: 'auto', tables: { customers: customers.slice(0, 2) } }), restore_backup_table: () => { PLAN_LOG.push(['restore', args.p_table]); return 7; },
    share_document: () => { const t = require('crypto').randomBytes(32).toString('hex'); DB.shared_documents.push({ token: t, title: args.p_title, html: args.p_html }); return t; },
    get_shared_document: () => { const d = DB.shared_documents.find(x => x.token === args.p_token); return d ? { title: d.title, html: d.html, created_at: nowIso() } : { error: 'Ce lien a expiré ou n’existe pas. Demandez un nouveau lien.' }; },
    get_public_momo_api: () => !!DB.shop_settings[0].momo_api_enabled,
    get_public_order_payment: () => { const o = DB.customer_orders.find(x => x.order_number === String(args.p_number || '').trim().toUpperCase()); return o ? { method: o.payment_method || 'cash_on_delivery', status: o.payment_status || 'unpaid', delivery_fee: o.delivery_fee, zone: o.delivery_zone } : null; }
  };
  Object.assign(R, v48rpc(args));
  Object.assign(R, v56rpc(args));
  { const cat = R.get_public_catalog, po = R.get_public_order, gd = R.get_deliveries;
    R.get_public_catalog = () => { const c = cat(); const sh = DB.shop_settings[0]; c.shop = { ...c.shop, airtel_api: !!sh.airtel_api_enabled, card: !!sh.card_payments_enabled }; c.products.forEach(p => { const x = products.find(y => y.id === p.id) || {}; Object.assign(p, { ingredients: x.ingredients || null, allergens: x.allergens || null, storage: x.storage_instructions || null }); }); return c; };
    R.get_public_order = () => { const r = po(); if (!r || r.error) return r; const o = DB.customer_orders.find(x => x.order_number === r.number) || {}; const d = DB.driver_locations[0]; return { ...r, geo: o.delivery_lat != null, driver: r.status === 'out_for_delivery' && d ? { lat: d.lat, lng: d.lng, updated_at: d.updated_at, name: 'Junior', distance_m: 1200 } : null }; };
    R.get_deliveries = () => gd().map(r => { const o = DB.customer_orders.find(x => x.id === r.id) || {}; return { ...r, lat: o.delivery_lat ?? null, lng: o.delivery_lng ?? null, fulfillment: o.fulfillment || 'delivery' }; }); }
  if (!R[name]) return { status: 200, body: null };
  const v = R[name](); if (v && v.error) return { status: 400, body: { message: v.error } }; return { status: 200, body: v };
}
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 3600;
const SESSION = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: USER.id, exp, role: 'authenticated' })}.x`, refresh_token: 'rt', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: USER };

async function setup(ctx, loggedIn = true) {
  await ctx.addInitScript(([s, u, p, loggedIn]) => {
    if (loggedIn === 'visitor') return;
    if (!loggedIn) { localStorage.clear(); return; }
    localStorage.setItem('sb-fvpvfmlmszcoyhjlgago-auth-token', JSON.stringify(s));
    localStorage.setItem('myra_bm_last_authenticated_user_v1', JSON.stringify({ id: u.id, email: u.email }));
    localStorage.setItem('myra_bm_offline_cache_v1', JSON.stringify({ ['profile:' + u.id]: p }));
    // V60 à V62 : rappel « validation en deux étapes » du propriétaire à l'ouverture. Dans les tests, la propriétaire
    // choisit toujours « Plus tard » (compteur remis à zéro pour qu'il ne devienne jamais obligatoire pendant un test).
    new MutationObserver(() => { const b = document.getElementById('mfaLater'); if (b && !b.dataset.auto) { b.dataset.auto = '1'; b.click(); try { localStorage.removeItem('myra_mfa_defer'); } catch (_) {} } }).observe(document, { childList: true, subtree: true });
  }, [SESSION, USER, PROFILE, loggedIn]);
  await ctx.route(/supabase\.co/, route => {
    const req = route.request(), u = new URL(req.url());
    if (u.pathname.startsWith('/auth/v1/')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(u.pathname.includes('user') ? USER : SESSION) });
    if (u.pathname === '/functions/v1/myra-push') { const b = JSON.parse(req.postData() || '{}'); REQLOG.push('FN myra-push ' + b.action); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b.action === 'public_key' ? { publicKey: 'BMDxvtIWB4ADBPq_pHbph_Las2ZxZOy378QEDsg47M8noLhUQb7kiYja2b8thMjNU-6SEmOi_NdVWoQTuyT9Lwo' } : { sent: 1, removed: 0, failed: 0 }) }); }
    if (u.pathname === '/functions/v1/myra-team') { const b = JSON.parse(req.postData() || '{}'); REQLOG.push('FN myra-team ' + b.action); TEAMLOG.push(b);
      if (b.action === 'create' && DB.profiles.some(x => x.email === b.email)) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Un compte existe déjà avec cette adresse e-mail.' }) });
      if (b.action === 'create') { const id = require('crypto').randomUUID(); DB.profiles.push({ id, full_name: b.full_name, email: b.email, role: b.role, is_active: true }); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id, email: b.email, role: b.role }) }); }
      if (b.action === 'delete') { const t = DB.profiles.find(x => x.id === b.user_id); if (sales.some(x => x.created_by === b.user_id)) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: (t?.full_name || 'Ce membre') + ' a déjà un historique (ventes, paiements, commandes…). Désactivez son compte plutôt que de le supprimer : l’historique reste intact.', has_history: true }) }); DB.profiles.splice(DB.profiles.indexOf(t), 1); }
      if (b.action === 'update') { const t = DB.profiles.find(x => x.id === b.user_id); Object.assign(t, { full_name: b.full_name ?? t.full_name, phone: b.phone ?? t.phone }, b.email ? { email: b.email } : {}); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); }
    if (u.pathname === '/functions/v1/myra-whatsapp') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: false, template: 'recu_achat' }) });
    if (u.pathname === '/functions/v1/myra-momo') { const b = JSON.parse(req.postData() || '{}'); MOMO_LOG.push(b); const on = !!DB.shop_settings[0].momo_api_enabled;
      const body = b.action === 'config' ? { configured: on } : b.action === 'request' ? { reference: '0b9c3d3e-1111-4222-8333-444455556666', status: 'PENDING' } : b.action === 'status' ? { status: MOMO_LOG.filter(x => x.action === 'status').length >= 2 ? 'SUCCESSFUL' : 'PENDING' } : { error: 'Action inconnue' };
      if (b.action === 'status' && body.status === 'SUCCESSFUL') { const o = DB.customer_orders[0]; if (o) o.payment_status = 'paid'; }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }); }
    if (u.pathname.startsWith('/storage/v1/object/sign/')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedURL: '/storage/v1/object/sign/x.jpg?token=t' }) });
    if (u.pathname.startsWith('/storage/v1/object/')) { REQLOG.push('UPLOAD ' + u.pathname); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ Key: u.pathname.replace('/storage/v1/object/', '') }) }); }
    if (u.pathname === '/functions/v1/myra-notify') { const b = JSON.parse(req.postData() || '{}'); NOTIFY_LOG.push(b); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b.action === 'config' ? { whatsapp: false, sms: false } : { sent: 0 }) }); }
    if (u.pathname === '/functions/v1/myra-airtel' || u.pathname === '/functions/v1/myra-card') { const b = JSON.parse(req.postData() || '{}'); const card = u.pathname.endsWith('card'); (card ? CARD_LOG : AIRTEL_LOG).push(b); const sh = DB.shop_settings[0]; let out;
      if (b.action === 'config') out = { enabled: card ? !!sh.card_payments_enabled : !!sh.airtel_api_enabled };
      else if (b.action === 'init' || b.action === 'request') { const ref = (card ? 'MYRA' : 'AIR') + require('crypto').randomBytes(8).toString('hex').toUpperCase(); PAYREF[ref] = b; out = card ? { reference: ref, url: b.token ? '/pay.html?t=' + b.token + '&r=' + ref : '/commande.html?n=' + b.order_number + '&r=' + ref } : { reference: ref, status: 'PENDING' }; }
      else if (b.action === 'status') { const q = PAYREF[b.reference]; if (q?.token) { const l = DB.payment_links.find(x => x.token === q.token); if (l) Object.assign(l, { status: 'paid', method: card ? 'card' : 'airtel_money', paid_at: nowIso() }); } if (q?.order_number) { const o = DB.customer_orders.find(x => x.order_number === q.order_number); if (o) o.payment_status = 'paid'; } out = { status: q ? 'SUCCESSFUL' : 'FAILED' }; }
      else out = { error: 'Action inconnue.' };
      return route.fulfill({ status: out.error ? 400 : 200, contentType: 'application/json', body: JSON.stringify(out) }); }
    if (u.pathname.startsWith('/functions/v1/')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer: 'Réponse de test de l’assistant : ce mois-ci, le saka-saka est votre meilleure vente.' }) });
    const r = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u.pathname);
    if (r) { const out = rpc(r[1], JSON.parse(req.postData() || '{}')); return route.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) }); }
    const m = /\/rest\/v1\/([a-z_]+)/.exec(u.pathname);
    if (m) { const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object'); let body = null; try { body = JSON.parse(req.postData() || 'null'); } catch (_) {} const out = query(m[1], u, single, req.method(), body, req.headers()['prefer'] || ''); const n = Array.isArray(out.body) ? out.body.length : 0; return route.fulfill({ status: out.status, contentType: 'application/json', headers: /count=exact/.test(req.headers()['prefer'] || '') ? { 'content-range': (n ? '0-' + (n - 1) : '*') + '/' + n, 'access-control-expose-headers': 'content-range' } : {}, body: JSON.stringify(out.body) }); }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/, route => route.continue().catch(() => route.abort()));
  // Cartes (V56) : les tuiles OpenStreetMap ne sont jamais téléchargées pendant les tests (tuile locale neutre)
  await ctx.route(/tile\.openstreetmap\.org/, route => { TILELOG.push(route.request().url()); return route.fulfill({ status: 200, contentType: 'image/png', body: TILE_PNG }); });
  // Balise Google (Tag Manager / Analytics) : jamais contactée pendant les tests (aucune fausse visite envoyée à Google)
  await ctx.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com/, route => route.abort());
}

const PAGES = process.env.PAGES ? process.env.PAGES.split(',') : ['login', 'dashboard', 'sales', 'commandes', 'customers', 'marketing', 'products', 'product_categories', 'finances', 'profile', 'company_settings', 'sync_center', 'modal_sale', 'new_sale', 'menu'];
const VIEWS = { desktop: { viewport: { width: 1440, height: 900 } }, mobile: { ...devices['iPhone 13'] } };

srv.listen(0, async () => {
  const port = srv.address().port, base = `http://localhost:${port}/`;
  const b = await chromium.launch();
  for (const [vname, vopts] of Object.entries(VIEWS)) {
    for (const pg of PAGES.filter(p => !only.length || only.includes(p))) {
      if (pg === 'menu' && vname === 'desktop') continue;
      const ctx = await b.newContext({ ...vopts, serviceWorkers: 'block', deviceScaleFactor: 1 });
      await setup(ctx, pg !== 'login');
      const page = await ctx.newPage(); const errs = [];
      page.on('pageerror', e => errs.push(e.message));
      await page.goto(base); await page.waitForTimeout(1200);
      if (!['login', 'modal_sale', 'new_sale', 'menu', 'dashboard'].includes(pg)) { await page.evaluate(p => window.MyraApp.navigate(p), pg); await page.waitForTimeout(1200); }
      if (pg === 'modal_sale') { await page.evaluate(() => window.MyraApp.navigate('sales')); await page.waitForTimeout(1000); await page.evaluate(id => window.MyraApp.openSaleDetail(id), uid(300)); await page.waitForTimeout(1000); }
      if (pg === 'new_sale') { await page.evaluate(() => window.MyraApp.navigate('sales')); await page.waitForTimeout(1000); await page.evaluate(() => window.MyraApp.openSaleWorkflow()); await page.waitForTimeout(1000); }
      if (pg === 'menu') { await page.click('#bnMenu').catch(() => {}); await page.waitForTimeout(600); }
      const file = path.join(outDir, `${vname}-${pg}.png`);
      await page.screenshot({ path: file.replace('.png', '-top.png') });
      if (!['modal_sale', 'new_sale', 'menu'].includes(pg)) { const H = await page.evaluate(() => document.documentElement.scrollHeight); const vp = page.viewportSize(); await page.setViewportSize({ width: vp.width, height: Math.min(H, 6000) }); await page.waitForTimeout(300); await page.screenshot({ path: file }); await page.setViewportSize(vp); }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const fails = await page.evaluate(() => [...document.querySelectorAll('.ext-error, .panel h3')].map(e => e.textContent).filter(t => /indisponible|Impossible/i.test(t)));
      console.log(vname.padEnd(8), pg.padEnd(20), 'débordement:', overflow, errs.length ? 'ERREURS: ' + errs.join(' | ') : '', fails.length ? 'PANNEAUX: ' + fails.join(' | ') : '');
      await ctx.close();
    }
  }
  await b.close(); srv.close();
});
