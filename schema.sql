-- Supabase User Payout Management Schema

-- Drop tables if they exist (for easy resetting/re-run)
DROP TABLE IF EXISTS ledger_entries CASCADE;
DROP TABLE IF EXISTS payouts CASCADE;
DROP TABLE IF EXISTS sales CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- 1. Users Table
CREATE TABLE users (
    id TEXT PRIMARY KEY, -- Supports text IDs like 'john_doe'
    name TEXT NOT NULL,
    withdrawable_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    last_withdrawal_at TIMESTAMP WITH TIME ZONE
);

-- 2. Sales Table
CREATE TABLE sales (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    brand TEXT NOT NULL,
    earning NUMERIC(12, 2) NOT NULL CHECK (earning >= 0),
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
    advance_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (advance_paid >= 0),
    reconciled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. Payouts Table
CREATE TABLE payouts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed', 'cancelled', 'rejected')) DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now()),
    resolved_at TIMESTAMP WITH TIME ZONE
);

-- 4. Ledger Entries (Audit Trail)
CREATE TABLE ledger_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('advance_payout', 'final_adjustment', 'withdrawal_initiated', 'withdrawal_refund')),
    amount NUMERIC(12, 2) NOT NULL,
    reference_id TEXT, -- Can link to a sale_id or payout_id
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Add indexes for performance optimization
CREATE INDEX idx_sales_user_id ON sales(user_id);
CREATE INDEX idx_sales_status_reconciled ON sales(status, reconciled);
CREATE INDEX idx_payouts_user_id ON payouts(user_id);
CREATE INDEX idx_ledger_user_id ON ledger_entries(user_id);

-- Insert Seed Reference Data
INSERT INTO users (id, name, withdrawable_balance, last_withdrawal_at)
VALUES ('john_doe', 'John Doe', 0.00, NULL);

-- Insert 3 reference sales from the assignment prompt:
-- 3 pending sales for john_doe from brand_1 earning 40 each
INSERT INTO sales (id, user_id, brand, earning, status, advance_paid, reconciled, created_at)
VALUES 
('sale_1', 'john_doe', 'brand_1', 40.00, 'pending', 0.00, FALSE, timezone('utc'::text, now())),
('sale_2', 'john_doe', 'brand_1', 40.00, 'pending', 0.00, FALSE, timezone('utc'::text, now() - INTERVAL '1 minute')),
('sale_3', 'john_doe', 'brand_1', 40.00, 'pending', 0.00, FALSE, timezone('utc'::text, now() - INTERVAL '2 minutes'));
