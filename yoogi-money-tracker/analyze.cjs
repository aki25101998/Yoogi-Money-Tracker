require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const SERVICE_KEY = 'REMOVED_SUPABASE_SERVICE_ROLE';
const supabase = createClient(process.env.VITE_SUPABASE_URL, SERVICE_KEY);

async function check() {
    const { data: txns, error } = await supabase.from('transactions').select('*').in('category_id', ['l96A5FO5pecrBzG7vHcr', 'Pv0ctm9CXR5DU9582vAn', 'transfer', 'loan_given', 'loan_repaid']);
    if (error) throw error;
    
    // Let's analyze subcategory_id distribution
    const subcats = {};
    for (const tx of txns) {
        if (!subcats[tx.subcategory_id]) subcats[tx.subcategory_id] = 0;
        subcats[tx.subcategory_id]++;
    }
    
    console.log("Subcategory counts:", subcats);
}
check().catch(console.error);
