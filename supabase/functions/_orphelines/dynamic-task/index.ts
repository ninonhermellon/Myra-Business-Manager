// V64 (audit) : fonction « dynamic-task » (myra-saspay-checkout) RETIRÉE.
// L'ancienne version créait un paiement SasPay avec le montant envoyé par le navigateur : n'importe quel compte connecté
// pouvait donc fabriquer un lien de paiement « Les Saveurs de Myra » du montant de son choix.
// Elle n'était utilisée par aucune page du site. Les paiements en ligne passent par myra-saspay, qui calcule le montant
// à partir de la commande enregistrée et le revérifie auprès de SasPay.
// Code d'origine conservé dans supabase/functions/_orphelines/originaux/dynamic-task.ts (retour arrière possible).

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

Deno.serve((req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  return new Response(JSON.stringify({ error: 'Cette fonction n’est plus utilisée. Les paiements en ligne passent par la boutique (myra-saspay).' }),
    { status: 410, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
