import express from 'express';
import supabase from '../supabaseClient.js';
import PayoutService from '../services/payoutService.js';
import LedgerService from '../services/ledgerService.js';
import crypto from 'crypto';

const router = express.Router();

// 1. Ingest new sale(s)
router.post('/sales', async (req, res) => {
  try {
    const rawSales = Array.isArray(req.body) ? req.body : [req.body];
    const processedSales = [];

    for (const rawSale of rawSales) {
      const { userId, brand, earning, status } = rawSale;

      if (!userId || !brand || earning === undefined || earning === null) {
        return res.status(400).json({ error: 'Missing required sale parameters (userId, brand, earning).' });
      }

      const earningNum = parseFloat(earning);
      if (isNaN(earningNum) || earningNum < 0) {
        return res.status(400).json({ error: 'Earning must be a positive number.' });
      }

      // Check if user exists. If not, auto-create them.
      const { data: users, error: userError } = await supabase
        .from('users')
        .select('*')
        .eq('id', userId);

      if (userError) {
        return res.status(500).json({ error: `Database error checking user: ${userError.message}` });
      }

      if (!users || users.length === 0) {
        const userName = userId.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        const { error: createUserError } = await supabase
          .from('users')
          .insert({
            id: userId,
            name: userName,
            withdrawable_balance: 0.00,
            last_withdrawal_at: null
          });

        if (createUserError) {
          return res.status(500).json({ error: `Failed to auto-create user: ${createUserError.message}` });
        }
      }

      const sale = {
        id: rawSale.id || `sale_${crypto.randomUUID()}`,
        user_id: userId,
        brand,
        earning: earningNum,
        status: status || 'pending',
        advance_paid: rawSale.advancePaid || 0.00,
        reconciled: rawSale.reconciled || false,
        created_at: rawSale.createdAt || new Date().toISOString()
      };

      const { error: insertSaleError } = await supabase
        .from('sales')
        .insert(sale);

      if (insertSaleError) {
        return res.status(500).json({ error: `Failed to insert sale: ${insertSaleError.message}` });
      }

      processedSales.push(sale);
    }

    res.status(201).json({
      message: `Successfully created ${processedSales.length} sale(s).`,
      sales: processedSales
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2. Fetch all sales
router.get('/sales', async (req, res) => {
  try {
    const { data: sales, error } = await supabase
      .from('sales')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    res.json(sales);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Trigger Advance Payout Job
router.post('/jobs/advance-payouts', async (req, res) => {
  try {
    const result = await PayoutService.runAdvancePayoutJob();
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 4. Reconcile Sales (approve/reject)
router.post('/sales/reconcile', async (req, res) => {
  try {
    const reconciliationList = req.body;
    if (!Array.isArray(reconciliationList)) {
      return res.status(400).json({ error: 'Request body must be an array of reconciliation objects: [{ saleId, status }]' });
    }

    const results = await PayoutService.reconcileSales(reconciliationList);
    res.json(results);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 5. Request Payout Withdrawal
router.post('/users/:userId/withdraw', async (req, res) => {
  try {
    const { userId } = req.params;
    const { amount } = req.body;

    if (amount === undefined || amount === null) {
      return res.status(400).json({ error: 'Missing required withdrawal parameter: amount.' });
    }

    const result = await PayoutService.requestWithdrawal(userId, amount);
    res.json({
      message: 'Withdrawal initiated successfully.',
      ...result
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// 6. Update Payout Status (Admin / Gateway Webhook Simulation)
router.post('/payouts/:payoutId/status', async (req, res) => {
  try {
    const { payoutId } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'Missing required parameter: status.' });
    }

    const result = await PayoutService.updatePayoutStatus(payoutId, status);
    res.json({
      message: `Payout status updated to ${status}.`,
      ...result
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// 7. Fetch all payouts
router.get('/payouts', async (req, res) => {
  try {
    const { data: payouts, error } = await supabase
      .from('payouts')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    res.json(payouts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 8. Fetch user details and balance
router.get('/users/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const { data: users, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    if (!users || users.length === 0) {
      return res.status(404).json({ error: `User ${userId} not found.` });
    }

    res.json(users[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 9. Fetch user's audit ledger
router.get('/users/:userId/ledger', async (req, res) => {
  try {
    const { userId } = req.params;
    const history = await LedgerService.getHistory(userId);
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
