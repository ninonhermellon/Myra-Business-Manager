// LSM Business Manager V54 — Paiement en ligne SasPay : MTN MoMo, Airtel Money et carte (commandes de la boutique et liens de paiement).
//
// Parcours : la commande est d'abord enregistrée (place_public_order), puis cette fonction crée une session de paiement hébergée
// SasPay (POST /checkout-sessions/) pour le montant LU DANS LA BASE, jamais celui envoyé par le navigateur. Le client paie sur la
// page SasPay, revient sur paiement.html?t=…, et la commande ne passe « payée » qu'après vérification côté serveur :
//   GET /checkout-sessions/{id}/status/  puis  GET /payments/{transaction_id}/verify/  (statut SUCCESS, devise XAF, montant ≥ attendu).
// L'écriture en base passe par public.saspay_apply (transaction verrouillée : une seule validation, double paiement signalé).
//
// Actions :
//   { action: 'start', order_number, phone, method, email? }   → { url, token }   (boutique, page de suivi)
//   { action: 'start', link_token, method, email? }            → { url, token }   (lien de paiement pay.html)
//   { action: 'start', retry, method }                         → { url, token }   (nouvel essai depuis paiement.html)
//   { action: 'status', token }                                → état vérifié (paiement.html)
//   { action: 'refresh', id }            équipe connectée      → revérifie un paiement
//   { action: 'diagnose' }               équipe ou x-myra-hook → réseaux et pays ouverts sur le compte (aucune donnée secrète)
//   { action: 'sweep' }                  x-myra-hook (pg_cron) → revérifie les paiements en attente
//   POST ?hook=1                         webhook SasPay (X-Webhook-Signature, obligatoire dès que SASPAY_WEBHOOK_SECRET existe)
//                                        → accusé de réception immédiat, puis revérification auprès de l'API
//   GET / HEAD                           contrôle d'adresse (tableau de bord SasPay, navigateur) → 200, rien d'autre
//
// Secrets (Supabase › Edge Functions › Secrets) : SASPAY_API_KEY (déjà configuré) ; facultatifs : SASPAY_WEBHOOK_SECRET (secret de
// signature affiché une seule fois par SasPay à la création du webhook), SASPAY_API_URL (par défaut https://api.saspay.me/api/v1).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const SITE = 'https://lessaveursdemyra.vercel.app';
const API = (Deno.env.get('SASPAY_API_URL') || 'https://api.saspay.me/api/v1').replace(/\/$/, '');
const KEY = Deno.env.get('SASPAY_API_KEY') || '';
const HOOK_SECRET = Deno.env.get('SASPAY_WEBHOOK_SECRET') || '';
const CUR = 'XAF', COUNTRY = 'CG';
const METHODS: Record<string, string> = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', card: 'Carte' };
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-myra-hook', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const digits = (p: unknown) => String(p ?? '').replace(/\D/g, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const randHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
class Pub extends Error { status: number; constructor(m: string, s = 400) { super(m); this.status = s; } }   // message montrable au client

/* Téléphone au format international du Congo : 06 900 70 22 → +242069007022 */
function intlPhone(p: unknown) {
  let d = digits(p); if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('242') && d.length >= 11) return '+' + d;
  if (d.length === 9) return '+242' + d;
  if (d.length === 8) return '+2420' + d;
  return d ? '+' + d : '';
}
const same = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

/* ---------- Appels à l'API SasPay (clé serveur uniquement, jamais journalisée) ---------- */
async function sp(path: string, init: RequestInit = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const text = await r.text(); let body: unknown = null; try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 300) }; }
  // Enveloppe { success, data, code } possible : on renvoie le contenu utile
  const b = body as Record<string, unknown> | null;
  const data = b && typeof b === 'object' && !Array.isArray(b) && 'success' in b && 'data' in b ? b.data : body;
  return { ok: r.ok, status: r.status, data: data as any, error: b && typeof b === 'object' ? ((b as any).error?.code || (b as any).code || null) : null };
}
const amountStr = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/* Le moyen réellement utilisé, déduit du réseau SasPay (code « mtn_cg », « airtel_cg », carte…) */
const netCache = new Map<string, { code: string; name: string }>();
async function network(id: unknown) {
  const k = String(id || ''); if (!UUID.test(k)) return null;
  if (netCache.has(k)) return netCache.get(k)!;
  const r = await sp(`/networks/${k}/`); if (!r.ok || !r.data) return null;
  const v = { code: String(r.data.code || ''), name: String(r.data.name || '') }; netCache.set(k, v); return v;
}
function methodOf(code: string, name: string, fallback: string) {
  const s = `${code} ${name}`.toLowerCase();
  if (/mtn/.test(s)) return 'mtn_momo';
  if (/airtel/.test(s)) return 'airtel_money';
  if (/card|carte|visa|master|bank/.test(s)) return 'card';
  return fallback;
}

/* ---------- Revérification d'un paiement et écriture en base ---------- */
type Row = { id: string; session_id: string | null; transaction_id: string | null; amount: number; currency: string; method_requested: string; status: string; created_at: string };
async function refresh(row: Row) {
  if (!row.session_id) return { status: row.status };
  if (row.status === 'SUCCESS' || row.status === 'REVIEW') return { status: row.status };
  const s = await sp(`/checkout-sessions/${row.session_id}/status/`);
  if (!s.ok || !s.data) {
    if (s.status === 404) return apply(row.id, { status: 'CANCELLED', detail: 'Session introuvable chez SasPay.' });
    if (s.status === 429) return { status: row.status };
    return apply(row.id, { status: row.status, detail: `Vérification impossible pour le moment (SasPay ${s.status}).` });
  }
  const sess = String(s.data.status || 'PENDING').toUpperCase();
  const txId = String(s.data.transaction_id || row.transaction_id || '');
  const txSt = String(s.data.transaction_status || '').toUpperCase();
  if (!UUID.test(txId)) {
    if (sess === 'EXPIRED' || sess === 'CANCELLED') return apply(row.id, { status: sess, detail: sess === 'EXPIRED' ? 'Session de paiement expirée.' : 'Paiement annulé.' });
    return apply(row.id, { status: 'PENDING', detail: 'En attente du paiement du client.' });
  }
  // Une transaction existe : on lit SON statut réel (jamais celui de la redirection ni du webhook)
  const v = await sp(`/payments/${txId}/verify/`);
  if (!v.ok || !v.data) return apply(row.id, { status: row.status, transaction_id: txId, transaction_reference: s.data.transaction_reference || null, detail: `Transaction en cours de vérification (SasPay ${v.status}).` });
  const t = v.data; const st = String(t.status || txSt || 'PENDING').toUpperCase();
  const net = await network(t.network);
  const p: Record<string, unknown> = {
    transaction_id: txId, transaction_reference: t.reference || s.data.transaction_reference || null, external_reference: t.external_reference || null,
    network_code: net?.code || null, network_name: net?.name || null, method: methodOf(net?.code || '', net?.name || '', row.method_requested),
    currency: String(t.currency || '').toUpperCase(), requested_amount: t.requested_amount ?? null, charged: t.debited_amount ?? null, net_amount: t.net_amount ?? null,
    fees: t.client_fee ?? null, paid_at: st === 'SUCCESS' ? (t.updated_at || null) : null,
    raw: { session: { status: sess }, transaction: { id: txId, reference: t.reference, status: st, requested_amount: t.requested_amount, debited_amount: t.debited_amount, net_amount: t.net_amount, currency: t.currency, fee_charge_mode: t.fee_charge_mode, client_fee: t.client_fee, network: net?.code || null, created_at: t.created_at, updated_at: t.updated_at } },
  };
  if (st === 'SUCCESS') {
    // Carte : SasPay convertit et débite en dollars (USD). Le montant en FCFA est alors contrôlé sur la session elle-même :
    // payée, en XAF, pour au moins le montant attendu, et rattachée à CETTE transaction.
    const cur = String(p.currency || ''), req = Number(p.requested_amount);
    if (cur !== CUR || !(req + 0.5 >= Number(row.amount))) {
      const d = await sp(`/checkout-sessions/${row.session_id}/`);
      const sd = d.ok && d.data ? d.data : null;
      const tx = sd ? (typeof sd.transaction === 'object' && sd.transaction ? sd.transaction.id : (sd.transaction || sd.transaction_id)) : null;
      p.session_paid = !!sd && String(sd.status || '').toUpperCase() === 'PAID' && String(sd.currency || '').toUpperCase() === CUR
        && Number(sd.amount) + 0.5 >= Number(row.amount) && String(tx || '') === txId;
      (p.raw as Record<string, unknown>).session = { status: sess, detail_status: sd?.status || null, amount: sd?.amount ?? null, currency: sd?.currency || null, transaction: tx || null };
    }
    return apply(row.id, { ...p, status: 'SUCCESS' });
  }
  if (st === 'FAILED' || st === 'CANCELLED') {
    // La session peut encore accepter un nouvel essai tant qu'elle n'est pas close
    const final = sess === 'EXPIRED' || sess === 'CANCELLED';
    return apply(row.id, { ...p, status: final ? sess : 'FAILED', detail: st === 'FAILED' ? 'Paiement refusé ou non validé par le client.' : 'Paiement annulé.' });
  }
  return apply(row.id, { ...p, status: 'PENDING', detail: 'Paiement en cours de validation.' });
}
async function apply(id: string, p: Record<string, unknown>) {
  const { data, error } = await admin.rpc('saspay_apply', { p_id: id, p });
  if (error) { console.error('saspay_apply', id, error.message); return { status: String(p.status || 'PENDING') }; }
  return data as { status: string };
}

/* ---------- Moyens réellement ouverts sur le compte SasPay (GET /pricing/my-rates/, gardé 10 minutes) ----------
   MTN MoMo et Airtel Money : réseau du Congo avec l'encaissement (payin) ouvert. Carte : réseau « carte » avec payin ouvert
   (SasPay peut encore la refuser si les paiements par carte ne sont pas activés pour la boutique : voir le diagnostic). */
let ratesCache: { at: number; open: Record<string, boolean> | null } = { at: 0, open: null };
async function openMethods(): Promise<Record<string, boolean> | null> {
  if (ratesCache.open && Date.now() - ratesCache.at < 600000) return ratesCache.open;
  const r = await sp('/pricing/my-rates/');
  const list = Array.isArray(r.data) ? r.data : Array.isArray(r.data?.results) ? r.data.results : null;
  if (!r.ok || !list) return null;   // SasPay injoignable : on ne bloque pas (la session elle-même dira si le moyen est fermé)
  const open = { mtn_momo: false, airtel_money: false, card: false };
  for (const x of list) {
    if (!x?.payin?.available) continue;
    const code = `${x.network_code || ''} ${x.network_name || ''}`.toLowerCase();
    const cg = String(x.country_code || '').toUpperCase() === COUNTRY;
    if (cg && /mtn/.test(code)) open.mtn_momo = true;
    else if (cg && /airtel/.test(code)) open.airtel_money = true;
    else if (/card|carte|visa|master/.test(code)) open.card = true;
  }
  ratesCache = { at: Date.now(), open };
  return open;
}

/* ---------- Création d'une session de paiement ---------- */
async function staffRole(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.startsWith('sb_')) return null;
  const { data: who } = await admin.auth.getUser(token); if (!who?.user) return null;
  const { data: me } = await admin.from('profiles').select('role,is_active').eq('id', who.user.id).maybeSingle();
  return me?.is_active ? String(me.role) : null;
}
async function hookOk(req: Request) {
  const h = req.headers.get('x-myra-hook') || ''; if (!h) return false;
  const { data } = await admin.from('push_config').select('hook_secret').limit(1).maybeSingle();
  return same(h, String(data?.hook_secret || ''));
}

async function start(input: Record<string, unknown>) {
  const method = String(input.method || '');
  const { data: sh } = await admin.from('shop_settings').select('saspay_enabled,saspay_methods,is_open').limit(1).maybeSingle();
  if (!sh?.saspay_enabled) throw new Pub('Le paiement en ligne n’est pas encore ouvert. Choisissez le paiement à la livraison.', 503);
  if (!METHODS[method] || !(sh.saspay_methods || []).includes(method)) throw new Pub('Ce moyen de paiement n’est pas disponible en ligne.');
  const open = await openMethods();
  if (open && !open[method]) throw new Pub(`${METHODS[method]} n’est pas encore disponible en ligne. Choisissez un autre moyen ou le paiement à la livraison.`, 503);

  // 1. Ce qu'il faut payer, lu dans la base
  let order: any = null, link: any = null;
  if (input.retry) {
    const { data: prev } = await admin.from('saspay_payments').select('order_id,link_id').eq('public_token', String(input.retry)).maybeSingle();
    if (!prev) throw new Pub('Paiement introuvable.', 404);
    if (prev.order_id) order = (await admin.from('customer_orders').select('id,order_number,total,status,payment_status,created_at,customers(full_name,phone)').eq('id', prev.order_id).maybeSingle()).data;
    else if (prev.link_id) link = (await admin.from('payment_links').select('id,token,label,amount,status,expires_at,phone,customers(full_name,phone)').eq('id', prev.link_id).maybeSingle()).data;
  } else if (input.link_token) {
    if (!/^[0-9a-f]{32}$/.test(String(input.link_token))) throw new Pub('Lien de paiement invalide.');
    link = (await admin.from('payment_links').select('id,token,label,amount,status,expires_at,phone,customers(full_name,phone)').eq('token', String(input.link_token)).maybeSingle()).data;
  } else {
    const number = String(input.order_number || '').trim().toUpperCase();
    if (number.length < 4 || digits(input.phone).length < 8) throw new Pub('Commande introuvable.', 404);
    order = (await admin.from('customer_orders').select('id,order_number,total,status,payment_status,created_at,customers(full_name,phone)').eq('order_number', number).maybeSingle()).data;
    if (order && digits(input.phone).slice(-8) !== digits(order.customers?.phone).slice(-8)) order = null;   // même contrôle que le suivi de commande
    if (!order) throw new Pub('Commande introuvable.', 404);
  }
  let amount = 0, label = '', name = 'Client', phone = '', orderId: string | null = null, linkId: string | null = null, back = '';
  if (order) {
    if (order.payment_status === 'paid') throw new Pub('Cette commande est déjà payée. Merci !', 409);
    if (order.status === 'cancelled') throw new Pub('Cette commande a été annulée.', 409);
    if (order.status === 'converted') throw new Pub('Cette commande est déjà facturée : demandez-nous un lien de paiement sur WhatsApp.', 409);
    if (Date.now() - new Date(order.created_at).getTime() > 7 * 86400e3) throw new Pub('Commande trop ancienne pour un paiement en ligne : écrivez-nous sur WhatsApp.', 409);
    amount = Math.round(Number(order.total)); label = order.order_number; orderId = order.id;
    name = order.customers?.full_name || name; phone = order.customers?.phone || '';
  } else if (link) {
    if (link.status === 'paid') throw new Pub('Ce paiement est déjà réglé. Merci !', 409);
    if (link.status === 'cancelled' || new Date(link.expires_at) < new Date()) throw new Pub('Ce lien de paiement n’est plus valable.', 410);
    amount = Math.round(Number(link.amount)); label = link.label; linkId = link.id;
    name = link.customers?.full_name || name; phone = link.phone || link.customers?.phone || ''; back = link.token;
  } else throw new Pub('Paiement introuvable.', 404);
  if (!(amount >= 100)) throw new Pub('Montant trop faible pour un paiement en ligne.');

  // 2. Anti-abus : 5 sessions au plus par commande / lien en 10 minutes
  const since = new Date(Date.now() - 600000).toISOString();
  const q = admin.from('saspay_payments').select('id', { count: 'exact', head: true }).gte('created_at', since);
  const { count } = await (orderId ? q.eq('order_id', orderId) : q.eq('link_id', linkId!));
  if ((count || 0) >= 5) throw new Pub('Trop de tentatives : patientez quelques minutes avant de réessayer.', 429);

  // 3. Une session encore ouverte pour le même montant et le même moyen est réutilisée (pas de doublon)
  const prevQ = admin.from('saspay_payments').select('id,public_token,checkout_url,session_id,transaction_id,amount,currency,method_requested,status,created_at')
    .eq('method_requested', method).eq('amount', amount).eq('status', 'PENDING').gte('created_at', new Date(Date.now() - 40 * 60000).toISOString()).order('created_at', { ascending: false }).limit(1);
  const { data: prev } = await (orderId ? prevQ.eq('order_id', orderId) : prevQ.eq('link_id', linkId!));
  if (prev?.[0]?.checkout_url) {
    const r = await refresh(prev[0] as Row);
    if (r.status === 'SUCCESS') throw new Pub('Ce paiement est déjà réglé. Merci !', 409);
    if (r.status === 'PENDING') return { url: prev[0].checkout_url, token: prev[0].public_token, reused: true };
  }

  // 4. Nouvelle session hébergée SasPay
  const email = String(input.email || '').trim().toLowerCase();
  let customerEmail = EMAIL.test(email) ? email : '';
  if (!customerEmail) { const { data: cs } = await admin.from('company_settings').select('email').order('created_at').limit(1).maybeSingle(); customerEmail = EMAIL.test(String(cs?.email || '')) ? String(cs!.email) : ''; }
  if (!customerEmail) throw new Pub('Indiquez votre adresse e-mail pour payer en ligne.');
  const id = 'SPY' + randHex(8).toUpperCase(); const token = randHex(16);
  const payload = {
    amount: amountStr(amount), currency: CUR, country: COUNTRY,
    description: `${orderId ? 'Commande' : 'Paiement'} ${label} · Les Saveurs de Myra`.slice(0, 120),
    customer_email: customerEmail, customer_name: String(name).slice(0, 120), customer_phone: intlPhone(phone),
    return_url: `${SITE}/paiement.html?t=${token}`,
    metadata: { myra_ref: id, order_number: orderId ? label : null, payment_link: back || null, method, source: 'les-saveurs-de-myra' },
    expires_at: new Date(Date.now() + 60 * 60000).toISOString(),
  };
  const r = await sp('/checkout-sessions/', { method: 'POST', body: JSON.stringify(payload) });
  if (!r.ok || !r.data?.id || !r.data?.checkout_url) {
    console.error('checkout-sessions', r.status, r.error || '', r.ok ? 'réponse sans checkout_url' : '');
    if (r.status === 401) throw new Pub('Le paiement en ligne est momentanément indisponible (configuration). Payez à la livraison ou écrivez-nous.', 503);
    if (r.status === 429) throw new Pub('Le service de paiement est très sollicité : réessayez dans une minute.', 429);
    throw new Pub('Le paiement en ligne est momentanément indisponible. Réessayez ou payez à la livraison.', 502);
  }
  const { error } = await admin.from('saspay_payments').insert({
    id, public_token: token, session_id: r.data.id, checkout_url: r.data.checkout_url, order_id: orderId, link_id: linkId, method_requested: method,
    amount, currency: CUR, status: 'PENDING', customer_name: String(name).slice(0, 120), customer_phone: phone ? intlPhone(phone) : null,
    raw: { session: { id: r.data.id, slug: r.data.slug || null, status: r.data.status || 'PENDING', expires_at: payload.expires_at } },
  });
  if (error) { console.error('insert saspay_payments', error.message); throw new Pub('Le paiement en ligne est momentanément indisponible.', 500); }
  if (orderId) await admin.from('customer_orders').update({ payment_method: method, updated_at: new Date().toISOString() }).eq('id', orderId).neq('payment_status', 'paid');
  return { url: r.data.checkout_url, token };
}

/* ---------- État d'un paiement pour la page de retour ---------- */
async function publicStatus(token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Pub('Lien de paiement invalide.');
  const { data: row } = await admin.from('saspay_payments').select('id,session_id,transaction_id,transaction_reference,amount,currency,method_requested,method,status,status_detail,paid_at,created_at,customer_name,order_id,link_id,last_checked_at,customer_orders(order_number,status,fulfillment),payment_links(label,token)').eq('public_token', token).maybeSingle();
  if (!row) throw new Pub('Paiement introuvable.', 404);
  let st = row.status;
  // Revérification au plus toutes les 4 secondes par paiement (limite SasPay : 300 appels / minute)
  if (['PENDING', 'FAILED'].includes(st) && (!row.last_checked_at || Date.now() - new Date(row.last_checked_at).getTime() > 4000)) st = (await refresh(row as unknown as Row)).status;
  const { data: fresh } = await admin.from('saspay_payments').select('status,status_detail,paid_at,transaction_reference,method').eq('id', row.id).maybeSingle();
  const o = (row as any).customer_orders, l = (row as any).payment_links;
  const { data: sh } = await admin.from('shop_settings').select('saspay_methods,whatsapp').limit(1).maybeSingle();
  return {
    status: fresh?.status || st, detail: fresh?.status_detail || null, amount: Number(row.amount), currency: 'FCFA',
    method: fresh?.method || row.method_requested, method_label: METHODS[fresh?.method || row.method_requested] || 'Paiement en ligne',
    paid_at: fresh?.paid_at || null, reference: fresh?.transaction_reference || null, created_at: row.created_at,
    customer: String(row.customer_name || '').split(' ')[0] || null,
    order_number: o?.order_number || null, fulfillment: o?.fulfillment || null, label: l?.label || null, link_token: l?.token || null,
    methods: sh?.saspay_methods || [], whatsapp: sh?.whatsapp || null,
  };
}

/* ---------- Webhook SasPay ----------
   • SASPAY_WEBHOOK_SECRET configuré : signature HMAC SHA-256 de « timestamp.corps brut » obligatoire (±300 s), sinon 401.
   • Pas encore de secret : SasPay teste l'adresse au moment où l'on crée le webhook, AVANT que son secret existe. On répond donc
     200 (accusé de réception) pour que la création aboutisse.
   Dans les deux cas, le contenu reçu n'est JAMAIS cru sur parole : il sert seulement à retrouver un paiement existant, dont l'état
   est ensuite redemandé à l'API SasPay (refresh). Sans signature, au plus une revérification toutes les 15 secondes par paiement.
   Réponse immédiate (2xx) puis traitement en tâche de fond, comme le demande SasPay ; traitement idempotent (saspay_apply). */
const later = (p: Promise<unknown>) => {
  const q = p.catch(e => console.error('webhook', (e as Error).message));
  const rt = (globalThis as any).EdgeRuntime;
  if (rt && typeof rt.waitUntil === 'function') { rt.waitUntil(q); return null; }
  return q;
};
async function signatureError(req: Request, raw: string) {
  const ts = req.headers.get('X-Webhook-Timestamp') || '', sig = (req.headers.get('X-Webhook-Signature') || '').trim().toLowerCase();
  if (!sig) return 'Signature absente';
  if (!/^\d{9,11}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return 'Horodatage invalide';
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${ts}.${raw}`)));
  const expected = Array.from(mac, b => b.toString(16).padStart(2, '0')).join('');
  return same(expected, sig) ? '' : 'Signature invalide';
}
const ROW = 'id,session_id,transaction_id,amount,currency,method_requested,status,created_at,last_checked_at';
async function webhook(req: Request, raw: string) {
  const signed = !!HOOK_SECRET;
  if (signed) { const bad = await signatureError(req, raw); if (bad) { console.warn('webhook refusé :', bad); return json({ error: bad }, 401); } }
  let ev: any = {}; try { ev = raw ? JSON.parse(raw) : {}; } catch { ev = {}; }
  const event = String(ev?.event || req.headers.get('X-Webhook-Event') || '').slice(0, 60);
  console.log('webhook', event || '(sans événement)', signed ? 'signé' : 'sans secret');
  // webhook.test, settlement.*, wallet_transfer.* ou appel de contrôle : simple accusé de réception
  if (!/^transaction\./.test(event)) return json({ received: true });
  const d = ev?.data || {};
  const ids = [...new Set([d.id, d.transaction_id, d.transaction, d.checkout_session, d.checkout_session_id, d.session_id].map(x => String(x ?? '')).filter(x => UUID.test(x)))];
  const ref = String(d.metadata?.myra_ref || ''), txRef = String(d.reference || '');
  const ors: string[] = [];
  if (ids.length) ors.push(`transaction_id.in.(${ids.join(',')})`, `session_id.in.(${ids.join(',')})`);
  if (/^SPY[0-9A-F]{16}$/.test(ref)) ors.push(`id.eq.${ref}`);
  if (/^[A-Za-z0-9_-]{4,64}$/.test(txRef)) ors.push(`transaction_reference.eq.${txRef}`);
  const job = (async () => {
    let rows: any[] = [];
    if (ors.length) rows = (await admin.from('saspay_payments').select(ROW).or(ors.join(',')).limit(3)).data || [];
    // Transaction pas encore rattachée chez nous (le client est encore sur la page SasPay) : on revérifie les paiements en attente récents
    if (!rows.length) rows = (await admin.from('saspay_payments').select(ROW).eq('status', 'PENDING')
      .gte('created_at', new Date(Date.now() - 2 * 3600e3).toISOString()).order('created_at', { ascending: false }).limit(5)).data || [];
    for (const r of rows) {
      if ((!signed || !ors.length) && r.last_checked_at && Date.now() - new Date(r.last_checked_at).getTime() < 15000) continue;
      await refresh(r as Row);
    }
  })();
  const wait = later(job); if (wait) await wait;
  return json({ received: true });
}
const isHookCall = (req: Request, url: URL) => url.searchParams.has('hook') || req.headers.has('X-Webhook-Signature') || req.headers.has('X-Webhook-Event') || req.headers.has('X-Webhook-Timestamp');

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  // Contrôle d'adresse (navigateur, tableau de bord SasPay) : la fonction répond, sans rien révéler
  if (req.method === 'GET' || req.method === 'HEAD') return req.method === 'HEAD' ? new Response(null, { status: 200, headers: CORS }) : json({ ok: true, service: 'myra-saspay' });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const raw = await req.text();
  let input: Record<string, unknown> = {}; try { const v = raw ? JSON.parse(raw) : {}; input = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { input = {}; }
  // Webhook : adresse « ?hook=1 », en-têtes X-Webhook-* ou corps { event, data } sans « action » (adresse saisie sans ?hook=1)
  if (isHookCall(req, url) || (!input.action && typeof input.event === 'string')) {
    try { return await webhook(req, raw); } catch (e) { console.error('webhook', (e as Error).message); return json({ received: false }, 500); }
  }
  try {
    if (input.action === 'config') return json({ configured: !!KEY, webhook: !!HOOK_SECRET, open: KEY ? await openMethods() : null });
    if (!KEY) return json({ error: 'Le paiement en ligne n’est pas encore configuré.' }, 503);
    if (input.action === 'start') return json(await start(input));
    if (input.action === 'status') return json(await publicStatus(String(input.token || '')));

    // Réservé à l'équipe (propriétaire, administrateurs, gérant, comptable) ou à la base (pg_cron, x-myra-hook)
    const hook = await hookOk(req); const role = hook ? 'system' : await staffRole(req);
    if (!hook && !['owner', 'admin', 'manager', 'accountant'].includes(String(role))) return json({ error: 'Accès réservé à l’équipe.' }, 403);
    if (input.action === 'refresh') {
      const { data: row } = await admin.from('saspay_payments').select('id,session_id,transaction_id,amount,currency,method_requested,status,created_at').eq('id', String(input.id || '')).maybeSingle();
      if (!row) return json({ error: 'Paiement introuvable.' }, 404);
      return json(await refresh(row as Row));
    }
    if (input.action === 'sweep') {
      const { data: rows } = await admin.from('saspay_payments').select('id,session_id,transaction_id,amount,currency,method_requested,status,created_at,last_checked_at')
        .in('status', ['PENDING', 'FAILED']).gte('created_at', new Date(Date.now() - 48 * 3600e3).toISOString())
        .or(`last_checked_at.is.null,last_checked_at.lt.${new Date(Date.now() - 100000).toISOString()}`).order('created_at').limit(25);
      const out: Record<string, number> = {};
      for (const r of rows || []) { const s = (await refresh(r as Row)).status; out[s] = (out[s] || 0) + 1; }
      return json({ checked: (rows || []).length, ...out });
    }
    if (input.action === 'diagnose') {
      const mode = KEY.startsWith('sk_live_') ? 'live' : KEY.startsWith('sk_test_') ? 'test' : 'inconnu';
      const [c, rates, hooks, logs, subs] = await Promise.all([sp('/countries/'), sp('/pricing/my-rates/'), sp('/merchant-webhooks/?page_size=50'), sp('/webhook-logs/?page_size=5'), sp('/merchant-webhook-subscriptions/?page_size=100')]);
      const list = (x: any) => Array.isArray(x) ? x : Array.isArray(x?.results) ? x.results : [];
      // Webhooks déclarés chez SasPay vers CETTE fonction, événements abonnés et dernières livraisons (ni contenu, ni secret)
      const mine = list(hooks.data).filter((h: any) => /\/functions\/v1\/myra-saspay/.test(String(h?.url || '')));
      const webhooks = mine.map((h: any) => ({ active: !!h.is_active, environment: h.environment || null, with_hook_param: /[?&]hook=/.test(String(h.url || '')), created_at: h.created_at || null,
        events: subs.ok ? list(subs.data).filter((s: any) => String(s?.webhook || '') === String(h.id)).map((s: any) => String(s.event_type || '')).filter(Boolean) : null }));
      const deliveries = list(logs.data).filter((l: any) => /\/functions\/v1\/myra-saspay/.test(String(l?.url || ''))).slice(0, 5)
        .map((l: any) => ({ event: l.event_type || null, status: l.status || null, http_status: l.http_status ?? null, attempt: l.attempt ?? null, at: l.sent_at || l.created_at || null }));
      const countries = list(c.data); const r = list(rates.data);
      const cg = r.filter((x: any) => String(x.country_code || '').toUpperCase() === COUNTRY).map((x: any) => ({
        network_code: x.network_code, network_name: x.network_name, currency: x.currency,
        payin: !!x.payin?.available, otp_required: !!x.payin?.otp_required,
        fees: (x.payin?.tiers || []).map((t: any) => ({ min: t.min_amount, max: t.max_amount, percent: t.percent, fixed: t.fixed, floor: t.floor_amount, cap: t.cap_amount, mode: t.fee_charge_mode })),
      }));
      return json({
        key_mode: mode, api: API, webhook_secret: !!HOOK_SECRET, countries_status: c.status, rates_status: rates.status, open: await openMethods(),
        webhooks_status: hooks.status, webhooks, deliveries,
        congo_listed: countries.some((x: any) => String(x.iso_code || '').toUpperCase() === COUNTRY),
        congo_currency: countries.find((x: any) => String(x.iso_code || '').toUpperCase() === COUNTRY)?.default_currency || null,
        countries_with_rates: [...new Set(r.map((x: any) => x.country_code))], congo_networks: cg,
        payin_open: r.filter((x: any) => x.payin?.available).map((x: any) => `${x.country_code}:${x.network_code}:${x.currency}`),
        special: r.filter((x: any) => !countries.some((c: any) => c.iso_code === x.country_code)).map((x: any) => ({ country: x.country_code, country_name: x.country_name, network_code: x.network_code, network_name: x.network_name, currency: x.currency, payin: !!x.payin?.available })),
      });
    }
    return json({ error: 'Action inconnue' }, 400);
  } catch (e) {
    if (e instanceof Pub) return json({ error: e.message }, e.status);
    console.error('myra-saspay', (e as Error).message);
    return json({ error: 'Le paiement en ligne est momentanément indisponible.' }, 500);
  }
});
