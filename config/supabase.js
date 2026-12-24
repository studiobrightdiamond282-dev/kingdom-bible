'use strict';
/* These defaults point at the Kingdom Bible project created for this migration.
   SUPABASE_ANON_KEY is a publishable browser key (safe to expose); never place a
   service_role key here. Render's premium-store persistence uses a separate secret
   environment variable that is not referenced by the static build. */
const DEFAULT_SUPABASE_URL='https://nbfmiribzxaxopqaijkg.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY='sb_publishable_SBKh-1hIwLBmjY8a7066FQ_cmDRPTax';
const SUPABASE_URL=String(process.env.SUPABASE_URL||DEFAULT_SUPABASE_URL).trim().replace(/\/+$/,'');
const SUPABASE_PUBLISHABLE_KEY=String(process.env.SUPABASE_ANON_KEY||process.env.SUPABASE_PUBLISHABLE_KEY||DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
const SUPABASE_GOOGLE_ENABLED=/^(1|true|yes|on)$/i.test(String(process.env.SUPABASE_GOOGLE_ENABLED||''));
module.exports={SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,SUPABASE_GOOGLE_ENABLED};
