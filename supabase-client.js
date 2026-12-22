import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm';

export const SUPABASE_URL = 'https://kbiydvatzjndkcjoivah.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_59sPUj1L4Yz6Tax9ITl6sQ_ih7eJ7ww';
export const ADMIN_USER_ID = 'e85ed60b-a6bb-4847-bb72-5227bd2a4f63';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
