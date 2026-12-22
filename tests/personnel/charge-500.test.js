// Montée en charge V66 : 500 comptes créés par lots de 20 (comme l'écran), sur la copie LOCALE de Supabase.
// Usage : node tests/personnel/charge-500.test.js (mêmes variables que api.test.js). Nécessite un super administrateur patronne@test.cg.
const { createClient } = require('@supabase/supabase-js');
const API = process.env.SB_URL || 'http://127.0.0.1:54321', FN = process.env.FN_URL || 'http://127.0.0.1:8000/';
(async () => {
  const c = createClient(API, process.env.SB_ANON, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email: 'patronne@test.cg', password: 'Motdepasse-1' });
  const rows = Array.from({ length: 500 }, (_, i) => ({ row_no: i + 2, last_name: `CHARGE${i + 1}`, first_name: 'Test', phone: `+242 05 ${String(5000000 + i)}`, role: ['agent', 'cook', 'cashier', 'driver'][i % 4], department: 'Charge' }));
  const t0 = Date.now(); let batch = null, ok = 0, ko = 0;
  for (let i = 0; i < rows.length; i += 20) {
    const r = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify({ action: 'bulk_create', batch_id: batch, source: 'bulk', total: 500, rows: rows.slice(i, i + 20) }) });
    const b = await r.json(); batch = b.batch_id; ok += b.results.filter(x => x.status === 'ok').length; ko += b.results.filter(x => x.status !== 'ok').length;
  }
  const s = (Date.now() - t0) / 1000;
  console.log(`500 comptes : ${ok} créés, ${ko} échecs, ${s.toFixed(1)} s (${(s / 25).toFixed(1)} s par lot de 20)`);
  process.exit(ok === 500 ? 0 : 1);
})();
