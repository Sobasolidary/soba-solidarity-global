// SSGG individual member login — SL-WF-003, v2.0.
import {
  supabase, page, notice, busy, getApprovedMember, signOutLocal,
  normalizeLoginEmail, validLoginEmail, $
} from './member-common.js?v=2.0.0';

const form = $('#login-form');
// This navigation flag is a display hint, never a proof of authentication.
if (new URL(window.location.href).searchParams.get('password') === 'updated') {
  notice('Sign in with your individual login email and new password.');
  window.history.replaceState({}, '', window.location.pathname);
}
let submitting = false;
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  const email = normalizeLoginEmail($('#email').value);
  const password = $('#password').value;
  if (!validLoginEmail(email) || !password) {
    notice('Enter your individual login email and password.', true);
    return;
  }
  submitting = true;
  const button = $('#login-button');
  busy(button, true);
  let signedIn = false;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      notice('Unable to sign in. Check your individual login email and password.', true);
      return;
    }
    signedIn = true;
    const userId = data?.user?.id;
    if (!userId || data?.session?.user?.id !== userId) {
      await signOutLocal(supabase);
      notice('Unable to confirm your login session. Please try again.', true);
      return;
    }
    const member = await getApprovedMember(supabase, userId);
    if (!member) {
      await signOutLocal(supabase);
      notice('This account does not have an active, verified and paid SSGG membership. Contact the administrator.', true);
      return;
    }
    $('#password').value = '';
    window.location.replace(page('member-dashboard.html'));
  } catch (_) {
    if (signedIn) await signOutLocal(supabase);
    notice('Unable to confirm member access. Please try again or contact the administrator.', true);
  } finally {
    $('#password').value = '';
    submitting = false;
    busy(button, false);
  }
});
