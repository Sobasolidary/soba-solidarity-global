// SSGG member authentication 2.0 (SL-WF-003) — public client configuration only.
// The normal member session has its own storage key, separate from the admin
// dashboard's default client. Invitation/recovery links use a transient client.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY, SITE_BASE } from './member-config.js';

const publicConfigValid = typeof SUPABASE_URL === 'string' &&
  SUPABASE_URL.startsWith('https://') &&
  typeof SUPABASE_ANON_KEY === 'string' &&
  SUPABASE_ANON_KEY.length > 10 &&
  !SUPABASE_ANON_KEY.startsWith('PASTE_') &&
  !SUPABASE_ANON_KEY.startsWith('sb_secret_') &&
  typeof SITE_BASE === 'string' && SITE_BASE.startsWith('https://');

if (!publicConfigValid) {
  document.body.insertAdjacentHTML('afterbegin',
    '<p class="message error" role="alert">Member portal configuration is incomplete. Contact SSGG administration.</p>');
  throw new Error('Public member portal configuration unavailable');
}

// No shared client is allowed to automatically consume callback credentials.
// The current custom invitation and password reset flow is browser-only
// implicit auth; explicit token_hash links are supported on set-password.
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storageKey: 'ssgg-member-session-v2',
    detectSessionInUrl: false,
    autoRefreshToken: true,
    persistSession: true,
    flowType: 'implicit'
  }
});

export function createPasswordLinkClient() {
  // Explicit private, empty memory storage; not the portal/admin session store.
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); }
  };
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storageKey: 'ssgg-member-link-session-v2',
      storage,
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: false,
      flowType: 'implicit'
    }
  });
}

export const page = name => new URL(name, SITE_BASE).href;
export const $ = selector => document.querySelector(selector);
export const normalizeLoginEmail = value => String(value ?? '').trim().toLowerCase();
export const validLoginEmail = email => email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export function notice(message, error = false) {
  const el = $('#message');
  if (!el) return;
  el.textContent = message;
  el.className = 'message' + (error ? ' error' : '');
  el.hidden = false;
}

export function busy(button, value) {
  if (button) button.disabled = Boolean(value);
}

export async function signOutLocal(client = supabase) {
  // Do not sign out an unrelated admin session or other devices.
  try { await client.auth.signOut({ scope: 'local' }); }
  catch (_) { /* No redirect to private pages follows an unsuccessful check. */ }
}

export async function getApprovedMember(client = supabase, expectedUserId = null) {
  // getUser performs an authoritative Auth check; merely finding a local
  // cached session is not an eligibility check.
  const { data: authData, error: authError } = await client.auth.getUser();
  const user = authData?.user;
  if (authError || !user?.id) return null;
  if (expectedUserId !== null && user.id !== expectedUserId) return null;

  // 'email' here is membership CONTACT information, never an identity key.
  // Authentication linkage is the unique UUID, and RLS still enforces access.
  const { data, error } = await client.from('members')
    .select('id,auth_user_id,full_name,email,membership_number,class_year,phone,address,city,country,verification_status,payment_status,membership_status,status,activated_at')
    .eq('auth_user_id', user.id)
    .eq('status', 'active')
    .eq('membership_status', 'active')
    .eq('verification_status', 'verified')
    .eq('payment_status', 'paid')
    .maybeSingle();
  if (error) throw new Error('Membership eligibility could not be checked');
  if (!data || data.auth_user_id !== user.id ||
      data.status !== 'active' || data.membership_status !== 'active' ||
      data.verification_status !== 'verified' || data.payment_status !== 'paid') return null;
  return data;
}
