-- 004_payments_delivery_messaging_returns.sql (PostgreSQL)

CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  requested_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('requested', 'approved', 'rejected', 'item_received', 'refund_pending', 'refunded')),
  reason TEXT NOT NULL,
  staff_note TEXT,
  refund_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (refund_amount_minor >= 0),
  restock_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_returns_order ON returns(order_id);

CREATE TABLE IF NOT EXISTS return_items (
  id TEXT PRIMARY KEY,
  return_id TEXT NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty > 0),
  condition_note TEXT
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('cod', 'manual_transfer', 'external_api')),
  provider_adapter TEXT NOT NULL,
  account_number TEXT,
  account_holder_name TEXT,
  qr_image_file_id TEXT REFERENCES uploaded_files(id) ON DELETE SET NULL,
  instructions_en TEXT,
  instructions_ar TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_method_id TEXT NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
  parent_transaction_id TEXT REFERENCES payment_transactions(id) ON DELETE SET NULL,
  return_id TEXT REFERENCES returns(id) ON DELETE SET NULL,
  provider_code TEXT NOT NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('charge', 'cod_collection', 'refund')),
  status TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL,
  transaction_reference TEXT,
  payer_account TEXT,
  payer_name TEXT,
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  rejection_reason TEXT,
  expires_at TIMESTAMPTZ,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_order ON payment_transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_status ON payment_transactions(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_tx_active_ref
  ON payment_transactions(provider_code, transaction_reference)
  WHERE transaction_reference IS NOT NULL AND status NOT IN ('declined', 'expired', 'cancelled');

CREATE TABLE IF NOT EXISTS payment_receipts (
  id TEXT PRIMARY KEY,
  payment_transaction_id TEXT NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
  uploaded_file_id TEXT NOT NULL REFERENCES uploaded_files(id) ON DELETE RESTRICT,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256_hex TEXT NOT NULL,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_tx ON payment_receipts(payment_transaction_id);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id TEXT PRIMARY KEY,
  provider_code TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  idempotency_key TEXT,
  signature_valid BOOLEAN NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processed', 'ignored_duplicate', 'rejected')),
  error_code TEXT,
  received_at TIMESTAMPTZ NOT NULL,
  UNIQUE (provider_code, provider_event_id)
);

CREATE TABLE IF NOT EXISTS delivery_zones (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  governorate TEXT,
  district TEXT,
  area TEXT,
  polygon_geojson TEXT,
  center_lat DOUBLE PRECISION,
  center_lng DOUBLE PRECISION,
  radius_km DOUBLE PRECISION,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_delivery_zones_branch ON delivery_zones(branch_id);

CREATE TABLE IF NOT EXISTS delivery_rules (
  id TEXT PRIMARY KEY,
  zone_id TEXT REFERENCES delivery_zones(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('flat', 'distance_per_km', 'weight_tiered', 'free_threshold')),
  base_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (base_fee_minor >= 0),
  per_km_minor BIGINT NOT NULL DEFAULT 0 CHECK (per_km_minor >= 0),
  per_kg_minor BIGINT NOT NULL DEFAULT 0 CHECK (per_kg_minor >= 0),
  free_above_minor BIGINT CHECK (free_above_minor IS NULL OR free_above_minor >= 0),
  urgent_surcharge_minor BIGINT NOT NULL DEFAULT 0 CHECK (urgent_surcharge_minor >= 0),
  min_order_minor BIGINT NOT NULL DEFAULT 0 CHECK (min_order_minor >= 0),
  max_weight_grams INTEGER CHECK (max_weight_grams IS NULL OR max_weight_grams >= 0),
  priority INTEGER NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_delivery_rules_branch ON delivery_rules(branch_id);

CREATE TABLE IF NOT EXISTS couriers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  vehicle_type TEXT NOT NULL,
  plate_number TEXT,
  national_id TEXT,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  location_sharing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  active_order_count INTEGER NOT NULL DEFAULT 0 CHECK (active_order_count >= 0),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_couriers_branch ON couriers(branch_id);

CREATE TABLE IF NOT EXISTS courier_assignments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  courier_id TEXT NOT NULL REFERENCES couriers(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('assigned', 'accepted', 'rejected', 'timed_out', 'picked_up', 'in_transit', 'arrived', 'delivered', 'failed')),
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL,
  accept_deadline_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ,
  reject_reason TEXT,
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  failure_reason TEXT,
  cod_collected_minor BIGINT CHECK (cod_collected_minor IS NULL OR cod_collected_minor >= 0),
  pod_type TEXT NOT NULL DEFAULT 'none' CHECK (pod_type IN ('otp', 'signature', 'photo', 'none')),
  pod_otp_hash TEXT,
  pod_signature_data TEXT,
  pod_file_id TEXT REFERENCES uploaded_files(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_courier_assignments_order ON courier_assignments(order_id);
CREATE INDEX IF NOT EXISTS idx_courier_assignments_courier ON courier_assignments(courier_id);
CREATE INDEX IF NOT EXISTS idx_courier_assignments_status_deadline ON courier_assignments(status, accept_deadline_at);

CREATE TABLE IF NOT EXISTS courier_locations (
  id TEXT PRIMARY KEY,
  courier_id TEXT NOT NULL REFERENCES couriers(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy_meters DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_courier_locations_order ON courier_locations(order_id);

CREATE TABLE IF NOT EXISTS order_messages (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sender_type TEXT NOT NULL CHECK (sender_type IN ('customer', 'guest', 'courier', 'staff', 'system')),
  sender_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'whatsapp')),
  body TEXT NOT NULL,
  whatsapp_template_name TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_order_messages_order ON order_messages(order_id);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  body_en TEXT NOT NULL,
  body_ar TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);

CREATE TABLE IF NOT EXISTS notification_jobs (
  id TEXT PRIMARY KEY,
  dedup_key TEXT UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'web_push', 'email', 'sms', 'whatsapp')),
  recipient TEXT NOT NULL,
  template_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  last_error TEXT,
  delivery_meta_json TEXT,
  next_run_at TIMESTAMPTZ NOT NULL,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notification_jobs_claim ON notification_jobs(status, next_run_at);
