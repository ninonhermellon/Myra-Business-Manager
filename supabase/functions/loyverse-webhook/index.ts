import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(supabaseUrl, supabaseServiceKey);

serve(async (req) => {
  try {
    const payload = await req.json();
    const webhookId = payload.event_id || crypto.randomUUID();

    const { data: existing } = await supabase
      .from("processed_webhooks")
      .select("webhook_id")
      .eq("webhook_id", webhookId)
      .single();

    if (existing) {
      return new Response(JSON.stringify({ status: "already_processed" }), { status: 200 });
    }

    // Ici, vous ajouterez la logique de mapping métier (ex: mise à jour client)
    // if (payload.type === "customer.updated") { ... }

    await supabase.from("processed_webhooks").insert({ webhook_id: webhookId });

    return new Response(JSON.stringify({ status: "success" }), { 
      status: 200, 
      headers: { "Content-Type": "application/json" } 
    });
  } catch (error) {
    console.error("Webhook error:", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
});
