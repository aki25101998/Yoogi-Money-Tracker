require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { encryptBackup } = require('./backupCrypto.cjs');

const MONTHLY_TABLES = ['monthly_daily_budget_settings', 'net_worth_snapshots'];
const TABLES = [
  'settings', 'abbreviations', 'ai_memory', 'lenders', 'debtors', 'payers',
  'categories', 'wallets', 'installments', 'debts', 'recurring_transactions',
  'transactions', 'ai_chat_history', 'budget_settings', 'budget_portfolios', 'daily_budget_settings',
  ...MONTHLY_TABLES
];

async function readTable(supabase, table) {
  const isMonthly = MONTHLY_TABLES.includes(table);
  const key = isMonthly || table === 'daily_budget_settings' ? 'user_id' : 'id';
  const rows = [];
  let lastRow;
  while (true) {
    let query = supabase.from(table).select('*').order(key).limit(500);
    if (isMonthly) {
      query = query.order('month');
      if (lastRow) {
        query = query.or(`user_id.gt.${lastRow.user_id},and(user_id.eq.${lastRow.user_id},month.gt.${lastRow.month})`);
      }
    } else if (lastRow) {
      query = query.gt(key, lastRow[key]);
    }
    const { data, error } = await query;
    if (error) throw new Error('Failed to back up table ' + table + ': ' + error.message);
    if (!data.length) return rows;
    rows.push(...data);
    lastRow = data.at(-1);
  }
}

async function backupDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');

  const encrypt = process.argv.includes('--encrypt');
  const output = path.resolve(process.env.YOOGI_BACKUP_FILE || path.join(__dirname, '..',
    encrypt ? 'db_backup.json.enc' : 'db_backup.json'));
  const publicKey = encrypt ? await fs.readFile(path.join(__dirname, 'backup-public.pem')) : null;
  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const backup = {};
  for (const table of TABLES) {
    backup[table] = await readTable(supabase, table);
    console.log('Backed up ' + backup[table].length + ' rows from ' + table);
  }

  const temporary = output + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporary, JSON.stringify(encrypt ? encryptBackup(backup, publicKey) : backup), { mode: 0o600 });
    await fs.rename(temporary, output);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  console.log('Backup saved to ' + output);
}

backupDb().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
