import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

serve(async (req) => {
  try {
    const payload = await req.json();
    const webhookId = payload.event_id || crypto.randomUUID();
    const { data: existing } = await supabase
      .from("processed_webhooks").select("webhook_id").eq("webhook_id", webhookId).single();
    if (existing) return new Response(JSON.stringify({ status: "already_processed" }), { status: 200 });
    await supabase.from("processed_webhooks").insert({ webhook_id: webhookId });
    return new Response(JSON.stringify({ status: "success" }), { status: 200 });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
});
