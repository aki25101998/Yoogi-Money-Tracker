require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { decryptBackup } = require('./backupCrypto.cjs');

const legacyTables = [
  'settings', 'abbreviations', 'ai_memory', 'lenders', 'debtors', 'payers',
  'categories', 'wallets', 'installments', 'debts', 'recurring_transactions', 'transactions'
];
const extraTables = ['ai_chat_history', 'budget_settings', 'budget_portfolios', 'daily_budget_settings'];
const monthlyTables = ['monthly_daily_budget_settings', 'net_worth_snapshots'];

async function restoreDb() {
  const [backupFile, confirmation] = process.argv.slice(2);
  if (!backupFile || confirmation !== '--replace-my-data') {
    throw new Error('Usage: npm run restore-db -- <backup file> --replace-my-data');
  }

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const sessionToken = process.env.SUPABASE_USER_ACCESS_TOKEN;
  if (!url || !publicKey || !sessionToken) throw new Error('A Supabase URL, public key and user session token are required.');

  const saved = JSON.parse(await fs.readFile(backupFile, 'utf8'));
  const data = saved.format ? decryptBackup(saved, await fs.readFile(
    process.env.YOOGI_BACKUP_PRIVATE_KEY_FILE || path.join(os.homedir(), '.yoogi-money-tracker', 'backup.private.pem')
  )) : saved;
  const version = monthlyTables.some(table => table in data) ? 3 : extraTables.some(table => table in data) ? 2 : 1;
  const tableNames = [...legacyTables, ...(version >= 2 ? extraTables : []), ...(version === 3 ? monthlyTables : [])];
  if (!tableNames.every(table => Array.isArray(data[table]))) throw new Error('Backup is missing required tables.');

  const supabase = createClient(url, publicKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error: authError } = await supabase.auth.getUser(sessionToken);
  if (authError || !user) throw new Error('Supabase could not verify the user session.');

  const tables = Object.fromEntries(tableNames.map(table => [table, data[table].filter(row => row.user_id === user.id)]));
  const counts = Object.fromEntries(tableNames.map(table => [table, tables[table].length]));
  if (!Object.values(counts).some(Boolean)) throw new Error('No rows in this backup belong to the signed-in user.');

  const { error } = await supabase.rpc('restore_user_data_atomic', {
    p_user_id: user.id,
    p_payload: version >= 2 ? { version, tables, counts } : tables
  }).setHeader('Authorization', 'Bearer ' + sessionToken);
  if (error) throw new Error(error.message);
  console.log('Restored the signed-in user’s data in one database transaction.');
}

restoreDb().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
