// SL-WF-003D — SSGG digital membership card v2.0.
// The same approved-member helper and member session are used across the portal.
// Server-side row-level security remains the actual data access boundary.
import { supabase, getApprovedMember } from './member-common.js?v=2.0.0';

const message = document.getElementById('message');
const content = document.getElementById('card-content');
const actions = document.getElementById('card-actions');
const signIn = document.getElementById('card-sign-in');
const printButton = document.getElementById('print-card');
const nameField = document.getElementById('member-name');
const numberField = document.getElementById('member-number');
const yearField = document.getElementById('class-year');

// The preview parameter affects styling only, not membership authorization.
if (new URLSearchParams(window.location.search).get('preview') === '1') {
  document.body.classList.add('preview');
}

let generation = 0;
let currentUserId = null;
let currentMemberId = null;
let observedUserId = null;
let sessionChanged = false;
let authorized = false;

function clearCard(text = 'Checking your membership…', showSignIn = false) {
  authorized = false;
  content.hidden = true;
  actions.hidden = true;
  printButton.disabled = true;
  nameField.textContent = '';
  numberField.textContent = '';
  yearField.textContent = '';
  message.textContent = text;
  message.hidden = false;
  signIn.hidden = !showSignIn;
}
function invalidate(text, showSignIn = false) {
  generation += 1;
  clearCard(text, showSignIn);
}

function eligible(member) {
  return member?.id != null && Boolean(member.auth_user_id) &&
    member.status === 'active' &&
    member.membership_status === 'active' &&
    member.verification_status === 'verified' &&
    member.payment_status === 'paid' &&
    typeof member.full_name === 'string' && member.full_name.trim() !== '' &&
    typeof member.membership_number === 'string' && member.membership_number.trim() !== '';
}

function renderCard(member) {
  nameField.textContent = member.full_name;
  numberField.textContent = member.membership_number;
  yearField.textContent = member.class_year == null || member.class_year === ''
    ? '—' : String(member.class_year);
  currentUserId = member.auth_user_id;
  currentMemberId = member.id;
  message.hidden = true;
  signIn.hidden = true;
  content.hidden = false;
  actions.hidden = false;
  printButton.disabled = false;
  authorized = true;
}

const deniedMessage = 'This card is available only to verified, paid and activated SSGG members. Please sign in with your individual member account.';

async function loadCard(printAfterCheck = false) {
  if (sessionChanged || document.hidden) return;
  if (printAfterCheck && !authorized) return;
  const attempt = ++generation;
  const expectedUserId = currentUserId ?? observedUserId;
  const expectedMemberId = currentMemberId;
  clearCard();
  try {
    const member = await getApprovedMember(supabase, expectedUserId);
    if (attempt !== generation || sessionChanged || document.hidden) return;
    if (!eligible(member) ||
        (expectedUserId !== null && member.auth_user_id !== expectedUserId) ||
        (observedUserId !== null && member.auth_user_id !== observedUserId) ||
        (expectedMemberId !== null && String(member.id) !== String(expectedMemberId))) {
      clearCard(deniedMessage, true);
      return;
    }

    // Recheck the same Auth UUID and member ID before presenting the card,
    // including before a Print / Save as PDF request.
    const confirmed = await getApprovedMember(supabase, member.auth_user_id);
    if (attempt !== generation || sessionChanged || document.hidden) return;
    if (!eligible(confirmed) || confirmed.auth_user_id !== member.auth_user_id ||
        String(confirmed.id) !== String(member.id) ||
        (observedUserId !== null && confirmed.auth_user_id !== observedUserId)) {
      clearCard(deniedMessage, true);
      return;
    }
    renderCard(confirmed);
    if (printAfterCheck) window.print();
  } catch (_) {
    if (attempt !== generation || sessionChanged || document.hidden) return;
    clearCard('Unable to securely load your membership card. Please refresh or contact the administrator.', true);
  }
}

printButton.addEventListener('click', () => {
  if (authorized && !content.hidden && !printButton.disabled) void loadCard(true);
});

supabase.auth.onAuthStateChange((event, session) => {
  const nextId = session?.user?.id ?? null;
  if (event === 'SIGNED_OUT' ||
      (nextId && ((currentUserId && nextId !== currentUserId) ||
                  (observedUserId && nextId !== observedUserId)))) {
    sessionChanged = true;
    invalidate('Your member session has changed. Sign in again to view your membership card.', true);
    return;
  }
  if (nextId) observedUserId = nextId;
});

// Clear private fields when the page is hidden or restored from browser history.
// A foreground or restored page always performs a fresh eligibility check.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    invalidate(sessionChanged ? 'Your member session has changed. Sign in again.' : undefined, sessionChanged);
  } else if (!sessionChanged) {
    void loadCard();
  }
});
window.addEventListener('pagehide', () => invalidate(
  sessionChanged ? 'Your member session has changed. Sign in again.' : undefined, sessionChanged
));
window.addEventListener('pageshow', event => {
  if (event.persisted && !sessionChanged) void loadCard();
});

// Ctrl+P and browser menu printing cannot await a network check.
// Never print previously cleared or unapproved private fields.
window.addEventListener('beforeprint', () => {
  if (!authorized || sessionChanged) clearCard(deniedMessage, true);
});

clearCard();
void loadCard();
