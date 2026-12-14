// ORIGINAL (version 5) de la fonction « swift-responder » (nom affiché « myra-ai-assistant »), conservé pour un retour arrière.
// Problème : tout compte connecté, même un compte inscrit librement et jamais activé, pouvait l'utiliser (coût Groq).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Méthode non autorisée" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const groqApiKey = Deno.env.get("GROQ_API_KEY");
    if (!groqApiKey) {
      throw new Error("Clé API Groq non configurée");
    }
    const { message, history = [], context = {} } = await req.json();
    if (typeof message !== "string" || message.trim().length === 0 || message.length > 4000) {
      return new Response(JSON.stringify({ error: "Message invalide" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const systemPrompt = `
Tu es MYRA AI, l'assistant intelligent de
Myra Business Manager V24.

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
${JSON.stringify(context)}
`;
    const safeHistory = Array.isArray(history)
      ? history
          .filter((item: any) => ["user", "assistant"].includes(item.role) && typeof item.content === "string")
          .slice(-10)
          .map((item: any) => ({ role: item.role, content: item.content.slice(0, 4000) }))
      : [];
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        messages: [{ role: "system", content: systemPrompt }, ...safeHistory, { role: "user", content: message }],
        max_completion_tokens: 1500,
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      console.error("Groq error:", errorText);
      return new Response(JSON.stringify({ error: "Erreur lors de la génération IA" }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const result = await response.json();
    const answer = result.choices?.[0]?.message?.content ?? "Je n'ai pas pu générer de réponse.";
    return new Response(JSON.stringify({ answer }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("Myra AI error:", error);
    return new Response(JSON.stringify({ error: "Une erreur interne est survenue." }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
