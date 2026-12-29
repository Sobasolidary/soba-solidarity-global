// SSGG first-time password / recovery link handling — SL-WF-003, v2.0.
// No existing browser session is accepted as evidence of a fresh link.
import {
  createPasswordLinkClient, page, notice, busy, getApprovedMember, signOutLocal, $
} from './member-common.js?v=2.0.0';

const form = $('#password-form');
const saveButton = $('#save-button');
let linkClient = null;
let authorizedUserId = null;
let authorizedMemberId = null;
let submitting = false;
const validTypes = new Set(['invite', 'recovery']);
const invalidLink = 'Open a fresh personal invitation or password-reset link. This link is missing, invalid, expired or has already been used.';
const invalidMember = 'This account does not have an active, verified and paid SSGG membership. Contact the administrator.';

function hideForm() {
  form.hidden = true;
  form.classList.add('hidden');
  busy(saveButton, true);
}

function showForm() {
  form.classList.remove('hidden');
  form.hidden = false;
  busy(saveButton, false);
}

function resetInputs() {
  $('#password').value = '';
  $('#confirm').value = '';
}

// Distinguish the two explicitly supported callback forms. A query code alone
// is a PKCE callback and requires the original code verifier; never substitute
// an unrelated local session for it. Current invitations and recovery requests
// use the configured implicit flow; token_hash callbacks can also be verified.
function readCallback(url) {
  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.slice(1));
  const hasAny = (params, keys) => keys.some(key => params.has(key));
  const exactlyOne = (params, key) =>
    params.getAll(key).length === 1 && Boolean(params.get(key));
  const failureKeys = ['error', 'error_code', 'error_description'];
  if (hasAny(query, failureKeys) || hasAny(hash, failureKeys) ||
      query.has('code') || hash.has('code')) return null;
  const queryHasToken = query.has('token_hash');
  const hashHasTokens = hasAny(hash, ['access_token', 'refresh_token']);
  // Mixed, duplicate, query-string bearer credentials, or conflicting callback
  // markers are deliberately rejected rather than trying more than one flow.
  if (hasAny(query, ['access_token', 'refresh_token']) ||
      hash.has('token_hash') || (queryHasToken && hashHasTokens)) return null;

  if (queryHasToken) {
    if (!exactlyOne(query, 'token_hash') || !exactlyOne(query, 'type') ||
        hash.has('type') || !validTypes.has(query.get('type'))) return null;
    return { kind: 'otp', token_hash: query.get('token_hash'), type: query.get('type') };
  }
  if (hashHasTokens) {
    if (!exactlyOne(hash, 'access_token') || !exactlyOne(hash, 'refresh_token') ||
        !exactlyOne(hash, 'type') || query.has('type') ||
        !validTypes.has(hash.get('type'))) return null;
    return {
      kind: 'session', access_token: hash.get('access_token'),
      refresh_token: hash.get('refresh_token')
    };
  }
  return null;
}

async function invalidate(message) {
  authorizedUserId = null;
  authorizedMemberId = null;
  hideForm();
  resetInputs();
  if (linkClient) await signOutLocal(linkClient);
  linkClient = null;
  notice(message, true);
}

async function init() {
  hideForm();
  let callback = null;
  try {
    callback = readCallback(new URL(window.location.href));
    // Remove tokens and query parameters even on invalid/expired links.
    // The HTML includes a no-referrer policy; no credentials are logged.
    window.history.replaceState({}, '', window.location.pathname);
    if (!callback) {
      notice(invalidLink, true);
      return;
    }

    linkClient = createPasswordLinkClient();
    let result;
    if (callback.kind === 'otp') {
      result = await linkClient.auth.verifyOtp({
        token_hash: callback.token_hash, type: callback.type
      });
    } else {
      result = await linkClient.auth.setSession({
        access_token: callback.access_token, refresh_token: callback.refresh_token
      });
    }
    callback = null;
    const userId = result?.data?.session?.user?.id;
    if (result?.error || !userId ||
        (result?.data?.user?.id && result.data.user.id !== userId)) {
      await invalidate(invalidLink);
      return;
    }
    const member = await getApprovedMember(linkClient, userId);
    if (!member || member.id == null) {
      await invalidate(invalidMember);
      return;
    }
    authorizedUserId = userId;
    authorizedMemberId = String(member.id);
    showForm();
    notice('Personal link verified. Create your new password.');
  } catch (_) {
    callback = null;
    await invalidate(invalidLink);
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting || !linkClient || !authorizedUserId || !authorizedMemberId || form.hidden) return;
  const password = $('#password').value;
  const confirmation = $('#confirm').value;
  if (password.length < 12 || password.length > 128) {
    notice('Use a password of 12–128 characters.', true);
    return;
  }
  if (password !== confirmation) {
    notice('Passwords do not match.', true);
    return;
  }

  submitting = true;
  busy(saveButton, true);
  try {
    // Recheck the same member's active, verified, paid state immediately before
    // changing the linked Auth account's password. No password is ever written
    // to the members table. The user must sign in separately afterwards.
    const member = await getApprovedMember(linkClient, authorizedUserId);
    if (!member || String(member.id) !== authorizedMemberId) {
      await invalidate(invalidMember);
      return;
    }

    const { data, error } = await linkClient.auth.updateUser({ password });
    if (error) {
      notice('Unable to save the password. Check the password requirements or request a fresh link.', true);
      return;
    }
    if (data?.user?.id !== authorizedUserId) {
      await invalidate('Password update outcome could not be confirmed. Try signing in or request a new reset link.');
      return;
    }
    authorizedUserId = null;
    authorizedMemberId = null;
    hideForm();
    resetInputs();
    await signOutLocal(linkClient);
    linkClient = null;
    notice('Password saved. Sign in using your individual login email and new password.');
    window.location.replace(page('member-login.html?password=updated'));
  } catch (_) {
    await invalidate('Password update outcome could not be confirmed. Try signing in or request a fresh reset link.');
  } finally {
    submitting = false;
    if (linkClient && authorizedUserId && !form.hidden) {
      busy(saveButton, false);
    }
  }
});

init();
