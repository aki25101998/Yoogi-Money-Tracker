require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SERVICE_KEY = 'REMOVED_SUPABASE_SERVICE_ROLE';
const supabase = createClient(process.env.VITE_SUPABASE_URL, SERVICE_KEY);

async function check() {
    const { data, error } = await supabase.from('transactions').select('*').limit(1);
    if (error) throw error;
    
    if (data.length > 0) {
        console.log("Cols:", Object.keys(data[0]));
    }
}
check().catch(console.error);
