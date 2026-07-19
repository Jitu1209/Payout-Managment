import supabase from '../supabaseClient.js';
import crypto from 'crypto';

/**
 * Service to record and fetch auditing ledger entries.
 */
class LedgerService {
  /**
   * Log an audit trail entry.
   * @param {string} userId - ID of the user.
   * @param {'advance_payout' | 'final_adjustment' | 'withdrawal_initiated' | 'withdrawal_refund'} type - Ledger event type.
   * @param {number} amount - Amount of transaction.
   * @param {string} referenceId - ID of related sale or payout.
   */
  static async recordEntry(userId, type, amount, referenceId) {
    const entry = {
      id: `led_${crypto.randomUUID()}`,
      user_id: userId,
      type,
      amount: parseFloat(amount.toFixed(2)),
      reference_id: referenceId,
      created_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from('ledger_entries')
      .insert(entry)
      .select();

    if (error) {
      console.error(`[LedgerService Error] Failed to write entry: ${error.message}`);
      throw new Error(`Ledger write error: ${error.message}`);
    }

    return data[0];
  }

  /**
   * Fetch complete audit trail for a user.
   * @param {string} userId - ID of the user.
   * @returns {Promise<Array>} ledger history sorted by newest first.
   */
  static async getHistory(userId) {
    const { data, error } = await supabase
      .from('ledger_entries')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error(`[LedgerService Error] Failed to fetch ledger: ${error.message}`);
      throw new Error(`Ledger read error: ${error.message}`);
    }

    return data || [];
  }
}

export default LedgerService;
