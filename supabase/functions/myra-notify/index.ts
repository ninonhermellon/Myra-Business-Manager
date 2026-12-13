// LSM Business Manager V48 — Envoi automatique des messages clients (mode « automatique » dans Messages clients › Réglages).
// Appelée toutes les 10 minutes par la base (tâche programmée) quand des messages attendent.
// Canal WhatsApp (API WhatsApp Business de Meta) — secrets : WHATSAPP_TOKEN, WHATSAPP_PHONE_ID,
//   WHATSAPP_NOTIFY_TEMPLATE (modèle approuvé par Meta avec UNE variable {{1}} = le texte du message, ex.
//   « Message de Les saveurs de Myra : {{1}} Merci de votre confiance. »), WHATSAPP_LANG (fr).
// Canal SMS (Twilio) — secrets : TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM (numéro ou nom d'expéditeur).
// Sans ces secrets, rien n'est envoyé : les messages restent dans la file et s'envoient en un toucher depuis l'application.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-myra-hook', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const WA_TOKEN = Deno.env.get('WHATSAPP_TOKEN') || '', WA_PHONE = Deno.env.get('WHATSAPP_PHONE_ID') || '';
const WA_TPL = Deno.env.get('WHATSAPP_NOTIFY_TEMPLATE') || '', WA_LANG = Deno.env.get('WHATSAPP_LANG') || 'fr';
const TW_SID = Deno.env.get('TWILIO_ACCOUNT_SID') || '', TW_TOKEN = Deno.env.get('TWILIO_AUTH_TOKEN') || '', TW_FROM = Deno.env.get('TWILIO_FROM') || '';
const ready = { whatsapp: !!(WA_TOKEN && WA_PHONE && WA_TPL), sms: !!(TW_SID && TW_TOKEN && TW_FROM) };
const msisdn = (p: string) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.length === 9 && d.startsWith('0')) d = '242' + d; return d.length >= 11 ? d : ''; };
function same(a: string, b: string) { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function sendWhatsApp(to: string, text: string) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: WA_TPL, language: { code: WA_LANG }, components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s*\n+\s*/g, ' ').slice(0, 1000) }] }] } }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(out?.error?.message || r.status));
}
async function sendSms(to: string, text: string) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TW_SID}/Messages.json`, { method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${TW_SID}:${TW_TOKEN}`), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: '+' + to, From: TW_FROM, Body: text.slice(0, 600) }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(out?.message || r.status));
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let input: Record<string, unknown> = {}; try { input = await req.json(); } catch { return json({ error: 'Requête invalide' }, 400); }
  try {
    if (input.action === 'config') return json(ready);
    if (input.action !== 'flush') return json({ error: 'Action inconnue' }, 400);
    const { data: cfg } = await admin.from('push_config').select('hook_secret').limit(1).maybeSingle();
    if (!same(req.headers.get('x-myra-hook') || '', cfg?.hook_secret || '')) return json({ error: 'Non autorisé' }, 401);
    const { data: s } = await admin.from('message_settings').select('mode,channel').limit(1).maybeSingle();
    if (s?.mode !== 'auto') return json({ sent: 0, reason: 'manual_mode' });
    const channel = s.channel === 'sms' ? 'sms' : 'whatsapp';
    if (!ready[channel]) return json({ sent: 0, reason: 'not_configured', channel });
    const { data: list } = await admin.from('customer_messages').select('id,phone,body').eq('status', 'pending').order('created_at').limit(30);
    let sent = 0, failed = 0;
    for (const m of list || []) {
      const to = msisdn(m.phone);
      if (!to) { await admin.from('customer_messages').update({ status: 'failed', error: 'Numéro invalide' }).eq('id', m.id); failed++; continue; }
      try {
        if (channel === 'sms') await sendSms(to, m.body); else await sendWhatsApp(to, m.body);
        await admin.from('customer_messages').update({ status: 'sent', channel: channel + '_api', sent_at: new Date().toISOString(), error: null }).eq('id', m.id); sent++;
      } catch (e) {
        await admin.from('customer_messages').update({ status: 'failed', channel: channel + '_api', error: String((e as Error).message || e).slice(0, 300) }).eq('id', m.id); failed++;
      }
    }
    return json({ sent, failed });
  } catch (e) { console.error(e); return json({ error: String((e as Error).message || e) }, 500); }
});
