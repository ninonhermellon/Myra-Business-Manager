// V64 (audit) : test de connexion SasPay, déployé sous deux noms (« clever-worker » et « swift-handler »).
// Avant : tout compte connecté, même jamais activé, pouvait l'appeler.
// Maintenant : réservé au propriétaire et aux administrateurs. La réponse ne contient que « réussie » ou « échec », jamais la clé.
// Code d'origine : supabase/functions/_orphelines/originaux/clever-worker_et_swift-handler.ts

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const SASPAY_BASE_URL = 'https://api.saspay.me/api/v1';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });

async function staffRole(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.startsWith('sb_')) return null;
  const { data: who } = await admin.auth.getUser(token); if (!who?.user) return null;
  const { data: me } = await admin.from('profiles').select('role,is_active').eq('id', who.user.id).maybeSingle();
  return me?.is_active ? String(me.role) : null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  if (!['owner', 'admin'].includes(String(await staffRole(req)))) return json({ success: false, message: 'Accès réservé au propriétaire.' }, 403);
  const apiKey = Deno.env.get('SASPAY_API_KEY');
  if (!apiKey) return json({ success: false, message: 'SASPAY_API_KEY non configuree' }, 500);
  try {
    const response = await fetch(`${SASPAY_BASE_URL}/pricing/my-rates/`, { method: 'GET', headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } });
    if (!response.ok) return json({ success: false, message: 'Echec de connexion SasPay', http_status: response.status }, 502);
    return json({ success: true, message: 'Connexion SasPay reussie' });
  } catch {
    return json({ success: false, message: 'Erreur reseau SasPay' }, 502);
  }
});
