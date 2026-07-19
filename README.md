# User Payout Management System

An SDE Intern Assignment implementing a comprehensive **Low-Level Design (LLD)** and working implementation for an affiliate sales payout management system.

---

## 🌟 Key Features

1. **Advance Payouts**: 10% advance payout on pending sales, executed idempotently.
2. **Reconciliation**: Full balance adjustment (Approved = remaining 90% credited, Rejected = 10% advance debited).
3. **Withdrawal Limits**: Rigid 24-hour request limit on active/completed withdrawals.
4. **Failed Payout Recovery**: Automatic wallet refund and waiver of the 24-hour limit on failed/cancelled payouts.
5. **Ledger Audit Trail**: Structured transaction ledger tracking all financial operations.
6. **Dual Mode Database**:
   - **Local Demonstration**: Runs out-of-the-box using a simulated in-memory database mock (no configuration required).
   - **Supabase Integration**: Set environment variables to connect directly to PostgreSQL/Supabase.

---

## 🚀 Quick Start

### 1. Install Dependencies
Ensure you have [Node.js](https://nodejs.org/) installed, then run:
```bash
npm install
```

### 2. Run the Application
Start the local server:
```bash
npm start
```
Open **[http://localhost:3000](http://localhost:3000)** in your web browser. You will see a beautiful, responsive dark-themed dashboard where you can ingest sales, run jobs, trigger reconciliation, request withdrawals, fail payouts, and view the ledger audit log in real-time.

### 3. Run Automated Tests
Execute the comprehensive test suite built in Jest:
```bash
npm test
```

---

## ☁️ Supabase (PostgreSQL) Configuration

To run the application with a persistent database in Supabase:

1. Create a new Supabase project.
2. Open the **SQL Editor** in the Supabase Dashboard.
3. Copy the contents of [`schema.sql`](./schema.sql), paste them into the SQL Editor, and click **Run**. This will create the tables and insert the seed reference data.
4. Create a `.env` file in the root of this project (rename/edit the existing `.env` template):
   ```env
   SUPABASE_URL=https://your-project-id.supabase.co
   SUPABASE_KEY=your-supabase-service-role-key-here
   PORT=3000
   ```
5. Restart the server (`npm start`). You will see a green message in the terminal indicating successful connection:
   ```bash
   ✅ [Supabase] Connected to remote database.
   ```

---

## 📂 Project Structure

```
e:\Dhruv Project\
├── package.json
├── .env                 # Environment variables
├── schema.sql           # PostgreSQL table schemas and seed data
├── supabaseClient.js    # Client router (real Supabase vs local in-memory fallback)
├── server.js            # Express API server entry point
├── services/
│   ├── payoutService.js # Core business logic (Jobs, reconciliations, withdrawals)
│   └── ledgerService.js # Auditing & ledger tracking
├── routes/
│   └── api.js           # REST API Route configurations
├── public/
│   ├── index.html       # Visual testing dashboard UI
│   └── styles.css       # Custom dark theme stylesheet
├── tests/
│   └── payout.test.js   # Automated integration test suite
└── LLD.md               # Detailed Low-Level Design Document
```
