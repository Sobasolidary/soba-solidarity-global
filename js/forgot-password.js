// SSGG individual account password recovery — SL-WF-003, v2.0.
import {
  createPasswordLinkClient, page, notice, busy,
  normalizeLoginEmail, validLoginEmail, $
} from './member-common.js?v=2.0.0';

const form = $('#reset-form');
const generic = 'If an eligible account uses this individual login email and the request can be processed, password reset instructions will be sent. Check your inbox and spam folder. If nothing arrives, try later or contact SSGG administration.';
let submitting = false;
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  const email = normalizeLoginEmail($('#email').value);
  if (!validLoginEmail(email)) {
    notice('Enter a valid individual login email address.', true);
    return;
  }
  const button = $('#reset-button');
  submitting = true;
  busy(button, true);
  try {
    const client = createPasswordLinkClient();
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: page('set-password.html')
    });
    // The SDK may return an error rather than throw. Never disclose account
    // existence, provider responses, mailbox contents, or credentials.
    if (error) {
      notice(generic);
      return;
    }
    notice(generic);
  } catch (_) {
    notice(generic);
  } finally {
    submitting = false;
    busy(button, false);
  }
});
