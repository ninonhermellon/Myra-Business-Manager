// ORIGINAL (version 5) de la fonction « dynamic-task » (nom affiché « myra-saspay-checkout »), conservé pour un retour arrière.
// NE PAS REDÉPLOYER TEL QUEL : le montant du paiement est lu dans la requête du navigateur (body.amount),
// ce qui est contraire à la règle « ne jamais faire confiance au montant envoyé par le navigateur ».
// Le site utilise myra-saspay, qui calcule le montant à partir de la commande enregistrée et le vérifie auprès de SasPay.

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const SASPAY_API_URL = "https://api.saspay.me/api/v1/checkout-sessions/";

const APP_URL = Deno.env.get("APP_URL") || "https://lessaveursdemyra.vercel.app";
const SASPAY_API_KEY = Deno.env.get("SASPAY_API_KEY");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Méthode non autorisée. Utilisez POST." }, 405);
  }
  try {
    if (!SASPAY_API_KEY) {
      return jsonResponse({ error: "La clé SASPAY_API_KEY n'est pas configurée dans Supabase." }, 500);
    }
    const body = await req.json();
    const amount = Number(body.amount);
    const customerEmail = body.customer_email;
    const customerName = body.customer_name;
    const customerPhone = body.customer_phone;
    const orderId = body.order_id;
    if (!Number.isFinite(amount) || amount <= 0) {
      return jsonResponse({ error: "Le montant du paiement est invalide." }, 400);
    }
    if (!customerEmail || !customerName) {
      return jsonResponse({ error: "L'adresse email et le nom du client sont obligatoires." }, 400);
    }
    const payload = {
      amount: Number(amount.toFixed(2)),
      currency: "XAF",
      country: "CG",
      customer_email: customerEmail,
      customer_name: customerName,
      customer_phone: customerPhone || "",
      description: `Paiement commande Les Saveurs de Myra ${orderId || ""}`,
      return_url: `${APP_URL}/?payment=return`,
      metadata: { order_id: orderId || "", source: "les-saveurs-de-myra" },
    };
    const response = await fetch(SASPAY_API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${SASPAY_API_KEY}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const responseText = await response.text();
    let result: any;
    try { result = JSON.parse(responseText); } catch { result = { raw_response: responseText }; }
    if (!response.ok) {
      return jsonResponse({ error: "Erreur lors de la création du paiement SasPay.", status: response.status, response_data: result }, response.status);
    }
    const paymentData = result?.data ?? result;
    const checkoutUrl = paymentData?.checkout_url ?? paymentData?.checkoutUrl ?? paymentData?.payment_url ?? paymentData?.url;
    if (!checkoutUrl) {
      return jsonResponse({
        error: "SasPay n'a pas retourné de lien de paiement.",
        response_keys: typeof paymentData === "object" && paymentData !== null ? Object.keys(paymentData) : [],
        response_data: result,
      }, 502);
    }
    return jsonResponse({
      success: true,
      checkout_url: checkoutUrl,
      payment_id: paymentData?.id ?? paymentData?.payment_id ?? null,
      status: paymentData?.status ?? "PENDING",
      order_id: orderId || null,
    });
  } catch (error) {
    console.error("Erreur myra-saspay-checkout:", error);
    return jsonResponse({ error: "Une erreur interne est survenue.", details: error instanceof Error ? error.message : String(error) }, 500);
  }
});
