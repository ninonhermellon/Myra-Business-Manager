// LSM Business Manager V48 — Paiement par carte bancaire (Visa / Mastercard) via l'agrégateur CinetPay.
// Le client est redirigé vers la page de paiement sécurisée de l'agrégateur ; au retour, le paiement est vérifié auprès de lui
// avant d'être enregistré (lien de paiement ou commande de la boutique).
// Secrets (Supabase › Edge Functions › Secrets) : CINETPAY_APIKEY, CINETPAY_SITE_ID ; facultatif : CINETPAY_CHANNELS (ALL, CREDIT_CARD, MOBILE_MONEY).
// À vérifier lors de l'ouverture du compte : que l'agrégateur accepte bien les paiements pour un marchand établi au Congo-Brazzaville.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const SITE = 'https://lessaveursdemyra.vercel.app';
const API = 'https://api-checkout.cinetpay.com/v2';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const KEY = Deno.env.get('CINETPAY_APIKEY') || '', SITE_ID = Deno.env.get('CINETPAY_SITE_ID') || '', CHANNELS = Deno.env.get('CINETPAY_CHANNELS') || 'CREDIT_CARD';
const configured = () => !!(KEY && SITE_ID);
const digits = (p: string) => String(p || '').replace(/\D/g, '');

async function check(ref: string) {
  const { data: p } = await admin.from('provider_payments').select('*').eq('id', ref).eq('provider', 'card').maybeSingle();
  if (!p) return { status: 'UNKNOWN' };
  if (p.status !== 'PENDING') return { status: p.status };
  const r = await fetch(`${API}/payment/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apikey: KEY, site_id: SITE_ID, transaction_id: ref }) });
  const j = await r.json().catch(() => ({}));
  const s = String(j?.data?.status || '').toUpperCase();
  const st = s === 'ACCEPTED' ? 'SUCCESSFUL' : s === 'REFUSED' || s === 'CANCELED' ? 'FAILED' : 'PENDING';
  if (st === 'PENDING') return { status: st };
  if (st === 'SUCCESSFUL' && Math.round(Number(j?.data?.amount || 0)) < Math.round(Number(p.amount))) return { status: 'PENDING' };   // montant incohérent : on n'enregistre rien
  await admin.from('provider_payments').update({ status: st, raw: j, updated_at: new Date().toISOString() }).eq('id', ref);
  if (st === 'SUCCESSFUL') {
    if (p.link_id) await admin.rpc('settle_payment_link', { p_link: p.link_id, p_method: 'card', p_reference: ref });
    else if (p.order_id) {
      const { data: o } = await admin.from('customer_orders').select('id,order_number,notes,payment_status').eq('id', p.order_id).maybeSingle();
      if (o && o.payment_status !== 'paid') {
        await admin.from('customer_orders').update({ payment_status: 'paid', payment_method: 'card', payment_reference: ref, payment_verified_at: new Date().toISOString(),
          notes: [o.notes, `Payé par carte bancaire ✔ (transaction ${ref})`].filter(Boolean).join('\n'), updated_at: new Date().toISOString() }).eq('id', o.id);
        await admin.from('app_notifications').insert({ kind: 'payments', title: '💳 Paiement par carte reçu', body: `${o.order_number} · ${p.amount} FCFA`, url: './#/commandes', tag: 'card-' + o.id });
      }
    }
  }
  return { status: st };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  // Notification de l'agrégateur (formulaire) : on revérifie toujours le paiement auprès de lui
  if (url.searchParams.get('notify')) {
    let ref = ''; try { const f = await req.formData(); ref = String(f.get('cpm_trans_id') || ''); } catch { /* corps vide */ }
    if (ref && configured()) await check(ref);
    return new Response('OK', { headers: CORS });
  }
  let input: Record<string, unknown> = {}; try { input = await req.json(); } catch { input = {}; }
  try {
    if (input.action === 'config') return json({ configured: configured() });
    if (!configured()) return json({ error: 'Le paiement par carte n’est pas encore activé.' }, 503);
    if (input.action === 'init') {
      let t: { link_id: string | null; order_id: string | null; amount: number; label: string; back: string; name: string; phone: string };
      if (input.token) {
        const { data: l } = await admin.from('payment_links').select('id,token,amount,label,status,expires_at,phone,customers(full_name)').eq('token', String(input.token)).maybeSingle();
        if (!l || l.status === 'paid' || l.status === 'cancelled' || new Date(l.expires_at) < new Date()) return json({ error: 'Lien de paiement indisponible.' }, 404);
        t = { link_id: l.id, order_id: null, amount: Math.round(Number(l.amount)), label: l.label, back: `${SITE}/pay.html?t=${l.token}&r=`, name: (l as unknown as { customers: { full_name: string } | null }).customers?.full_name || 'Client', phone: l.phone || '' };
      } else {
        const number = String(input.order_number || '').trim().toUpperCase();
        const { data: o } = await admin.from('customer_orders').select('id,order_number,total,payment_status,customers(full_name,phone)').eq('order_number', number).maybeSingle();
        const c = (o as unknown as { customers: { full_name: string; phone: string } | null })?.customers;
        if (!o || digits(String(input.phone || '')).slice(-8) !== digits(c?.phone || '').slice(-8)) return json({ error: 'Commande introuvable.' }, 404);
        if (o.payment_status === 'paid') return json({ status: 'SUCCESSFUL' });
        t = { link_id: null, order_id: o.id, amount: Math.round(Number(o.total)), label: o.order_number, back: `${SITE}/commande.html?n=${o.order_number}&r=`, name: c?.full_name || 'Client', phone: c?.phone || '' };
      }
      if (t.amount % 5 !== 0) return json({ error: 'Montant non accepté par le paiement par carte (doit être un multiple de 5 FCFA).' }, 400);
      const ref = 'MYRA' + crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
      const r = await fetch(`${API}/payment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        apikey: KEY, site_id: SITE_ID, transaction_id: ref, amount: t.amount, currency: 'XAF', description: ('Les saveurs de Myra ' + t.label).replace(/[^\w\s-]/g, ' ').slice(0, 60),
        notify_url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/myra-card?notify=1`, return_url: t.back + ref, channels: CHANNELS, lang: 'fr',
        customer_name: t.name.split(' ').slice(-1)[0], customer_surname: t.name.split(' ')[0], customer_phone_number: digits(t.phone), customer_country: 'CG', customer_city: 'Brazzaville' }) });
      const out = await r.json().catch(() => ({}));
      if (!out?.data?.payment_url) { console.error('card', r.status, JSON.stringify(out).slice(0, 300)); return json({ error: 'Le paiement par carte est momentanément indisponible.' }, 502); }
      await admin.from('provider_payments').insert({ id: ref, provider: 'card', link_id: t.link_id, order_id: t.order_id, amount: t.amount, raw: { init: out?.data?.payment_token || null } });
      return json({ reference: ref, url: out.data.payment_url });
    }
    if (input.action === 'status') { const ref = String(input.reference || ''); if (!/^MYRA[A-Z0-9]{16}$/.test(ref)) return json({ error: 'Référence invalide' }, 400); return json(await check(ref)); }
    return json({ error: 'Action inconnue' }, 400);
  } catch (e) { console.error(e); return json({ error: String((e as Error).message || e) }, 500); }
});
