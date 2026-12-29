// SSGG Admin V2.3 — distinct login email and TEST-only invitation preview (SL-DB-007A)
document.addEventListener("DOMContentLoaded", async () => {
  // -----------------------------------------
  // ADMIN AUTHENTICATION CHECK
  // -----------------------------------------

  const {
    data: { session },
    error: sessionError
  } = await supabaseClient.auth.getSession();

  if (sessionError || !session) {
    window.location.href = "admin-login.html";
    return;
  }

  const user = session.user;

  // Confirm that the logged-in user is an authorized administrator
  const { data: adminRecord, error: adminError } =
    await supabaseClient
      .from("admin_users")
      .select("user_id, email")
      .eq("user_id", user.id)
      .maybeSingle();

  if (adminError || !adminRecord) {
    console.error("Administrator authorization failed:", adminError);

    await supabaseClient.auth.signOut();

    window.location.href = "admin-login.html";
    return;
  }

  const tableBody = document.getElementById("membersTableBody");

  // -----------------------------------------
  // LOGOUT
  // -----------------------------------------

  const logoutButton = document.getElementById("logoutButton");

  if (logoutButton) {
    logoutButton.addEventListener("click", async () => {
      logoutButton.disabled = true;
      logoutButton.textContent = "Signing out...";

      const { error } = await supabaseClient.auth.signOut();

      if (error) {
        console.error("Logout failed:", error);
        logoutButton.disabled = false;
        logoutButton.textContent = "Logout";
        return;
      }

      window.location.href = "admin-login.html";
    });
  }

  const totalMembers = document.getElementById("totalMembers");
  const activeMembers = document.getElementById("activeMembers");
  const pendingMembers = document.getElementById("pendingMembers");
  const searchInput = document.getElementById("memberSearch");

  let members = [];
  const rejectionInProgress = new Set();
  const loginActionsInProgress = new Set();

  async function loadMembers() {
    tableBody.innerHTML = `
      <tr>
        <td colspan="16" class="loading-message">
          Loading members...
        </td>
      </tr>
    `;

    const { data, error } = await supabaseClient
      .from("members")
      .select(`
        id,
        membership_number,
        full_name,
        class_year,
        matriculation_number,
        email,
        phone,
        created_at,
        status,
        approved_at,
        activated_at,
        auth_user_id,
        membership_status,
        verification_status,
        payment_status,
        membership_type,
        sponsor_member_id,
        registration_group_id,
        family_member_number,
        family_relationship,
        sasse_alumni_id,
        alumni_identity_confirmed,
        alumni_identity_confirmed_at,
        alumni_identity_confirmation_version,
        next_of_kin (
          full_name,
          relationship,
          is_primary
        )
      `)
      .order("id", { ascending: false });

    if (error) {
      console.error("Error loading members:", error);
      tableBody.innerHTML = `
        <tr>
          <td colspan="16" class="loading-message">
            Unable to load members.
          </td>
        </tr>
      `;
      return;
    }

    members = (data || []).map(member => ({
      ...member,
      raw_status: member.status,
      status:
        member.status === "rejected" || member.membership_status === "rejected"
          ? "rejected"
          : member.status === "active" && member.membership_status === "active"
          ? "active"
          : "pending"
    }));

    updateDashboard();
    displayMembers(members);
  }

  function updateDashboard() {
    totalMembers.textContent = members.length;

    const activeCount = members.filter(
      member => member.status === "active"
    ).length;

    const pendingCount = members.filter(
      member => member.status === "pending"
    ).length;

    activeMembers.textContent = activeCount;
    pendingMembers.textContent = pendingCount;
  }

  function getMember(memberId) {
    if (memberId == null) return null;
    return members.find(member => String(member.id) === String(memberId)) || null;
  }

  function getSponsor(member) {
    return getMember(member.sponsor_member_id);
  }

  function isPendingApplication(member) {
    return member?.raw_status === "pending" &&
      member.membership_status === "application_submitted";
  }

  function canReviewLogin(member) {
    return isPendingApplication(member) || (
      member?.raw_status === "active" &&
      member.membership_status === "active" &&
      member.verification_status === "verified" &&
      member.payment_status === "paid"
    );
  }

  function renderLoginActions(member) {
    if (!canReviewLogin(member)) return "";
    const id = escapeHtml(member.id);
    return `
      <div class="portal-controls">
        <button type="button" class="login-email-btn" data-member-id="${id}">
          Review Login Email
        </button>
        <button type="button" class="invite-login-btn" data-member-id="${id}">
          Preview Login (TEST)
        </button>
      </div>
    `;
  }

  function rejectionBlock(member) {
    if (!isPendingApplication(member) ||
        member.approved_at != null || member.activated_at != null ||
        member.auth_user_id != null ||
        !["individual_soba", "soba_family"].includes(member.membership_type) ||
        !["pending", "verified"].includes(member.verification_status)) {
      return "Application requires manual review.";
    }
    if (member.payment_status !== "pending") {
      return "Payment requires reconciliation before rejection.";
    }
    if (member.membership_type === "individual_soba" &&
        members.some(relative => String(relative.sponsor_member_id) === String(member.id) &&
          (relative.raw_status !== "rejected" || relative.membership_status !== "rejected"))) {
      return "Resolve sponsored family applications first.";
    }
    if (rejectionInProgress.has(String(member.id))) return "Rejection in progress.";
    return "";
  }

  const allowedRelationships = new Set(["spouse", "child", "parent", "sibling"]);

  function relationshipValue(member) {
    return String(member.family_relationship || "").trim().toLowerCase();
  }

  function familyVerificationBlock(member) {
    if (!member || member.membership_type !== "soba_family" ||
        !isPendingApplication(member) || member.verification_status !== "pending") {
      return "Application requires manual review.";
    }
    const sponsor = getSponsor(member);
    if (!allowedRelationships.has(relationshipValue(member)) ||
        member.sasse_alumni_id != null ||
        !sponsor || sponsor.membership_type !== "individual_soba" ||
        sponsor.sasse_alumni_id == null || sponsor.status === "rejected" ||
        member.registration_group_id == null ||
        String(member.registration_group_id) !== String(sponsor.registration_group_id) ||
        !Number.isSafeInteger(Number(member.family_member_number)) ||
        Number(member.family_member_number) <= 0 ||
        !sponsor.membership_number ||
        member.membership_number !== sponsor.membership_number + "-" + member.family_member_number) {
      return "Family details require manual review.";
    }
    if (sponsor.verification_status !== "verified") {
      return "Verify sponsoring SOBA first.";
    }
    return "";
  }

  function canActivate(member) {
    if (!isPendingApplication(member) ||
        member.verification_status !== "verified" ||
        member.payment_status !== "paid") return false;

    if (member.membership_type === "individual_soba") {
      return member.sasse_alumni_id != null && Boolean(member.membership_number);
    }

    if (member.membership_type !== "soba_family") return false;
    const sponsor = getSponsor(member);
    return Boolean(sponsor &&
      sponsor.membership_type === "individual_soba" &&
      sponsor.status === "active" &&
      sponsor.membership_status === "active" &&
      sponsor.verification_status === "verified" &&
      sponsor.payment_status === "paid" &&
      member.registration_group_id != null &&
      String(member.registration_group_id) === String(sponsor.registration_group_id) &&
      Number(member.family_member_number) > 0 &&
      sponsor.membership_number &&
      member.membership_number === sponsor.membership_number + "-" + member.family_member_number);
  }

  function sobaVerificationBlock(member) {
    if (!isPendingApplication(member) ||
        member.membership_type !== "individual_soba" ||
        member.verification_status !== "pending" ||
        member.sasse_alumni_id == null ||
        member.sponsor_member_id != null ||
        !member.class_year || !String(member.matriculation_number ?? "").trim()) {
      return "Alumni identity requires manual review.";
    }
    if (member.alumni_identity_confirmed !== true ||
        !member.alumni_identity_confirmed_at ||
        !String(member.alumni_identity_confirmation_version ?? "").trim()) {
      return "Applicant identity confirmation missing; manual review required.";
    }
    return "";
  }

  function renderVerification(member) {
    const isFamily = member.membership_type === "soba_family";
    const isSoba = member.membership_type === "individual_soba";
    const verified = member.verification_status === "verified";
    const pending = member.verification_status === "pending";
    const label = verified
      ? (isFamily ? "Family verified" : isSoba ? "Alumni verified" : "Verified")
      : pending ? "Pending" : "Review required";

    let action = "";
    if (!verified && pending && isPendingApplication(member)) {
      if (isFamily) {
        const block = familyVerificationBlock(member);
        action = `
          <button type="button" class="verify-family-btn"
            data-member-id="${escapeHtml(member.id)}"
            ${block ? "disabled" : ""}>Verify Family Relationship</button>
          ${block ? `<span class="verification-hint">${escapeHtml(block)}</span>` : ""}
        `;
      } else if (isSoba) {
        const block = sobaVerificationBlock(member);
        action = `
          <button type="button" class="verify-alumni-btn"
            data-member-id="${escapeHtml(member.id)}"
            ${block ? "disabled" : ""}>Verify Alumni</button>
          ${block ? `<span class="verification-hint">${escapeHtml(block)}</span>` : ""}
        `;
      } else {
        action = '<span class="verification-hint">Identity requires manual review.</span>';
      }
    }

    return `
      <div class="verification-cell">
        <span class="status status-${verified ? "verified" : "pending"}">${label}</span>
        ${action}
      </div>
    `;
  }

  function displayMembers(memberList) {
    tableBody.innerHTML = "";

    if (!memberList.length) {
      tableBody.innerHTML = `
        <tr>
          <td colspan="16" class="loading-message">
            No members found.
          </td>
        </tr>
      `;
      return;
    }

    memberList.forEach(member => {
      const kin = Array.isArray(member.next_of_kin) ? member.next_of_kin : [];
      const nok = kin.find(person => person.is_primary === true) || kin[0] || null;
      const isFamily = member.membership_type === "soba_family";
      const isSoba = member.membership_type === "individual_soba";
      const sponsor = isFamily ? getSponsor(member) : null;
      const relationship = relationshipValue(member);
      const relationshipLabel = allowedRelationships.has(relationship)
        ? relationship.charAt(0).toUpperCase() + relationship.slice(1)
        : "Review required";
      const membershipType = isFamily ? "SOBA family" : isSoba ? "SOBA" : "Review required";

      const registrationDate = member.created_at
        ? new Date(member.created_at).toLocaleDateString()
        : "";

      const row = document.createElement("tr");

      row.innerHTML = `
        <td>
          ${
            member.membership_number
              ? `<a href="member-profile.html?id=${encodeURIComponent(member.id)}"
                    class="member-profile-link">
                    ${escapeHtml(member.membership_number)}
                 </a>`
              : "—"
          }
        </td>

        <td>
          <a href="member-profile.html?id=${encodeURIComponent(member.id)}"
             class="member-profile-link">
            ${escapeHtml(member.full_name)}
          </a>
        </td>

        <td>${escapeHtml(membershipType)}</td>
        <td>${isFamily ? escapeHtml(sponsor?.membership_number || "Review required") : "—"}</td>
        <td>${isFamily ? escapeHtml(relationshipLabel) : "—"}</td>
        <td>${isFamily ? "—" : escapeHtml(member.class_year || "")}</td>
        <td>${isFamily ? "—" : escapeHtml(member.matriculation_number || "")}</td>
        <td>${escapeHtml(member.email || "")}</td>
        <td>${escapeHtml(member.phone || "")}</td>
        <td>${escapeHtml(nok ? nok.full_name : "")}</td>
        <td>${escapeHtml(nok ? nok.relationship : "")}</td>

        <td>${renderVerification(member)}</td>

        <td>
          <span class="status status-${escapeHtml(member.payment_status || "pending")}">
            ${
              member.payment_status === "paid"
                ? "Paid"
                : "Pending"
            }
          </span>
        </td>

        <td>
          <span class="status status-${escapeHtml(member.status || "pending")}">
            ${escapeHtml(
              member.status === "active"
                ? "Active"
                : member.status === "rejected"
                ? "Rejected"
                : "Pending"
            )}
          </span>
        </td>

        <td>
          <button
            class="confirm-payment-btn"
            data-member-id="${escapeHtml(member.id)}"
            ${member.payment_status === "paid" || member.status === "rejected" ? "disabled" : ""}>
            ${
              member.payment_status === "paid"
                ? "Payment Confirmed"
                : "Confirm Payment"
            }
          </button>

          ${
            !member.status || member.status === "pending"
              ? `
                <button
                  class="approve-btn"
                  data-member-id="${escapeHtml(member.id)}"
                  ${
                    canActivate(member) ? "" : "disabled"
                  }>
                  Approve & Activate
                </button>

                <button
                  class="reject-btn"
                  data-member-id="${escapeHtml(member.id)}"
                  ${rejectionBlock(member) ? "disabled" : ""}>
                  Reject
                </button>
                ${rejectionBlock(member) ? `<span class="verification-hint">${escapeHtml(rejectionBlock(member))}</span>` : ""}
              `
              : member.status === "active"
              ? "<span>Approved</span>"
              : "<span>Rejected</span>"
          }
          ${renderLoginActions(member)}
        </td>

        <td>${escapeHtml(registrationDate)}</td>
      `;

      tableBody.appendChild(row);
    });
  }

  async function rejectApplication(memberId, button) {
    if (!Number.isSafeInteger(memberId) || memberId <= 0) {
      alert("Invalid member ID.");
      return;
    }
    const member = getMember(memberId);
    if (!member || rejectionBlock(member)) {
      alert("This application cannot be rejected through the ordinary workflow.");
      return;
    }
    if (!confirm("Reject this unpaid, pending application? This does not reject other family members or change any payment or verification record.")) return;
    const rawNotes = prompt("Enter the reason for rejection (5–500 characters; do not include unnecessary sensitive information).");
    if (rawNotes == null) return;
    const notes = rawNotes.trim();
    if (notes.length < 5 || notes.length > 500) {
      alert("A rejection reason of 5–500 characters is required.");
      return;
    }
    const key = String(memberId);
    if (rejectionInProgress.has(key)) return;
    rejectionInProgress.add(key);
    button.disabled = true;
    try {
      const { data, error } = await supabaseClient.rpc("reject_member", {
        p_member_id: memberId,
        p_rejection_notes: notes
      });
      if (error || !["Application rejected successfully", "Application already rejected"].includes(data)) {
        alert("Rejection could not be confirmed. Refresh and check the application before attempting another action.");
        return;
      }
      alert(data);
    } catch {
      alert("Rejection could not be confirmed. Refresh and check the application before attempting another action.");
    } finally {
      rejectionInProgress.delete(key);
      await loadMembers();
    }
  }

  function searchMembers() {
    const searchTerm =
      searchInput.value.toLowerCase().trim();

    if (!searchTerm) {
      displayMembers(members);
      return;
    }

    const filtered = members.filter(member => {
      return (
        String(member.membership_number || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.full_name || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.class_year || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.matriculation_number || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.email || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.phone || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.membership_type || "")
          .toLowerCase().includes(searchTerm) ||
        String(member.family_relationship || "")
          .toLowerCase().includes(searchTerm) ||
        String(getSponsor(member)?.membership_number || "")
          .toLowerCase().includes(searchTerm)
      );
    });

    displayMembers(filtered);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  if (searchInput) {
    searchInput.addEventListener("input", searchMembers);
  }

  // -----------------------------------------
  // INDIVIDUAL PORTAL LOGIN — ADMINISTRATOR REVIEW
  // -----------------------------------------
  async function reviewLoginEmail(memberId, button) {
    const member = getMember(memberId);
    if (!Number.isSafeInteger(memberId) || memberId <= 0 ||
        !canReviewLogin(member) || button.disabled) return;
    const key = String(memberId);
    if (loginActionsInProgress.has(key)) return;
    loginActionsInProgress.add(key);
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = "Checking...";
    try {
      const { data: state, error } = await supabaseClient.rpc(
        "admin_get_member_login_email", { p_member_id: memberId }
      );
      if (error || !state || String(state.member_id) !== key ||
          typeof state.auth_linked !== "boolean" ||
          typeof state.manual_review_required !== "boolean" ||
          !Object.hasOwn(state, "invitation_status") ||
          !Object.hasOwn(state, "login_email") ||
          (state.login_email !== null && typeof state.login_email !== "string")) {
        alert("Unable to confirm login email status. No changes were made.");
        return;
      }

      const current = state.login_email || "";
      if (state.auth_linked || state.invitation_status !== null ||
          state.manual_review_required) {
        alert(
          "Login email: " + (current || "Not assigned") + "\n" +
          "Invitation status: " + (state.invitation_status || "Not recorded") + "\n" +
          "An existing account, invitation or review hold must be reconciled before editing."
        );
        return;
      }

      const entered = prompt(
        "Individual login email for " + (member.full_name || member.membership_number) +
        "\nCurrent: " + (current || "Not assigned") +
        "\n\nEnter a distinct email controlled by this individual. " +
        "The ordinary contact email remains unchanged. Cancel to leave it unchanged.",
        current
      );
      if (entered === null) return;
      const email = entered.trim().toLowerCase();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        alert("Enter a valid individual login email address.");
        return;
      }
      if (email === current) {
        alert("No login email changes to save.");
        return;
      }
      if (!confirm(
        "Confirm that you independently reviewed this individual's identity and control of " +
        email + ", and that it is intended for this person's individual login. " +
        "Do not use a shared household mailbox for independent logins. " +
        "No account or email will be created by saving this address."
      )) return;

      const inputNotes = prompt("Record the basis of your independent review (5–500 characters). Do not include passwords, identity document numbers or secret values.");
      if (inputNotes === null) return;
      const notes = inputNotes.trim();
      if (notes.length < 5 || notes.length > 500) {
        alert("Review notes must contain 5–500 characters.");
        return;
      }

      button.textContent = "Saving...";
      const { data, error: saveError } = await supabaseClient.rpc(
        "admin_set_member_login_email", {
          p_member_id: memberId,
          p_login_email: email,
          p_mailbox_control_confirmed: true,
          p_review_notes: notes
        }
      );
      if (saveError || ![
        "Individual login address assigned successfully",
        "Login address already assigned"
      ].includes(data)) {
        alert("Login email outcome could not be confirmed. Review the current login status before retrying." +
              (saveError?.message ? "\n" + saveError.message : ""));
        return;
      }
      alert(data + ". No login account or invitation was created.");
    } catch (_) {
      alert("Login email outcome could not be confirmed. Review the current login status before retrying.");
    } finally {
      loginActionsInProgress.delete(key);
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  async function previewLoginInvitation(memberId, button) {
    const member = getMember(memberId);
    if (!Number.isSafeInteger(memberId) || memberId <= 0 ||
        !canReviewLogin(member) || button.disabled) return;
    const key = String(memberId);
    if (loginActionsInProgress.has(key)) return;
    loginActionsInProgress.add(key);
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = "Checking...";
    try {
      // This release has no live-send path. If server mode changes, its
      // explicit mode handshake rejects this request instead of sending.
      const { data, error } = await supabaseClient.functions.invoke(
        "hyper-task",
        { body: { member_id: memberId, expected_mode: "TEST" } }
      );
      if (error || !data || data.version !== "SL-INV-2.0" ||
          data.mode !== "TEST" || data.validation_only !== true ||
          data.success !== false || typeof data.eligible !== "boolean" ||
          data.account_created !== false || data.invitation_queued !== false ||
          data.email_sent !== false) {
        alert("Invitation preview could not be verified as TEST-only. Stop and review the Edge Function mode and version.");
        return;
      }
      const reason = typeof data.message === "string" ? data.message :
        (data.eligible ? "Eligible for a first invitation" : "Not eligible for invitation");
      alert(
        "SSGG LOGIN INVITATION — TEST ONLY\n\n" +
        "Eligible: " + (data.eligible ? "Yes" : "No") + "\n" +
        "Individual login email assigned: " +
          (data.individual_login_email_assigned === true ? "Yes" : "No") + "\n" +
        reason + "\n\nNo login account was created and no invitation was sent."
      );
    } catch (_) {
      alert("Unable to confirm TEST-only preview. No live invitation should be attempted.");
    } finally {
      loginActionsInProgress.delete(key);
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  // -----------------------------------------
  // ADMIN ACTIONS
  // -----------------------------------------

  tableBody.addEventListener("click", async (event) => {
    const approveButton = event.target.closest(".approve-btn");
    const verifyButton = event.target.closest(".verify-alumni-btn");
    const familyVerifyButton = event.target.closest(".verify-family-btn");
    const paymentButton = event.target.closest(".confirm-payment-btn");
    const rejectButton = event.target.closest(".reject-btn");
    const inviteButton = event.target.closest(".invite-login-btn");
    const loginEmailButton = event.target.closest(".login-email-btn");

    if (loginEmailButton) {
      await reviewLoginEmail(Number(loginEmailButton.dataset.memberId), loginEmailButton);
      return;
    }
    if (inviteButton) {
      await previewLoginInvitation(Number(inviteButton.dataset.memberId), inviteButton);
      return;
    }

    // -----------------------------------------
    // CONFIRM PAYMENT
    // -----------------------------------------

    if (paymentButton) {
      const memberId = Number(paymentButton.dataset.memberId);

      if (!Number.isSafeInteger(memberId) || memberId <= 0) {
        alert("Invalid member ID.");
        return;
      }

      if (!confirm(
        "Have you verified receipt of the €50 registration payment?"
      )) {
        return;
      }

      const { data, error } = await supabaseClient.rpc(
        "confirm_member_payment",
        { p_member_id: memberId }
      );

      if (error) {
        alert("Unable to confirm payment: " + error.message);
        return;
      }

      alert(data);
      await loadMembers();
      return;
    }

    // -----------------------------------------
    // VERIFY FAMILY RELATIONSHIP — SL-DB-004
    // -----------------------------------------

    if (familyVerifyButton) {
      if (familyVerifyButton.disabled) return;
      const memberId = Number(familyVerifyButton.dataset.memberId);
      if (!Number.isSafeInteger(memberId) || memberId <= 0) {
        alert("Invalid member ID.");
        return;
      }

      const member = getMember(memberId);
      const block = familyVerificationBlock(member);
      if (block) {
        alert(block);
        return;
      }
      const sponsor = getSponsor(member);
      if (!confirm(
        "Verify family relationship for " + member.membership_number + " (" +
        relationshipValue(member) + ") sponsored by " + sponsor.membership_number +
        "?\n\nConfirm only if you have independently reviewed the applicant's identity and relationship to the verified sponsor. This does not confirm payment or activate membership."
      )) return;

      const enteredNotes = prompt(
        "Enter a brief verification note (5–500 characters). Do not include document numbers or other sensitive evidence.",
        ""
      );
      if (enteredNotes === null) return;
      const notes = enteredNotes.trim();
      if (notes.length < 5 || notes.length > 500) {
        alert("Verification notes must contain 5–500 characters.");
        return;
      }

      familyVerifyButton.disabled = true;
      const originalLabel = familyVerifyButton.textContent;
      familyVerifyButton.textContent = "Verifying...";
      try {
        const { data, error } = await supabaseClient.rpc("verify_family_member", {
          p_member_id: memberId,
          p_relationship_confirmed: true,
          p_verification_notes: notes
        });
        if (error) {
          alert("Family verification failed: " + error.message);
          return;
        }
        alert(typeof data === "string" ? data : "Family verification completed.");
        await loadMembers();
      } catch (error) {
        alert("Family verification could not be confirmed. Refresh and check the status before trying again.");
      } finally {
        familyVerifyButton.disabled = false;
        familyVerifyButton.textContent = originalLabel;
      }
      return;
    }

    // -----------------------------------------
    // VERIFY SASSE ALUMNI
    // -----------------------------------------

    if (verifyButton) {
      if (verifyButton.disabled) return;
      const memberId = Number(verifyButton.dataset.memberId);
      if (!Number.isSafeInteger(memberId) || memberId <= 0) {
        alert("Invalid member ID.");
        return;
      }

      const member = getMember(memberId);
      const block = sobaVerificationBlock(member);
      if (block) {
        alert(block);
        return;
      }

      if (!confirm(
        "Verify SOBA applicant " + member.membership_number +
        "?\n\nConfirm only if you have independently established that this applicant is the person in the alumni register. The database will check the selected alumni record. This does not confirm payment or activate membership."
      )) return;

      const enteredNotes = prompt(
        "Enter a brief identity verification note (5–500 characters). Do not include document numbers or other sensitive evidence.",
        ""
      );
      if (enteredNotes === null) return;
      const notes = enteredNotes.trim();
      if (notes.length < 5 || notes.length > 500) {
        alert("Verification notes must contain 5–500 characters.");
        return;
      }

      verifyButton.disabled = true;
      const originalLabel = verifyButton.textContent;
      verifyButton.textContent = "Verifying...";
      try {
        const { data, error } = await supabaseClient.rpc("verify_soba_member", {
          p_member_id: memberId,
          p_identity_confirmed: true,
          p_verification_notes: notes
        });
        if (error) {
          alert("Alumni verification failed: " + error.message);
          return;
        }
        alert(typeof data === "string" ? data : "Alumni verification completed.");
        await loadMembers();
      } catch (error) {
        alert("Alumni verification could not be confirmed. Refresh and check the status before trying again.");
      } finally {
        verifyButton.disabled = false;
        verifyButton.textContent = originalLabel;
      }
      return;
    }

    // -----------------------------------------
    // APPROVE & ACTIVATE MEMBER
    // -----------------------------------------

    if (approveButton) {
      const memberId = Number(approveButton.dataset.memberId);

      if (!Number.isSafeInteger(memberId) || memberId <= 0) {
        alert("Invalid member ID.");
        return;
      }

      const selectedMember = getMember(memberId);
      if (!canActivate(selectedMember)) {
        alert("Identity verification, payment confirmation and, for family members, sponsor activation are required.");
        return;
      }

      if (!confirm(
        "Activate this member? Identity verification and payment confirmation are required. For family members, the verified, paid sponsor must already be active."
      )) {
        return;
      }

      const { data, error } = await supabaseClient.rpc(
        "approve_member",
        { p_member_id: memberId }
      );

      if (error) {
        alert(
          "Unable to activate member: " + error.message
        );
        return;
      }

      alert(
        "Member activated successfully. " +
        "Membership number: " + data
      );

      await loadMembers();
      return;
    }

    // -----------------------------------------
    // REJECT MEMBER
    // -----------------------------------------

    if (rejectButton) {
      if (rejectButton.disabled) return;
      await rejectApplication(Number(rejectButton.dataset.memberId), rejectButton);
    }
  });

  // Load members when dashboard opens.
  await loadMembers();
});
