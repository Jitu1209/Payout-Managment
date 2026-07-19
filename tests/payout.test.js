import PayoutService from '../services/payoutService.js';
import LedgerService from '../services/ledgerService.js';
import supabase, { isMock } from '../supabaseClient.js';

describe('User Payout Management System Tests', () => {
  // Reset database before each test when in mock mode
  beforeEach(() => {
    if (isMock) {
      // Re-initialize mock DB state
      supabase.db = {
        users: [
          { id: 'john_doe', name: 'John Doe', withdrawable_balance: 0.00, last_withdrawal_at: null }
        ],
        sales: [
          { id: 'sale_1', user_id: 'john_doe', brand: 'brand_1', earning: 40.00, status: 'pending', advance_paid: 0.00, reconciled: false, created_at: new Date().toISOString() },
          { id: 'sale_2', user_id: 'john_doe', brand: 'brand_1', earning: 40.00, status: 'pending', advance_paid: 0.00, reconciled: false, created_at: new Date().toISOString() },
          { id: 'sale_3', user_id: 'john_doe', brand: 'brand_1', earning: 40.00, status: 'pending', advance_paid: 0.00, reconciled: false, created_at: new Date().toISOString() }
        ],
        payouts: [],
        ledger_entries: []
      };
    }
  });

  test('1. Initial Setup: john_doe balance should be 0, and has 3 pending sales', async () => {
    const { data: user } = await supabase.from('users').select().eq('id', 'john_doe');
    expect(user[0].withdrawable_balance).toBe(0.00);

    const { data: sales } = await supabase.from('sales').select().eq('user_id', 'john_doe');
    expect(sales.length).toBe(3);
    expect(sales.every(s => s.status === 'pending')).toBe(true);
  });

  test('2. Advance Payout Job: calculates 10% advance and increments balance', async () => {
    const result = await PayoutService.runAdvancePayoutJob();
    expect(result.processedCount).toBe(3);

    // Each sale of 40 should have 4.00 advance paid
    const { data: sales } = await supabase.from('sales').select().eq('user_id', 'john_doe');
    expect(sales.every(s => s.advance_paid === 4.00)).toBe(true);

    // User balance should increase by 12.00 (3 * 4)
    const { data: user } = await supabase.from('users').select().eq('id', 'john_doe');
    expect(user[0].withdrawable_balance).toBe(12.00);

    // Verify ledger entries
    const ledger = await LedgerService.getHistory('john_doe');
    expect(ledger.length).toBe(3);
    expect(ledger.every(l => l.type === 'advance_payout')).toBe(true);
  });

  test('3. Reconcile Sales: processes approved and rejected sales with correct adjustments', async () => {
    // Run advance job first to set up
    await PayoutService.runAdvancePayoutJob();

    // Reconcile list: 2 approved, 1 rejected
    const reconciliationList = [
      { saleId: 'sale_1', status: 'rejected' }, // 40 earning, 4 advance paid -> adjustment -4
      { saleId: 'sale_2', status: 'approved' }, // 40 earning, 4 advance paid -> adjustment 36
      { saleId: 'sale_3', status: 'approved' }  // 40 earning, 4 advance paid -> adjustment 36
    ];

    const reconcileResults = await PayoutService.reconcileSales(reconciliationList);
    expect(reconcileResults.length).toBe(3);

    // Verify individual final adjustments
    const rejectedResult = reconcileResults.find(r => r.saleId === 'sale_1');
    expect(rejectedResult.finalAdjustment).toBe(-4.00);
    expect(rejectedResult.status).toBe('rejected');

    const approvedResult = reconcileResults.find(r => r.saleId === 'sale_2');
    expect(approvedResult.finalAdjustment).toBe(36.00);
    expect(approvedResult.status).toBe('approved');

    // Final balance check: 12 (advance) - 4 (rejected adjustment) + 36 (approved) + 36 (approved) = 80
    const { data: user } = await supabase.from('users').select().eq('id', 'john_doe');
    expect(user[0].withdrawable_balance).toBe(80.00);

    // Check ledger entries for adjustments
    const ledger = await LedgerService.getHistory('john_doe');
    const adjustments = ledger.filter(l => l.type === 'final_adjustment');
    expect(adjustments.length).toBe(3);
  });

  test('4. Withdrawal Restriction: limits requests to one per 24 hours', async () => {
    // Setup user balance to 80
    await PayoutService.runAdvancePayoutJob();
    await PayoutService.reconcileSales([
      { saleId: 'sale_1', status: 'rejected' },
      { saleId: 'sale_2', status: 'approved' },
      { saleId: 'sale_3', status: 'approved' }
    ]);

    // 1st withdrawal of 50 should succeed
    const withdrawal1 = await PayoutService.requestWithdrawal('john_doe', 50.00);
    expect(withdrawal1.status).toBe('pending');
    expect(withdrawal1.amount).toBe(50.00);
    expect(withdrawal1.newBalance).toBe(30.00);

    // 2nd withdrawal of 10 within 24 hours should fail
    await expect(
      PayoutService.requestWithdrawal('john_doe', 10.00)
    ).rejects.toThrow('Withdrawal restriction active');
  });

  test('5. Failed Payout Recovery: credits back balance and allows immediate retry', async () => {
    // Setup balance and withdrawal
    await PayoutService.runAdvancePayoutJob();
    await PayoutService.reconcileSales([
      { saleId: 'sale_1', status: 'rejected' },
      { saleId: 'sale_2', status: 'approved' },
      { saleId: 'sale_3', status: 'approved' }
    ]);
    const withdrawal = await PayoutService.requestWithdrawal('john_doe', 50.00);

    // Mark withdrawal as failed
    const recoveryResult = await PayoutService.updatePayoutStatus(withdrawal.payoutId, 'failed');
    expect(recoveryResult.payout.status).toBe('failed');
    expect(recoveryResult.refundApplied).toBe(true);
    expect(recoveryResult.newBalance).toBe(80.00); // Refunded back to 80

    // Try withdrawal again - should now succeed since the failed payout does not block
    const withdrawal2 = await PayoutService.requestWithdrawal('john_doe', 60.00);
    expect(withdrawal2.status).toBe('pending');
    expect(withdrawal2.amount).toBe(60.00);
    expect(withdrawal2.newBalance).toBe(20.00);
  });
});
