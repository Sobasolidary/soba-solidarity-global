// SSGG member dashboard v2.1 — SL-WF-003D.
// Read-only member portal. The database RLS remains the access control boundary.
import {
  supabase, page, notice, getApprovedMember, signOutLocal, busy, $
} from './member-common.js?v=2.0.0';

const dashboard = $('#dashboard');
const card = $('#digital-membership-card');
const previewHost = $('#card-preview');
const cardLink = $('#open-card');
const welcome = $('#welcome');
const logout = $('#logout');
const membership = $('#membership');
const contact = $('#contact');
const kinPanel = $('#kin');

let generation = 0;
let currentUserId = null;
let leaving = false;
let logoutRetry = false;

function clearPrivate() {
  dashboard.hidden = true;
  dashboard.classList.add('hidden');
  card.hidden = true;
  previewHost.replaceChildren();
  cardLink.removeAttribute('href');
  membership.replaceChildren();
  contact.replaceChildren();
  kinPanel.replaceChildren();
  welcome.textContent = 'Checking membership access…';
}

function invalidate() {
  generation += 1;
  clearPrivate();
}

function eligible(member) {
  return member?.id != null && Boolean(member.auth_user_id) &&
    member.status === 'active' &&
    member.membership_status === 'active' &&
    member.verification_status === 'verified' &&
    member.payment_status === 'paid';
}

function detail(parent, label, value) {
  const row = document.createElement('div');
  row.className = 'detail';
  const name = document.createElement('span');
  name.textContent = label;
  const content = document.createElement('strong');
  content.textContent = value == null || value === '' ? '—' : String(value);
  row.append(name, content);
  parent.append(row);
}

function displayDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString();
}

function renderMember(member, kin) {
  welcome.textContent = 'Welcome, ' + (member.full_name || 'member');
  [
    ['Membership number', member.membership_number],
    ['SASSE class year', member.class_year],
    ['Identity verification', member.verification_status],
    ['Registration payment', member.payment_status],
    ['Membership', member.membership_status],
    ['Activated on', displayDate(member.activated_at)]
  ].forEach(item => detail(membership, ...item));
  [
    ['Contact email', member.email],
    ['Phone', member.phone],
    ['Address', member.address],
    ['City', member.city],
    ['Country', member.country]
  ].forEach(item => detail(contact, ...item));

  if (!kin.length) {
    detail(kinPanel, 'Next of kin', 'Not recorded');
  } else {
    const ordered = [...kin].sort((a, b) => Number(b.is_primary === true) - Number(a.is_primary === true));
    ordered.forEach((person, index) => {
      const heading = document.createElement('h3');
      heading.textContent = 'Contact ' + (index + 1) + (person.is_primary === true ? ' (primary)' : '');
      kinPanel.append(heading);
      [
        ['Full name', person.full_name],
        ['Relationship', person.relationship],
        ['Phone', person.phone],
        ['Email', person.email],
        ['Address', person.address],
        ['Country', person.country]
      ].forEach(item => detail(kinPanel, ...item));
    });
  }

  currentUserId = member.auth_user_id;
  dashboard.classList.remove('hidden');
  dashboard.hidden = false;
  // Create the card iframe only after the dashboard eligibility and ownership
  // checks have completed. The card page itself rechecks the member session.
  const iframe = document.createElement('iframe');
  iframe.className = 'membership-card-preview';
  iframe.title = 'SOBA Digital Membership Card';
  iframe.referrerPolicy = 'no-referrer';
  iframe.loading = 'lazy';
  const cardUrl = page('member-card.html?v=2.0.0');
  iframe.src = cardUrl + '&preview=1';
  previewHost.replaceChildren(iframe);
  cardLink.href = cardUrl;
  card.hidden = false;
}

async function denyAccess() {
  leaving = true;
  invalidate();
  await signOutLocal(supabase);
  window.location.replace(page('member-login.html'));
}

async function loadDashboard() {
  if (leaving || document.hidden) return;
  const attempt = ++generation;
  clearPrivate();
  const message = $('#message');
  message.hidden = true;
  message.textContent = '';
  try {
    const member = await getApprovedMember(supabase);
    if (attempt !== generation || leaving || document.hidden) return;
    if (!eligible(member)) {
      await denyAccess();
      return;
    }
    // Never use a contact email or an ID supplied in the URL as the owner key.
    // The eligibility helper obtains the verified Auth UUID and matching member.
    currentUserId = member.auth_user_id;
    const { data: kin, error } = await supabase.from('next_of_kin')
      .select('member_id,full_name,relationship,phone,email,address,country,is_primary')
      .eq('member_id', member.id);
    if (attempt !== generation || leaving || document.hidden) return;
    if (error || !Array.isArray(kin) ||
        kin.some(person => person?.member_id == null || String(person.member_id) !== String(member.id))) {
      throw new Error('Membership contact read could not be verified');
    }

    // Reconfirm the same authenticated member after the second read and before
    // inserting ANY personal data into the page.
    const confirmed = await getApprovedMember(supabase, member.auth_user_id);
    if (attempt !== generation || leaving || document.hidden) return;
    if (!eligible(confirmed) || confirmed.auth_user_id !== member.auth_user_id ||
        String(confirmed.id) !== String(member.id)) {
      await denyAccess();
      return;
    }
    renderMember(confirmed, kin);
  } catch (_) {
    if (attempt !== generation || leaving || document.hidden) return;
    clearPrivate();
    welcome.textContent = 'Membership details unavailable.';
    notice('Could not securely load your membership details. Please contact the administrator or sign in again.', true);
  }
}

logout.addEventListener('click', async () => {
  if (leaving && !logoutRetry) return;
  leaving = true;
  logoutRetry = false;
  invalidate();
  busy(logout, true);
  try {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
    window.location.replace(page('member-login.html'));
  } catch (_) {
    // Do not display private content or report a successful logout on error.
    welcome.textContent = 'Sign-out could not be confirmed.';
    notice('Sign-out could not be confirmed. Retry or close this browser window.', true);
    logoutRetry = true;
    busy(logout, false);
  }
});

// While switching accounts or losing a session, remove already displayed data.
// No asynchronous Supabase calls are made inside this event callback.
supabase.auth.onAuthStateChange((event, session) => {
  if (leaving) return;
  if (event === 'SIGNED_OUT' ||
      (currentUserId && session?.user?.id && session.user.id !== currentUserId)) {
    leaving = true;
    invalidate();
    window.location.replace(page('member-login.html'));
  }
});

// Do not preserve private details in an inactive or restored page. A returning
// member gets a fresh server-authenticated ownership and eligibility check.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) invalidate();
  else if (!leaving) void loadDashboard();
});
window.addEventListener('pagehide', invalidate);
window.addEventListener('pageshow', event => {
  if (event.persisted && !leaving) void loadDashboard();
});

clearPrivate();
void loadDashboard();
