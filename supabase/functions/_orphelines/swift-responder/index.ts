// V64 (audit) : fonction « swift-responder » (myra-ai-assistant), réservée à la direction.
// Avant : tout compte connecté, même inscrit librement et jamais activé, pouvait utiliser l'IA (coût Groq à vos frais).
// Maintenant : seul un compte actif de rôle propriétaire, administrateur ou gérant peut l'utiliser. Le reste du code est inchangé.
// L'application utilise myra-assistant (autre fonction) ; celle-ci reste disponible au cas où vous l'utilisez ailleurs.
// Code d'origine : supabase/functions/_orphelines/originaux/swift-responder.ts

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function staffRole(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token.startsWith('sb_')) return null;
  const { data: who } = await admin.auth.getUser(token); if (!who?.user) return null;
  const { data: me } = await admin.from('profiles').select('role,is_active').eq('id', who.user.id).maybeSingle();
  return me?.is_active ? String(me.role) : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
    if (!['owner', 'admin', 'manager'].includes(String(await staffRole(req)))) return json({ error: 'Accès réservé à la direction.' }, 403);
    const groqApiKey = Deno.env.get('GROQ_API_KEY');
    if (!groqApiKey) throw new Error('Clé API Groq non configurée');
    const { message, history = [], context = {} } = await req.json();
    if (typeof message !== 'string' || message.trim().length === 0 || message.length > 4000) return json({ error: 'Message invalide' }, 400);
    const ctx = JSON.stringify(context ?? {}).slice(0, 20000);
    const systemPrompt = `
Tu es MYRA AI, l'assistant intelligent de
Myra Business Manager.

Tu assistes le responsable de Les Saveurs de Myra
dans la gestion de son entreprise.

Tes missions :
- Analyser les ventes et le chiffre d'affaires.
- Aider à la gestion des stocks.
- Analyser les dépenses et les finances.
- Aider à la planification de la production.
- Fournir des recommandations pertinentes.
- Répondre exclusivement en français.

Règles :
- Sois professionnel, précis et clair.
- Utilise les données fournies par l'ERP.
- N'invente jamais de chiffres.
- Si des données manquent, indique-le.
- Ne prétends pas avoir effectué une opération.
- Ne modifie jamais directement les données ERP.
- Les montants sont exprimés en FCFA.

CONTEXTE ERP :
${ctx}
`;
    const safeHistory = Array.isArray(history)
      ? history.filter((i: any) => ['user', 'assistant'].includes(i?.role) && typeof i?.content === 'string').slice(-10).map((i: any) => ({ role: i.role, content: i.content.slice(0, 4000) }))
      : [];
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-oss-20b', messages: [{ role: 'system', content: systemPrompt }, ...safeHistory, { role: 'user', content: message }], max_completion_tokens: 1500 }),
    });
    if (!response.ok) { console.error('Groq : réponse', response.status); return json({ error: 'Erreur lors de la génération IA' }, 502); }
    const result = await response.json();
    return json({ answer: result.choices?.[0]?.message?.content ?? 'Je n’ai pas pu générer de réponse.' });
  } catch (_e) {
    console.error('Myra AI : erreur interne');
    return json({ error: 'Une erreur interne est survenue.' }, 500);
  }
});
