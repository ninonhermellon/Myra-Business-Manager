// LSM Business Manager V48 — Paiement Airtel Money validé automatiquement (API Airtel Africa « Collection »).
// Le client reçoit une demande de paiement sur son téléphone et la valide avec son code PIN : la commande ou le lien de paiement
// passe automatiquement à « payé ». Nécessite le contrat API d'Airtel Money Congo et les secrets (Supabase › Edge Functions › Secrets) :
// AIRTEL_CLIENT_ID, AIRTEL_CLIENT_SECRET, AIRTEL_BASE_URL (https://openapi.airtel.africa), AIRTEL_COUNTRY (CG), AIRTEL_CURRENCY (XAF).
// À vérifier avec Airtel lors de l'activation : le format du numéro attendu (sans indicatif 242) et l'adresse de rappel.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ID = Deno.env.get('AIRTEL_CLIENT_ID') || '', SECRET = Deno.env.get('AIRTEL_CLIENT_SECRET') || '';
const BASE = (Deno.env.get('AIRTEL_BASE_URL') || 'https://openapi.airtel.africa').replace(/\/$/, '');
const COUNTRY = Deno.env.get('AIRTEL_COUNTRY') || 'CG', CUR = Deno.env.get('AIRTEL_CURRENCY') || 'XAF';
const configured = () => !!(ID && SECRET);
const digits = (p: string) => String(p || '').replace(/\D/g, '');
const local = (p: string) => { let d = digits(p); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('242') && d.length === 12) d = d.slice(3); return d; };

let tok: { v: string; exp: number } | null = null;
async function token() {
  if (tok && tok.exp > Date.now() + 60000) return tok.v;
  const r = await fetch(`${BASE}/auth/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: '*/*' }, body: JSON.stringify({ client_id: ID, client_secret: SECRET, grant_type: 'client_credentials' }) });
  if (!r.ok) throw new Error('Connexion à Airtel Money impossible (' + r.status + ')');
  const j = await r.json(); tok = { v: j.access_token, exp: Date.now() + Number(j.expires_in || 3600) * 1000 }; return tok.v;
}
const H = async () => ({ Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json', Accept: '*/*', 'X-Country': COUNTRY, 'X-Currency': CUR });

async function settle(p: { id: string; link_id: string | null; order_id: string | null; amount: number }, txn: string) {
  if (p.link_id) { await admin.rpc('settle_payment_link', { p_link: p.link_id, p_method: 'airtel_money', p_reference: txn }); return; }
  if (p.order_id) {
    const { data: o } = await admin.from('customer_orders').select('id,order_number,notes,payment_status').eq('id', p.order_id).maybeSingle();
    if (o && o.payment_status !== 'paid') {
      await admin.from('customer_orders').update({ payment_status: 'paid', payment_method: 'airtel_money', payment_reference: txn, payment_verified_at: new Date().toISOString(),
        notes: [o.notes, `Paiement Airtel Money validé automatiquement ✔ (transaction ${txn})`].filter(Boolean).join('\n'), updated_at: new Date().toISOString() }).eq('id', o.id);
      await admin.from('app_notifications').insert({ kind: 'payments', title: '💰 Paiement Airtel Money reçu', body: `${o.order_number} · ${p.amount} FCFA · validé automatiquement`, url: './#/commandes', tag: 'airtel-' + o.id });
    }
  }
}
async function refresh(ref: string) {
  const { data: p } = await admin.from('provider_payments').select('*').eq('id', ref).eq('provider', 'airtel').maybeSingle();
  if (!p) return { status: 'UNKNOWN' };
  if (p.status !== 'PENDING') return { status: p.status };
  const r = await fetch(`${BASE}/standard/v1/payments/${ref}`, { headers: await H() });
  if (!r.ok) return { status: 'PENDING' };
  const j = await r.json(); const s = String(j?.data?.transaction?.status || '').toUpperCase();
  const st = s === 'TS' ? 'SUCCESSFUL' : s === 'TF' || s === 'TE' ? 'FAILED' : 'PENDING';
  if (st === 'PENDING') return { status: st };
  await admin.from('provider_payments').update({ status: st, raw: j, updated_at: new Date().toISOString() }).eq('id', ref);
  if (st === 'SUCCESSFUL') await settle(p, String(j?.data?.transaction?.airtel_money_id || ref));
  return { status: st };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let input: Record<string, unknown> = {}; try { input = await req.json(); } catch { input = {}; }
  try {
    const cb = (input as { transaction?: { id?: string } }).transaction?.id;
    if (!input.action && cb) { if (configured()) await refresh(String(cb)); return json({ ok: true }); }   // rappel d'Airtel : on revérifie toujours
    if (input.action === 'config') return json({ configured: configured(), country: COUNTRY, currency: CUR });
    if (!configured()) return json({ error: 'Le paiement Airtel Money automatique n’est pas encore activé : payez au code marchand.' }, 503);
    if (input.action === 'request') {
      const payer = local(String(input.payer || input.phone || ''));
      if (payer.length < 8) return json({ error: 'Numéro Airtel Money invalide (ex. 05 123 45 67).' }, 400);
      let target: { link_id: string | null; order_id: string | null; amount: number; label: string };
      if (input.token) {
        const { data: l } = await admin.from('payment_links').select('id,amount,label,status,expires_at').eq('token', String(input.token)).maybeSingle();
        if (!l || l.status === 'paid' || l.status === 'cancelled' || new Date(l.expires_at) < new Date()) return json({ error: 'Lien de paiement indisponible.' }, 404);
        target = { link_id: l.id, order_id: null, amount: Math.round(Number(l.amount)), label: l.label };
      } else {
        const number = String(input.order_number || '').trim().toUpperCase();
        const { data: o } = await admin.from('customer_orders').select('id,order_number,total,payment_status,created_at,customers(phone)').eq('order_number', number).maybeSingle();
        const ophone = digits((o as unknown as { customers: { phone: string } | null })?.customers?.phone || '');
        if (!o || digits(String(input.phone || '')).slice(-8) !== ophone.slice(-8)) return json({ error: 'Commande introuvable.' }, 404);
        if (o.payment_status === 'paid') return json({ status: 'SUCCESSFUL' });
        if (Date.now() - new Date(o.created_at).getTime() > 48 * 3600e3) return json({ error: 'Commande trop ancienne : contactez-nous sur WhatsApp.' }, 400);
        target = { link_id: null, order_id: o.id, amount: Math.round(Number(o.total)), label: o.order_number };
      }
      const since = new Date(Date.now() - 600000).toISOString();
      const q = admin.from('provider_payments').select('id', { count: 'exact', head: true }).eq('provider', 'airtel').gte('created_at', since);
      const { count } = target.link_id ? await q.eq('link_id', target.link_id) : await q.eq('order_id', target.order_id);
      if ((count || 0) >= 3) return json({ error: 'Trop de demandes : patientez quelques minutes.' }, 429);
      const ref = crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase();
      const r = await fetch(`${BASE}/merchant/v1/payments/`, { method: 'POST', headers: await H(),
        body: JSON.stringify({ reference: ('Myra ' + target.label).slice(0, 64), subscriber: { country: COUNTRY, currency: CUR, msisdn: payer }, transaction: { amount: target.amount, country: COUNTRY, currency: CUR, id: ref } }) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || out?.status?.success === false) { console.error('airtel', r.status, JSON.stringify(out).slice(0, 300)); return json({ error: 'Airtel Money n’a pas accepté la demande. Vérifiez le numéro ou payez au code marchand.' }, 502); }
      await admin.from('provider_payments').insert({ id: ref, provider: 'airtel', link_id: target.link_id, order_id: target.order_id, amount: target.amount, payer, raw: out });
      return json({ reference: ref, status: 'PENDING' });
    }
    if (input.action === 'status') { const ref = String(input.reference || ''); if (!/^[A-Z0-9]{8,30}$/.test(ref)) return json({ error: 'Référence invalide' }, 400); return json(await refresh(ref)); }
    return json({ error: 'Action inconnue' }, 400);
  } catch (e) { console.error(e); return json({ error: String((e as Error).message || e) }, 500); }
});
