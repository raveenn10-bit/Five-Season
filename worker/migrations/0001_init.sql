-- FIVE SEASONS — Salon ERP, POS & Booking — authoritative Cloudflare D1 schema (v1)
-- Conventions: all instants are INTEGER epoch milliseconds (UTC); money is INTEGER cents (LKR);
-- every business table carries tenant_id; appointment intervals are half-open [start, end).

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  plan TEXT NOT NULL DEFAULT 'internal',
  custom_domain TEXT UNIQUE,
  feature_flags_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE branches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Colombo',
  opening_hours_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE settings (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (tenant_id, key)
);

-- ── Identity & access ────────────────────────────────────────────────
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  mfa_secret TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id, email)
);
CREATE TABLE roles (id TEXT PRIMARY KEY, label TEXT NOT NULL);
CREATE TABLE permissions (id TEXT PRIMARY KEY);
CREATE TABLE user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, role_id)
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,           -- sha256 of the opaque cookie token
  tenant_id TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('user','customer')),
  subject_id TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_subject ON sessions (subject_type, subject_id);
CREATE TABLE otp_challenges (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_otp_phone ON otp_challenges (tenant_id, phone, created_at);
CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- ── Staff ────────────────────────────────────────────────────────────
CREATE TABLE staff (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  branch_id TEXT REFERENCES branches(id),
  user_id TEXT REFERENCES users(id),
  slug TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role_title_en TEXT NOT NULL DEFAULT 'Stylist',
  role_title_si TEXT NOT NULL DEFAULT 'මෝස්තරකරු',
  bio_en TEXT NOT NULL DEFAULT '',
  bio_si TEXT NOT NULL DEFAULT '',
  specialties_json TEXT NOT NULL DEFAULT '[]',
  avatar_url TEXT NOT NULL DEFAULT '',
  phone TEXT,
  basic_salary_cents INTEGER NOT NULL DEFAULT 0,
  is_founder INTEGER NOT NULL DEFAULT 0,
  bookable_online INTEGER NOT NULL DEFAULT 1,
  calendar_color TEXT NOT NULL DEFAULT '#D0B386',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id, slug)
);
CREATE TABLE staff_shifts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute INTEGER NOT NULL,
  end_minute INTEGER NOT NULL,
  break_start_minute INTEGER,
  break_end_minute INTEGER,
  UNIQUE (staff_id, weekday)
);
CREATE TABLE staff_leaves (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'leave', -- leave | holiday | break
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('requested','approved','rejected')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_leaves_staff ON staff_leaves (tenant_id, staff_id, start_at);
CREATE TABLE staff_attendance (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  work_date TEXT NOT NULL,
  check_in_at INTEGER NOT NULL,
  check_out_at INTEGER,
  UNIQUE (staff_id, work_date)
);

-- ── Catalog & pricing ────────────────────────────────────────────────
CREATE TABLE service_categories (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_si TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, slug)
);
CREATE TABLE services (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES service_categories(id),
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_si TEXT NOT NULL,
  short_desc_en TEXT NOT NULL DEFAULT '',
  short_desc_si TEXT NOT NULL DEFAULT '',
  desc_en TEXT NOT NULL DEFAULT '',
  desc_si TEXT NOT NULL DEFAULT '',
  ritual_steps_json TEXT NOT NULL DEFAULT '[]',
  base_duration_minutes INTEGER NOT NULL DEFAULT 60,
  buffer_minutes INTEGER NOT NULL DEFAULT 0,
  base_price_cents INTEGER NOT NULL,
  price_label TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 0,
  deposit_cents INTEGER NOT NULL DEFAULT 0,
  requires_resource_id TEXT,
  bookable_online INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, slug)
);
CREATE TABLE staff_services (
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, service_id)
);
-- Versioned prices: standard, staff-specific and promotional. Never updated in place once used.
CREATE TABLE staff_service_prices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('standard','staff','promotion')),
  service_id TEXT NOT NULL REFERENCES services(id),
  staff_id TEXT REFERENCES staff(id),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  duration_minutes INTEGER,
  effective_from INTEGER NOT NULL,
  effective_to INTEGER,
  label TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_prices_service ON staff_service_prices (tenant_id, service_id, effective_from);
CREATE TABLE service_packages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  service_ids_json TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE resources (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'chair',
  active INTEGER NOT NULL DEFAULT 1
);

-- ── Customers ────────────────────────────────────────────────────────
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,          -- normalized 947XXXXXXXX
  email TEXT,
  birthday TEXT,                -- MM-DD only
  preferred_staff_id TEXT REFERENCES staff(id),
  preferred_language TEXT NOT NULL DEFAULT 'en',
  notes TEXT,
  merged_into_id TEXT REFERENCES customers(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX uq_customers_phone ON customers (tenant_id, phone) WHERE merged_into_id IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_customers_name ON customers (tenant_id, full_name);
CREATE TABLE customer_consents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  channel TEXT NOT NULL,        -- sms_transactional | sms_reminders | sms_marketing | birthday
  granted INTEGER NOT NULL,
  source TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);
CREATE INDEX idx_consents_customer ON customer_consents (customer_id, channel, recorded_at);

-- ── Booking engine ───────────────────────────────────────────────────
CREATE TABLE appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  branch_id TEXT,
  reference TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  channel TEXT NOT NULL CHECK (channel IN ('online','walk_in','phone','staff')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','checked_in','in_progress','completed','cancelled','no_show')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','deposit_paid','partially_paid','paid','refunded')),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  primary_staff_id TEXT NOT NULL REFERENCES staff(id),
  quoted_total_cents INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  manage_token_hash TEXT,
  recurrence_group_id TEXT,
  invoice_id TEXT,
  cancel_reason TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, reference),
  CHECK (end_at > start_at)
);
CREATE INDEX idx_appt_range ON appointments (tenant_id, start_at);
CREATE INDEX idx_appt_staff ON appointments (tenant_id, primary_staff_id, start_at);
CREATE INDEX idx_appt_customer ON appointments (tenant_id, customer_id, start_at);
CREATE TABLE appointment_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  service_id TEXT NOT NULL REFERENCES services(id),
  staff_id TEXT NOT NULL REFERENCES staff(id),
  service_name_snapshot TEXT NOT NULL,
  price_cents_snapshot INTEGER NOT NULL,
  price_rule_id TEXT,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE appointment_status_history (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor TEXT,
  note TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE booking_holds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  session_key TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  service_ids_json TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','consumed','released')),
  appointment_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_holds_expiry ON booking_holds (status, expires_at);

-- The double-booking guard: one row per (tenant, staff, atomic unit). A row belongs either to an
-- unexpired hold or to an appointment. Inserting a taken unit violates the UNIQUE constraint and
-- rolls back the whole D1 batch — so two concurrent bookings can never both succeed.
CREATE TABLE staff_slot_reservations (
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  unit INTEGER NOT NULL,
  hold_id TEXT,
  appointment_id TEXT,
  hold_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, staff_id, unit),
  CHECK ((hold_id IS NOT NULL) OR (appointment_id IS NOT NULL))
) WITHOUT ROWID;
CREATE INDEX idx_ssr_hold ON staff_slot_reservations (hold_id);
CREATE INDEX idx_ssr_appt ON staff_slot_reservations (appointment_id);
CREATE INDEX idx_ssr_expiry ON staff_slot_reservations (hold_expires_at) WHERE appointment_id IS NULL;
CREATE TABLE resource_slot_reservations (
  tenant_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  unit INTEGER NOT NULL,
  hold_id TEXT,
  appointment_id TEXT,
  hold_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, resource_id, unit)
) WITHOUT ROWID;
-- Guard table used to abort a batch when a precondition fails (CHECK always rejects inserted rows).
CREATE TABLE batch_guard (reason TEXT NOT NULL CHECK (reason = 'never'));
CREATE TABLE waitlist (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  service_id TEXT REFERENCES services(id),
  staff_id TEXT REFERENCES staff(id),
  preferred_date TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','booked','closed')),
  created_at INTEGER NOT NULL
);

-- ── Commission & payroll ─────────────────────────────────────────────
CREATE TABLE commission_rules (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('service','product')),
  item_id TEXT,
  staff_id TEXT,
  category_id TEXT,
  calc_type TEXT NOT NULL CHECK (calc_type IN ('percent','fixed')),
  value_bps INTEGER,
  fixed_cents INTEGER,
  effective_from INTEGER NOT NULL,
  effective_to INTEGER,
  label TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_comm_rules ON commission_rules (tenant_id, item_type, effective_from);
CREATE TABLE commission_ledger (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  invoice_id TEXT,
  invoice_item_id TEXT,
  refund_id TEXT,
  rule_id TEXT,
  rule_snapshot_json TEXT,
  basis TEXT NOT NULL,
  base_cents INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL, -- negative for reversals/adjustments down
  state TEXT NOT NULL CHECK (state IN ('pending','earned','approved','paid','reversed')),
  kind TEXT NOT NULL DEFAULT 'sale' CHECK (kind IN ('sale','reversal','adjustment')),
  payroll_item_id TEXT,
  note TEXT,
  approved_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_comm_staff ON commission_ledger (tenant_id, staff_id, created_at);
CREATE INDEX idx_comm_invoice ON commission_ledger (invoice_id);
CREATE TABLE payroll_periods (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  period TEXT NOT NULL,         -- YYYY-MM
  status TEXT NOT NULL CHECK (status IN ('draft','approved','paid','locked')),
  created_at INTEGER NOT NULL,
  approved_by TEXT,
  approved_at INTEGER,
  UNIQUE (tenant_id, period)
);
CREATE TABLE payroll_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  payroll_period_id TEXT NOT NULL REFERENCES payroll_periods(id),
  staff_id TEXT NOT NULL REFERENCES staff(id),
  basic_cents INTEGER NOT NULL,
  commission_cents INTEGER NOT NULL,
  bonus_cents INTEGER NOT NULL DEFAULT 0,
  overtime_cents INTEGER NOT NULL DEFAULT 0,
  deduction_cents INTEGER NOT NULL DEFAULT 0,
  advance_cents INTEGER NOT NULL DEFAULT 0,
  statutory_cents INTEGER NOT NULL DEFAULT 0,
  statutory_json TEXT NOT NULL DEFAULT '[]',
  net_cents INTEGER NOT NULL,
  paid_cents INTEGER NOT NULL DEFAULT 0,
  UNIQUE (payroll_period_id, staff_id)
);
CREATE TABLE salary_advances (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL,
  given_at INTEGER NOT NULL,
  recovered_in_payroll_item_id TEXT,
  note TEXT,
  created_by TEXT
);
CREATE TABLE salary_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  payroll_item_id TEXT NOT NULL REFERENCES payroll_items(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  paid_at INTEGER NOT NULL,
  created_by TEXT,
  UNIQUE (tenant_id, idempotency_key)
);

-- ── POS, invoices & payments ─────────────────────────────────────────
CREATE TABLE invoice_counters (
  tenant_id TEXT NOT NULL,
  year INTEGER NOT NULL,
  last_number INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, year)
);
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  customer_id TEXT REFERENCES customers(id),
  appointment_id TEXT REFERENCES appointments(id),
  status TEXT NOT NULL CHECK (status IN ('issued','void')),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid','partially_paid','paid','refunded','partially_refunded')),
  gross_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  paid_cents INTEGER NOT NULL DEFAULT 0,
  loyalty_points_redeemed INTEGER NOT NULL DEFAULT 0,
  loyalty_value_cents INTEGER NOT NULL DEFAULT 0,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  commission_basis TEXT NOT NULL,
  discount_reason TEXT,
  idempotency_key TEXT NOT NULL,
  void_reason TEXT,
  issued_at INTEGER NOT NULL,
  created_by TEXT,
  UNIQUE (tenant_id, invoice_number),
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX idx_inv_issued ON invoices (tenant_id, issued_at);
CREATE INDEX idx_inv_customer ON invoices (tenant_id, customer_id);
CREATE TABLE invoice_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  item_type TEXT NOT NULL CHECK (item_type IN ('service','product')),
  item_id TEXT NOT NULL,
  name_snapshot TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  gross_cents INTEGER NOT NULL,
  line_discount_cents INTEGER NOT NULL,
  invoice_discount_cents INTEGER NOT NULL,
  net_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL,
  staff_json TEXT NOT NULL DEFAULT '[]',
  refunded_cents INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  method TEXT NOT NULL CHECK (method IN ('cash','card','bank_transfer','loyalty')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  tendered_cents INTEGER,
  change_cents INTEGER NOT NULL DEFAULT 0,
  reference TEXT,               -- card slip / bank ref (never card numbers)
  received_at INTEGER NOT NULL,
  received_by TEXT
);
CREATE INDEX idx_pay_invoice ON payments (invoice_id);
CREATE INDEX idx_pay_received ON payments (tenant_id, received_at);
CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL,
  reason TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  idempotency_key TEXT NOT NULL,
  refunded_at INTEGER NOT NULL,
  created_by TEXT,
  UNIQUE (tenant_id, idempotency_key)
);

-- ── Loyalty (ledger based, never negative) ───────────────────────────
CREATE TABLE loyalty_accounts (
  tenant_id TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  lifetime_earned INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'Obsidian',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, customer_id)
);
CREATE TABLE loyalty_ledger (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('earn','redeem','adjustment','expire','reversal','bonus')),
  points INTEGER NOT NULL,
  invoice_id TEXT,
  refund_id TEXT,
  note TEXT,
  expires_at INTEGER,
  dedupe_key TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id, dedupe_key)
);
CREATE INDEX idx_loyalty_customer ON loyalty_ledger (tenant_id, customer_id, created_at);

-- ── Inventory (optional module) ──────────────────────────────────────
CREATE TABLE suppliers (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT, email TEXT, notes TEXT
);
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('retail','consumable')),
  price_cents INTEGER NOT NULL DEFAULT 0,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 0,
  supplier_id TEXT REFERENCES suppliers(id),
  expiry_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, sku)
);
CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('purchase','sale','adjustment','consumption','return')),
  ref_id TEXT,
  unit_cost_cents INTEGER,
  note TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE purchases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  supplier_id TEXT REFERENCES suppliers(id),
  total_cents INTEGER NOT NULL,
  paid_cents INTEGER NOT NULL DEFAULT 0,
  items_json TEXT NOT NULL,
  purchased_at INTEGER NOT NULL,
  created_by TEXT
);

-- ── Accounting ───────────────────────────────────────────────────────
CREATE TABLE accounts (
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  PRIMARY KEY (tenant_id, code)
);
CREATE TABLE journal_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  entry_date TEXT NOT NULL,     -- Colombo business date YYYY-MM-DD
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  memo TEXT,
  posted_at INTEGER NOT NULL,
  posted_by TEXT,
  UNIQUE (tenant_id, source_type, source_id)
);
CREATE INDEX idx_je_date ON journal_entries (tenant_id, entry_date);
CREATE TABLE journal_lines (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  account_code TEXT NOT NULL,
  debit_cents INTEGER NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  memo TEXT
);
CREATE INDEX idx_jl_entry ON journal_lines (entry_id);
CREATE INDEX idx_jl_account ON journal_lines (tenant_id, account_code);
-- Immutability: journal rows can never be edited or deleted; corrections are new entries.
CREATE TRIGGER trg_jl_no_update BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT, 'journal lines are immutable'); END;
CREATE TRIGGER trg_jl_no_delete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT, 'journal lines are immutable'); END;
CREATE TRIGGER trg_je_no_update BEFORE UPDATE ON journal_entries BEGIN SELECT RAISE(ABORT, 'journal entries are immutable'); END;
CREATE TRIGGER trg_je_no_delete BEFORE DELETE ON journal_entries BEGIN SELECT RAISE(ABORT, 'journal entries are immutable'); END;
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  paid_from TEXT NOT NULL,
  expense_date TEXT NOT NULL,
  supplier_id TEXT,
  receipt_key TEXT,
  idempotency_key TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id, idempotency_key)
);
CREATE TABLE daily_closings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  expected_cash_cents INTEGER NOT NULL,
  counted_cash_cents INTEGER NOT NULL,
  variance_cents INTEGER NOT NULL,
  card_cents INTEGER NOT NULL,
  bank_cents INTEGER NOT NULL,
  notes TEXT,
  closed_by TEXT,
  closed_at INTEGER NOT NULL,
  UNIQUE (tenant_id, business_date)
);

-- ── Notifications & integrations ─────────────────────────────────────
CREATE TABLE sms_templates (
  tenant_id TEXT NOT NULL,
  event TEXT NOT NULL,
  body TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, event)
);
CREATE TABLE notification_outbox (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms','google_calendar')),
  event TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','sent','failed','skipped','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (tenant_id, dedupe_key)
);
CREATE INDEX idx_outbox_due ON notification_outbox (status, next_attempt_at);
CREATE TABLE sms_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  outbox_id TEXT,
  recipient TEXT NOT NULL,
  event TEXT NOT NULL,
  message TEXT NOT NULL,
  segments INTEGER NOT NULL DEFAULT 1,
  provider_uid TEXT,
  -- 'accepted' means the gateway accepted the request; it is NOT proof of handset delivery.
  status TEXT NOT NULL CHECK (status IN ('accepted','delivered','failed','test_mode')),
  provider_response TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sms_created ON sms_logs (tenant_id, created_at);
CREATE TABLE calendar_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT,                -- NULL = salon calendar
  google_calendar_id TEXT NOT NULL DEFAULT 'primary',
  account_email TEXT,
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  token_expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','error','disconnected')),
  import_busy INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_sync_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE calendar_event_mappings (
  tenant_id TEXT NOT NULL,
  appointment_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  google_event_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (appointment_id, connection_id)
);
CREATE TABLE external_busy_blocks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL
);
CREATE INDEX idx_busy_staff ON external_busy_blocks (tenant_id, staff_id, start_at);
CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  staff_id TEXT,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE scheduled_jobs (
  name TEXT PRIMARY KEY,
  last_run_at INTEGER,
  last_status TEXT,
  last_detail TEXT
);

-- ── CMS, media, audit, idempotency ───────────────────────────────────
CREATE TABLE website_content (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (tenant_id, key)
);
CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public','private')),
  label TEXT,
  uploaded_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  actor_id TEXT,
  actor_label TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT,
  ip TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX idx_audit_at ON audit_logs (tenant_id, at);
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TABLE idempotency_keys (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, key, endpoint)
);
