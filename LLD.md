# Low-Level Design (LLD) - User Payout Management System

This document describes the Low-Level Design (LLD) for the User Payout Management System.

---

## 1. System Architecture & Components

The system follows a clean, layered backend architecture built with **Node.js, Express, and Supabase (PostgreSQL)**:

```mermaid
graph TD
    Client[Web Dashboard / REST Client] --> Routes[Express Router: routes/api.js]
    Routes --> PayoutService[PayoutService: services/payoutService.js]
    Routes --> LedgerService[LedgerService: services/ledgerService.js]
    PayoutService --> LedgerService
    PayoutService --> Supabase[Supabase Client / db]
    LedgerService --> Supabase
```

1. **Routes (API layer)**: Handles HTTP requests, parses payloads, validates parameters, and sends responses.
2. **Services (Business logic layer)**: Contains core algorithms for advance payouts, reconciliation adjustments, withdrawal restrictions, and recovery logic.
3. **Ledger Service (Auditing layer)**: Ensures every credit/debit to the user's withdrawable balance is fully logged in an immutable, sequential ledger.
4. **Supabase (Data access layer)**: Relational PostgreSQL engine managing tables, references, data types, and query indexes.

---

## 2. Database Schema Design

The tables are designed in standard relational PostgreSQL format to enforce referential integrity and support concurrent operations.

```mermaid
erDiagram
    users ||--o{ sales : "has"
    users ||--o{ payouts : "requests"
    users ||--o{ ledger_entries : "audited by"
    
    users {
        text id PK
        text name
        numeric withdrawable_balance
        timestamptz last_withdrawal_at
    }
    
    sales {
        text id PK
        text user_id FK
        text brand
        numeric earning
        text status "pending/approved/rejected"
        numeric advance_paid
        boolean reconciled
        timestamptz created_at
    }
    
    payouts {
        text id PK
        text user_id FK
        numeric amount
        text status "pending/completed/failed/cancelled/rejected"
        timestamptz created_at
        timestamptz resolved_at
    }

    ledger_entries {
        text id PK
        text user_id FK
        text type "advance_payout/final_adjustment/withdrawal_initiated/withdrawal_refund"
        numeric amount
        text reference_id "sale_id or payout_id"
        timestamptz created_at
    }
```

### Table Details & Indexes
- **`users`**:
  - `id`: Unique text string (e.g. `'john_doe'`).
  - `withdrawable_balance`: Numeric (precision 12, scale 2) to prevent float inaccuracies.
  - `last_withdrawal_at`: Tracked for enforcing the 24-hour limit.
- **`sales`**:
  - Contains index `idx_sales_user_id` for fast query lookup.
  - Contains compound index `idx_sales_status_reconciled` on `(status, reconciled)` to quickly run advance payout jobs.
- **`payouts`**:
  - Contains index `idx_payouts_user_id` to quickly fetch and filter user withdrawals.
- **`ledger_entries`**:
  - Acts as an immutable transaction ledger. Every balance update has a matching row here, serving as a double-entry audit trail.

---

## 3. Core Workflows & Logic

### Workflow A: Advance Payout (Idempotent Job)
```mermaid
sequenceDiagram
    participant Job as cron / API Trigger
    participant DB as Supabase / DB
    
    Job->>DB: Get sales where status = 'pending' AND advance_paid = 0
    DB-->>Job: Return pending sales list
    loop For each eligible sale
        Job->>Job: Calculate advance = 10% of earning
        Job->>DB: Set sale.advance_paid = advance
        Job->>DB: Fetch user & update balance += advance
        Job->>DB: Insert ledger entry (advance_payout)
    end
```

### Workflow B: Sales Reconciliation (Approve / Reject)
- **Approved Sale**:
  - Final Adjustment = `Earning - Advance Paid` (User receives the remaining 90%).
  - Update sale: `status = 'approved', reconciled = true`.
  - Update user: `withdrawable_balance += Final Adjustment`.
  - Log `final_adjustment` ledger entry.
- **Rejected Sale**:
  - Final Adjustment = `-Advance Paid` (Recover the 10% advance from user's balance).
  - Update sale: `status = 'rejected', reconciled = true`.
  - Update user: `withdrawable_balance += Final Adjustment` (Balance decreases).
  - Log `final_adjustment` ledger entry.

### Workflow C: Withdrawal Request (24h Rule)
1. User requests a withdrawal of `amount`.
2. Check if user's `withdrawable_balance >= amount`.
3. Query payouts table for any records where:
   - `user_id = userId` AND
   - `created_at >= (now - 24 hours)` AND
   - `status IN ('pending', 'completed')`
4. If a record is found, **reject the withdrawal request**.
5. If no records are found:
   - Deduct `amount` from `withdrawable_balance`.
   - Update `last_withdrawal_at = current_time`.
   - Create a new `payout` with `status = 'pending'`.
   - Log `withdrawal_initiated` ledger entry with `-amount`.

### Workflow D: Failed Payout Recovery
1. A payment provider or admin updates a payout's status to `'failed'`, `'cancelled'`, or `'rejected'`.
2. Find the payout record (verify it is `'pending'`).
3. If it is moving to a failed state:
   - Credit the payout amount back to the user's `withdrawable_balance`.
   - Log `withdrawal_refund` ledger entry with `+amount`.
   - Update the payout status to the final failed state.
   - *Result*: Because the payout status is no longer `'pending'` or `'completed'`, it is omitted from the 24-hour limit check. The user is instantly unlocked to retry.

---

## 4. Key Design Decisions & Trade-Offs

| Decision | Rationale | Trade-Offs |
| :--- | :--- | :--- |
| **Relational Database (PostgreSQL/Supabase)** | Offers strict transactional consistency (ACID), foreign keys, and atomic increments which are critical for financial payout calculations. | Slightly slower write performance compared to NoSQL, but balance correctness is the top priority. |
| **Dual State Tracking (Sales vs Ledger)** | Keeping a `withdrawable_balance` cached on the `users` table speeds up checkouts/withdrawals. Having a corresponding `ledger_entries` audit trail guarantees that if a discrepancy is found, it can be re-calculated and verified. | Requires writing to two tables for every change, which must be executed in a database transaction to prevent inconsistencies. |
| **Waiving 24-Hour limit on failure** | If a payment fails (e.g. invalid bank account), the user shouldn't be penalized by having to wait another 24 hours. The system filters out failed/cancelled/rejected entries dynamically. | If a payment system fails intermittently, it can lead to multiple retries, but rate limiting can be added at the routing layer to prevent abuse. |
| **In-Memory Client Fallback** | Enables users to run and test the application instantly out-of-the-box without first setting up Supabase, which lowers the barrier to evaluation. | The fallback state is volatile and resets on server restarts. Remote Supabase must be set up for persistent operations. |
