import supabase from '../supabaseClient.js';
import LedgerService from './ledgerService.js';
import crypto from 'crypto';

class PayoutService {
  /**
   * Helper to round currency to 2 decimal places to prevent floating point inaccuracies.
   */
  static round(num) {
    return Math.round((num + Number.EPSILON) * 100) / 100;
  }

  /**
   * 1. Advance Payout Job
   * Selects all pending sales that have not received an advance payout yet,
   * calculates 10% of their earnings, updates the sale record, and credits the user's withdrawable balance.
   */
  static async runAdvancePayoutJob() {
    // 1. Fetch eligible sales
    const { data: sales, error: salesError } = await supabase
      .from('sales')
      .select('*')
      .eq('status', 'pending')
      .eq('advance_paid', 0);

    if (salesError) {
      throw new Error(`Failed to fetch pending sales: ${salesError.message}`);
    }

    if (!sales || sales.length === 0) {
      return { message: 'No eligible pending sales found for advance payout.', processedCount: 0, payouts: [] };
    }

    const processedPayouts = [];

    // 2. Process each sale
    for (const sale of sales) {
      const advanceAmount = this.round(sale.earning * 0.10);
      if (advanceAmount <= 0) continue;

      // Update sale to record the advance paid amount
      const { error: updateSaleError } = await supabase
        .from('sales')
        .update({ advance_paid: advanceAmount })
        .eq('id', sale.id);

      if (updateSaleError) {
        console.error(`[Advance Payout Job] Failed to update sale ${sale.id}: ${updateSaleError.message}`);
        continue;
      }

      // Fetch user to update balance
      const { data: users, error: fetchUserError } = await supabase
        .from('users')
        .select('*')
        .eq('id', sale.user_id);

      if (fetchUserError || !users || users.length === 0) {
        console.error(`[Advance Payout Job] User ${sale.user_id} not found for sale ${sale.id}`);
        continue;
      }

      const user = users[0];
      const newBalance = this.round(user.withdrawable_balance + advanceAmount);

      // Update user withdrawable balance
      const { error: updateUserError } = await supabase
        .from('users')
        .update({ withdrawable_balance: newBalance })
        .eq('id', user.id);

      if (updateUserError) {
        console.error(`[Advance Payout Job] Failed to update balance for user ${user.id}: ${updateUserError.message}`);
        continue;
      }

      // Log transaction in the ledger
      await LedgerService.recordEntry(
        user.id,
        'advance_payout',
        advanceAmount,
        sale.id
      );

      processedPayouts.push({
        saleId: sale.id,
        userId: user.id,
        earning: sale.earning,
        advancePaid: advanceAmount
      });
    }

    return {
      message: `Successfully processed advance payouts for ${processedPayouts.length} sales.`,
      processedCount: processedPayouts.length,
      payouts: processedPayouts
    };
  }

  /**
   * 2. Reconcile Sales
   * Reconciles a list of sales by marking them as approved or rejected.
   * Calculates final adjustments and applies them to the users' balances.
   * @param {Array<{ saleId: string, status: 'approved' | 'rejected' }>} reconciliationList
   */
  static async reconcileSales(reconciliationList) {
    const results = [];

    for (const item of reconciliationList) {
      const { saleId, status } = item;

      if (!['approved', 'rejected'].includes(status)) {
        results.push({ saleId, success: false, error: 'Invalid target status. Must be approved or rejected.' });
        continue;
      }

      // Fetch the sale
      const { data: sales, error: fetchSaleError } = await supabase
        .from('sales')
        .select('*')
        .eq('id', saleId);

      if (fetchSaleError || !sales || sales.length === 0) {
        results.push({ saleId, success: false, error: 'Sale not found.' });
        continue;
      }

      const sale = sales[0];

      if (sale.status !== 'pending' || sale.reconciled) {
        results.push({ saleId, success: false, error: `Sale already reconciled or not pending (current status: ${sale.status}).` });
        continue;
      }

      // Fetch user to update balance
      const { data: users, error: fetchUserError } = await supabase
        .from('users')
        .select('*')
        .eq('id', sale.user_id);

      if (fetchUserError || !users || users.length === 0) {
        results.push({ saleId, success: false, error: 'User not found.' });
        continue;
      }

      const user = users[0];
      let adjustment = 0;

      if (status === 'approved') {
        // Approved Sale: User receives (Earning - Advance Paid)
        adjustment = this.round(sale.earning - sale.advance_paid);
      } else if (status === 'rejected') {
        // Rejected Sale: User loses the Advance Paid (Adjustment = -Advance Paid)
        adjustment = this.round(-sale.advance_paid);
      }

      // Update sale status and mark reconciled
      const { error: updateSaleError } = await supabase
        .from('sales')
        .update({ status, reconciled: true })
        .eq('id', sale.id);

      if (updateSaleError) {
        results.push({ saleId, success: false, error: `Failed to update sale status: ${updateSaleError.message}` });
        continue;
      }

      // Update user's withdrawable balance (can become negative if rejected adjustment exceeds balance)
      const newBalance = this.round(user.withdrawable_balance + adjustment);
      const { error: updateUserError } = await supabase
        .from('users')
        .update({ withdrawable_balance: newBalance })
        .eq('id', user.id);

      if (updateUserError) {
        // Rollback sale status update if user balance update fails
        await supabase.from('sales').update({ status: 'pending', reconciled: false }).eq('id', sale.id);
        results.push({ saleId, success: false, error: `Failed to update user balance: ${updateUserError.message}` });
        continue;
      }

      // Record final adjustment ledger entry
      await LedgerService.recordEntry(
        user.id,
        'final_adjustment',
        adjustment,
        sale.id
      );

      results.push({
        saleId,
        success: true,
        status,
        earning: sale.earning,
        advancePaid: sale.advance_paid,
        finalAdjustment: adjustment,
        newBalance
      });
    }

    return results;
  }

  /**
   * 3. Request Payout Withdrawal
   * Allows user to withdraw an amount from their withdrawable balance.
   * Enforces 24-hour limit on active/completed payouts.
   */
  static async requestWithdrawal(userId, amount) {
    const withdrawAmount = this.round(parseFloat(amount));
    if (isNaN(withdrawAmount) || withdrawAmount <= 0) {
      throw new Error('Withdrawal amount must be a positive number.');
    }

    // 1. Fetch user
    const { data: users, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId);

    if (userError || !users || users.length === 0) {
      throw new Error('User not found.');
    }

    const user = users[0];

    // 2. Check sufficient balance
    if (user.withdrawable_balance < withdrawAmount) {
      throw new Error(`Insufficient balance. Withdrawable balance is ₹${user.withdrawable_balance}.`);
    }

    // 3. Enforce 24-hour rule: One successful/pending withdrawal every 24 hours.
    // We filter out failed, cancelled, or rejected payouts as they don't count towards the limit.
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    
    const { data: recentPayouts, error: payoutsError } = await supabase
      .from('payouts')
      .select('*')
      .eq('user_id', userId)
      .gte('created_at', twentyFourHoursAgo)
      .in('status', ['pending', 'completed']);

    if (payoutsError) {
      throw new Error(`Error verifying recent payouts: ${payoutsError.message}`);
    }

    if (recentPayouts && recentPayouts.length > 0) {
      throw new Error('Withdrawal restriction active. You can make only one payout withdrawal every 24 hours.');
    }

    // 4. Update user balance and set last_withdrawal_at
    const newBalance = this.round(user.withdrawable_balance - withdrawAmount);
    const { error: updateUserError } = await supabase
      .from('users')
      .update({
        withdrawable_balance: newBalance,
        last_withdrawal_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (updateUserError) {
      throw new Error(`Failed to update user balance: ${updateUserError.message}`);
    }

    // 5. Create payout record
    const payoutId = `pay_${crypto.randomUUID()}`;
    const payoutRecord = {
      id: payoutId,
      user_id: userId,
      amount: withdrawAmount,
      status: 'pending',
      created_at: new Date().toISOString()
    };

    const { error: createPayoutError } = await supabase
      .from('payouts')
      .insert(payoutRecord);

    if (createPayoutError) {
      // Rollback user balance update
      await supabase.from('users').update({
        withdrawable_balance: user.withdrawable_balance,
        last_withdrawal_at: user.last_withdrawal_at
      }).eq('id', userId);
      
      throw new Error(`Failed to create payout request: ${createPayoutError.message}`);
    }

    // 6. Record ledger entry
    await LedgerService.recordEntry(
      userId,
      'withdrawal_initiated',
      -withdrawAmount,
      payoutId
    );

    return {
      payoutId,
      userId,
      amount: withdrawAmount,
      status: 'pending',
      newBalance
    };
  }

  /**
   * 4. Update Payout Status (Failed Payout Recovery)
   * Resolves a payout request to completed, failed, cancelled, or rejected.
   * If failed/cancelled/rejected, the amount is refunded to the user's withdrawable balance.
   */
  static async updatePayoutStatus(payoutId, newStatus) {
    const validStatuses = ['completed', 'failed', 'cancelled', 'rejected'];
    if (!validStatuses.includes(newStatus)) {
      throw new Error(`Invalid status. Must be one of: ${validStatuses.join(', ')}`);
    }

    // Fetch the payout record
    const { data: payouts, error: fetchPayoutError } = await supabase
      .from('payouts')
      .select('*')
      .eq('id', payoutId);

    if (fetchPayoutError || !payouts || payouts.length === 0) {
      throw new Error('Payout record not found.');
    }

    const payout = payouts[0];

    if (payout.status !== 'pending') {
      throw new Error(`Payout has already been resolved with status: ${payout.status}`);
    }

    let isRefund = ['failed', 'cancelled', 'rejected'].includes(newStatus);
    let updatedUserBalance = null;

    if (isRefund) {
      // Fetch user to refund balance
      const { data: users, error: fetchUserError } = await supabase
        .from('users')
        .select('*')
        .eq('id', payout.user_id);

      if (fetchUserError || !users || users.length === 0) {
        throw new Error('User associated with payout not found.');
      }

      const user = users[0];
      updatedUserBalance = this.round(user.withdrawable_balance + payout.amount);

      // Refund the amount to user's withdrawable balance
      // Note: We do NOT clear the last_withdrawal_at timestamp, but since our 24h limit query
      // only searches for 'pending' or 'completed' payouts, this failed payout will no longer
      // block withdrawals!
      const { error: updateUserError } = await supabase
        .from('users')
        .update({ withdrawable_balance: updatedUserBalance })
        .eq('id', user.id);

      if (updateUserError) {
        throw new Error(`Failed to refund balance to user: ${updateUserError.message}`);
      }

      // Record refund in the ledger
      await LedgerService.recordEntry(
        user.id,
        'withdrawal_refund',
        payout.amount,
        payoutId
      );
    }

    // Update payout status
    const { data: updatedPayouts, error: updatePayoutError } = await supabase
      .from('payouts')
      .update({
        status: newStatus,
        resolved_at: new Date().toISOString()
      })
      .eq('id', payoutId)
      .select();

    if (updatePayoutError) {
      throw new Error(`Failed to update payout status: ${updatePayoutError.message}`);
    }

    return {
      payout: updatedPayouts[0],
      refundApplied: isRefund,
      newBalance: updatedUserBalance
    };
  }
}

export default PayoutService;
