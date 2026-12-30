CREATE TABLE IF NOT EXISTS loyalty_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  myra_id UUID NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('product', 'customer', 'receipt')),
  loyalty_id TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(myra_id, entity_type),
  UNIQUE(loyalty_id, entity_type)
);

CREATE TABLE IF NOT EXISTS processed_webhooks (
  webhook_id TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ DEFAULT NOW()
);
