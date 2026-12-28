// SSGG Admin V2.0 — family-aware verification (SL-DB-004)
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
        membership_status,
        verification_status,
        payment_status,
        membership_type,
        sponsor_member_id,
        registration_group_id,
        family_member_number,
        family_relationship,
        sasse_alumni_id,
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
      } else if (isSoba && member.sasse_alumni_id != null) {
        action = `
          <button type="button" class="verify-alumni-btn"
            data-member-id="${escapeHtml(member.id)}">Verify Alumni</button>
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
                  data-member-id="${escapeHtml(member.id)}">
                  Reject
                </button>
              `
              : member.status === "active"
              ? `
                <span>Approved</span>
                ${
                  member.verification_status === "verified" &&
                  member.payment_status === "paid" &&
                  member.membership_status === "active"
                    ? `
                      <button
                        type="button"
                        class="invite-login-btn"
                        data-member-id="${escapeHtml(member.id)}">
                        Send Login Invitation
                      </button>
                    `
                    : ""
                }
              `
              : `<span>Rejected</span>`
          }
        </td>

        <td>${escapeHtml(registrationDate)}</td>
      `;

      tableBody.appendChild(row);
    });
  }

  async function updateMemberStatus(memberId, newStatus) {
    const action =
      newStatus === "active" ? "approve" : "reject";

    if (!confirm(
      "Are you sure you want to " + action + " this member?"
    )) {
      return;
    }

    if (newStatus === "active") {
      const { data, error } = await supabaseClient.rpc(
        "approve_member",
        { p_member_id: memberId }
      );

      if (error) {
        console.error("Error approving member:", error);
        alert("Unable to approve member: " + error.message);
        return;
      }

      await loadMembers();

      alert(
        "Member approved successfully.\n\nMembership Number: " + data
      );
      return;
    }

    const { error } = await supabaseClient
      .from("members")
      .update({
        status: "rejected"
      })
      .eq("id", memberId);

    if (error) {
      console.error("Error rejecting member:", error);
      alert("Unable to reject member.");
      return;
    }

    await loadMembers();
    alert("Member rejected successfully.");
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
  // ADMIN ACTIONS
  // -----------------------------------------

  tableBody.addEventListener("click", async (event) => {
    const approveButton = event.target.closest(".approve-btn");
    const verifyButton = event.target.closest(".verify-alumni-btn");
    const familyVerifyButton = event.target.closest(".verify-family-btn");
    const paymentButton = event.target.closest(".confirm-payment-btn");
    const rejectButton = event.target.closest(".reject-btn");
    const inviteButton = event.target.closest(".invite-login-btn");

    // -----------------------------------------
    // SEND MEMBER LOGIN INVITATION
    // -----------------------------------------

    if (inviteButton) {
      const memberId = Number(inviteButton.dataset.memberId);

      if (!Number.isSafeInteger(memberId) || memberId <= 0) {
        alert("Invalid member ID.");
        return;
      }

      const member = members.find(m => m.id === memberId);

      if (
        !member ||
        member.status !== "active" ||
        member.membership_status !== "active" ||
        member.verification_status !== "verified" ||
        member.payment_status !== "paid"
      ) {
        alert("This member is not eligible for an invitation.");
        return;
      }

      if (!confirm(
        `Send a member login invitation to ${member.full_name}?`
      )) {
        return;
      }

      inviteButton.disabled = true;
      const originalLabel = inviteButton.textContent;
      inviteButton.textContent = "Sending...";

      try {
        const { data, error } = await supabaseClient.functions.invoke(
          "hyper-task",
          { body: { member_id: memberId } }
        );

        if (error) {
          let detail = error.message || "Unknown error";

          if (
            error.context &&
            typeof error.context.json === "function"
          ) {
            try {
              const response = await error.context.json();
              detail =
                response.error ||
                response.message ||
                detail;
            } catch (_) {
              // Response may not be JSON.
            }
          }

          throw new Error(detail);
        }

        if (!data?.success) {
          alert(
            data?.message ||
            data?.error ||
            "Invitation not sent."
          );
          return;
        }

        alert(
          "Invitation submitted to the email provider. " +
          "Check Resend delivery status."
        );

      } catch (err) {
        console.error("Member invitation failed:", err);

        alert(
          "Unable to send invitation: " +
          (err.message || "Unknown error")
        );

      } finally {
        inviteButton.disabled = false;
        inviteButton.textContent = originalLabel;
      }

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
      const memberId = Number(verifyButton.dataset.memberId);

      if (!Number.isSafeInteger(memberId) || memberId <= 0) {
        alert("Invalid member ID.");
        return;
      }

      const selectedMember = getMember(memberId);
      if (!isPendingApplication(selectedMember) ||
          selectedMember.membership_type !== "individual_soba" ||
          selectedMember.verification_status !== "pending" ||
          selectedMember.sasse_alumni_id == null) {
        alert("This application is not eligible for alumni verification.");
        return;
      }

      if (!confirm(
        "Verify this SOBA member against the Sasse alumni database? Confirm independently that the applicant is the person identified in that record."
      )) {
        return;
      }

      const { data: member, error: fetchError } =
        await supabaseClient
          .from("members")
          .select(
            "class_year, matriculation_number, sasse_alumni_id, membership_type"
          )
          .eq("id", memberId)
          .eq("membership_type", "individual_soba")
          .single();

      if (fetchError) {
        alert(
          "Unable to retrieve member: " + fetchError.message
        );
        return;
      }

      if (!member || member.membership_type !== "individual_soba" ||
          member.sasse_alumni_id == null) {
        alert("This applicant requires manual alumni review.");
        return;
      }

      const { data, error } = await supabaseClient.rpc(
        "verify_sasse_alumni",
        {
          p_class_year: member.class_year,
          p_matriculation_number:
            String(member.matriculation_number)
        }
      );

      if (error) {
        alert(
          "Alumni verification failed: " + error.message
        );
        return;
      }

      const match = Array.isArray(data) ? data[0] : null;

      if (!match?.verified) {
        alert(
          "No matching alumni record found. " +
          "Manual review required."
        );
        return;
      }

      if (
        Number(match.alumni_id) !==
        Number(member.sasse_alumni_id)
      ) {
        alert(
          "Alumni record mismatch. Manual review required."
        );
        return;
      }

      const { error: updateError } =
        await supabaseClient
          .from("members")
          .update({
            verification_status: "verified"
          })
          .eq("id", memberId)
          .eq("sasse_alumni_id", match.alumni_id)
          .eq("membership_type", "individual_soba")
          .eq("status", "pending")
          .eq("membership_status", "application_submitted")
          .eq("verification_status", "pending")
          .select("id, verification_status")
          .single();

      if (updateError) {
        alert(
          "Unable to update verification: " +
          updateError.message
        );
        return;
      }

      alert("Alumni verified successfully.");
      await loadMembers();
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
      await updateMemberStatus(
        Number(rejectButton.dataset.memberId),
        "rejected"
      );
    }
  });

  // Load members when dashboard opens.
  await loadMembers();
});
