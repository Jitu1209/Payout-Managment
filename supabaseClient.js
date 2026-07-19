import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

const isMock = !supabaseUrl || 
               supabaseUrl.includes('your-project-id') || 
               !supabaseKey || 
               supabaseKey.includes('your-supabase-service-role-key');

class SupabaseInMemoryMock {
  constructor() {
    console.warn('\x1b[33m%s\x1b[0m', '⚠️  [Supabase] SUPABASE_URL and SUPABASE_KEY not configured. Falling back to local In-Memory Mock database for demonstration.');
    this.db = {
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

  from(table) {
    const db = this.db;
    if (!db[table]) {
      db[table] = [];
    }

    const queryBuilder = {
      select: (columns = '*') => {
        let data = [...db[table]];
        
        const filterBuilder = {
          eq: (column, value) => {
            data = data.filter(row => row[column] === value);
            return filterBuilder;
          },
          in: (column, values) => {
            data = data.filter(row => values.includes(row[column]));
            return filterBuilder;
          },
          gte: (column, value) => {
            data = data.filter(row => row[column] >= value);
            return filterBuilder;
          },
          lte: (column, value) => {
            data = data.filter(row => row[column] <= value);
            return filterBuilder;
          },
          order: (column, { ascending = true } = {}) => {
            data.sort((a, b) => {
              if (a[column] < b[column]) return ascending ? -1 : 1;
              if (a[column] > b[column]) return ascending ? 1 : -1;
              return 0;
            });
            return filterBuilder;
          },
          then: (resolve) => {
            resolve({ data: JSON.parse(JSON.stringify(data)), error: null });
          }
        };

        return filterBuilder;
      },

      insert: (rows) => {
        const rowsArray = Array.isArray(rows) ? rows : [rows];
        rowsArray.forEach(row => {
          db[table].push({ ...row });
        });
        
        return {
          select: () => ({
            then: (resolve) => {
              resolve({ data: JSON.parse(JSON.stringify(rowsArray)), error: null });
            }
          }),
          then: (resolve) => {
            resolve({ data: JSON.parse(JSON.stringify(rowsArray)), error: null });
          }
        };
      },

      update: (updates) => {
        let affectedRows = [];
        
        const makeFinalBuilder = () => {
          const finalBuilder = {
            select: () => ({
              then: (resolve) => {
                resolve({ data: JSON.parse(JSON.stringify(affectedRows)), error: null });
              }
            }),
            then: (resolve) => {
              resolve({ data: JSON.parse(JSON.stringify(affectedRows)), error: null });
            }
          };
          return finalBuilder;
        };

        const filterBuilder = {
          eq: (column, value) => {
            db[table] = db[table].map(row => {
              if (row[column] === value) {
                const updatedRow = { ...row, ...updates };
                affectedRows.push(updatedRow);
                return updatedRow;
              }
              return row;
            });
            return makeFinalBuilder();
          },
          in: (column, values) => {
            db[table] = db[table].map(row => {
              if (values.includes(row[column])) {
                const updatedRow = { ...row, ...updates };
                affectedRows.push(updatedRow);
                return updatedRow;
              }
              return row;
            });
            return makeFinalBuilder();
          },
          then: (resolve) => {
            resolve({ data: JSON.parse(JSON.stringify(affectedRows)), error: null });
          }
        };

        return filterBuilder;
      },

      delete: () => {
        let deletedRows = [];
        const filterBuilder = {
          eq: (column, value) => {
            deletedRows = db[table].filter(row => row[column] === value);
            db[table] = db[table].filter(row => row[column] !== value);
            return filterBuilder;
          },
          then: (resolve) => {
            resolve({ data: JSON.parse(JSON.stringify(deletedRows)), error: null });
          }
        };
        return filterBuilder;
      }
    };

    return queryBuilder;
  }
}

let supabase;

if (isMock) {
  supabase = new SupabaseInMemoryMock();
} else {
  console.log('\x1b[32m%s\x1b[0m', '✅ [Supabase] Connected to remote database.');
  supabase = createClient(supabaseUrl, supabaseKey);
}

export default supabase;
export { isMock };
