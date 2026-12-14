// ORIGINAL commun (version 3) des fonctions « clever-worker » et « swift-handler » (nom affiché « saspay-config-check »),
// conservé pour un retour arrière. Les deux fonctions avaient exactement ce code : un test de connexion à SasPay.
// Problème : tout compte connecté, même jamais activé, pouvait l'appeler.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SASPAY_BASE_URL = "https://api.saspay.me/api/v1";

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { "Content-Type": "application/json" } });
  }
  const apiKey = Deno.env.get("SASPAY_API_KEY");
  if (!apiKey) {
    return new Response(JSON.stringify({ success: false, message: "SASPAY_API_KEY non configuree" }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  try {
    const response = await fetch(`${SASPAY_BASE_URL}/pricing/my-rates/`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    if (!response.ok) {
      return new Response(JSON.stringify({ success: false, message: "Echec de connexion SasPay", http_status: response.status }), { status: 502, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ success: true, message: "Connexion SasPay reussie" }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch {
    return new Response(JSON.stringify({ success: false, message: "Erreur reseau SasPay" }), { status: 502, headers: { "Content-Type": "application/json" } });
  }
});
