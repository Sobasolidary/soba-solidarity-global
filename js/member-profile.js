// SSGG administrator member profile V2.0 — SL-DB-006B.2
// All member and primary next-of-kin contact changes use one audited RPC.
// Identity, membership, payment and account email are read-only here.
document.addEventListener("DOMContentLoaded", async () => {
    "use strict";
    const $ = id => document.getElementById(id);
    const profileMessage = $("profileMessage");
    const profileContent = $("profileContent");
    const editMemberButton = $("editMemberButton");
    const editMemberForm = $("editMemberForm");
    const cancelEditButton = $("cancelEditButton");
    const memberId = Number(new URLSearchParams(window.location.search).get("id"));
    const identityFields = {full_name:"editFullName",date_of_birth:"editDateOfBirth",email:"editEmail"};
    const contactFields = {phone:"editPhone",address:"editAddress"};
    const nokFields = {full_name:"editNokFullName",relationship:"editNokRelationship",phone:"editNokPhone",email:"editNokEmail",address:"editNokAddress"};
    let member = null, primaryNok = null, nokEditable = false, saving = false;

    function showError(message) {
        if (profileMessage) {
            profileMessage.textContent = message;
            profileMessage.style.display = "block";
        }
        if (profileContent) profileContent.style.display = "none";
        if (editMemberForm) editMemberForm.style.display = "none";
        if (editMemberButton) editMemberButton.disabled = true;
    }
    function displayValue(id,value) {
        const element = $(id);
        if (element) element.textContent = value === null || value === undefined || value === "" ? "—" : value;
    }
    function formatDate(value) {
        if (!value) return "—";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB");
    }
    function fill(fields,source) {
        for (const [key,id] of Object.entries(fields)) $(id).value = source?.[key] ?? "";
    }
    function snapshot(fields,source) {
        return Object.fromEntries(Object.keys(fields).map(key => [key,source?.[key] ?? null]));
    }
    function changedFields(fields,source) {
        const patch = {};
        for (const [key,id] of Object.entries(fields)) {
            const value = $(id).value.trim();
            if (value !== String(source?.[key] ?? "").trim()) patch[key] = value;
        }
        return patch;
    }
    function canEdit() {
        return !!member && ((member.status === "pending" && member.membership_status === "application_submitted") ||
            (member.status === "active" && member.membership_status === "active" &&
            member.verification_status === "verified" && member.payment_status === "paid"));
    }

    if (!profileMessage || !profileContent || !editMemberButton || !editMemberForm || !cancelEditButton ||
        [...Object.values(identityFields),...Object.values(contactFields),...Object.values(nokFields)].some(id => !$(id))) {
        showError("Profile interface mismatch. Please refresh or contact SSGG administration.");
        return;
    }
    editMemberButton.disabled = true;
    for (const id of Object.values(identityFields)) {
        $(id).readOnly = true;
        $(id).title = "Identity and account email changes require a separate administrator review.";
    }
    const explanation = document.createElement("p");
    explanation.textContent = "Edit phone, address and the primary next-of-kin details. Name, date of birth and account email are protected and require a separate administrator review.";
    explanation.setAttribute("role","note");
    editMemberForm.insertBefore(explanation,editMemberForm.firstChild);
    const nokNotice = document.createElement("p");
    nokNotice.setAttribute("role","status");
    nokNotice.hidden = true;
    editMemberForm.insertBefore(nokNotice,editMemberForm.firstChild);

    try {
        const {data:{session},error:sessionError} = await supabaseClient.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) { window.location.href = "admin-login.html"; return; }
        const {data:adminRecord,error:adminError} = await supabaseClient.from("admin_users")
            .select("user_id").eq("user_id",session.user.id).maybeSingle();
        if (adminError || !adminRecord) {
            await supabaseClient.auth.signOut();
            window.location.href = "admin-login.html";
            return;
        }
        if (!Number.isSafeInteger(memberId) || memberId <= 0) {
            showError("No valid member was selected.");
            return;
        }
        const {data:record,error:memberError} = await supabaseClient.from("members")
            .select("id,membership_number,created_at,status,membership_status,verification_status,payment_status,full_name,date_of_birth,email,phone,address,class_year,matriculation_number")
            .eq("id",memberId).single();
        if (memberError || !record || String(record.id) !== String(memberId)) {
            showError("Unable to load this member.");
            return;
        }
        member = record;
        const {data:kin,error:nokError} = await supabaseClient.from("next_of_kin")
            .select("full_name,relationship,phone,email,address,is_primary").eq("member_id",memberId);
        if (!nokError && Array.isArray(kin)) {
            const primaries = kin.filter(row => row.is_primary === true);
            nokEditable = kin.length === 0 || primaries.length === 1;
            primaryNok = primaries.length === 1 ? primaries[0] : null;
        }
        if (!nokEditable) {
            nokNotice.textContent = "Primary next-of-kin information could not be established. Contact details can be edited, but next-of-kin changes require manual review.";
            nokNotice.hidden = false;
        }
        displayValue("membershipNumber",member.membership_number);
        displayValue("registrationDate",formatDate(member.created_at));
        const status = member.status === "rejected" || member.membership_status === "rejected" ? "rejected" :
            member.status === "active" && member.membership_status === "active" ? "active" : "pending";
        const badge = $("memberStatus");
        if (badge) {
            badge.textContent = status.charAt(0).toUpperCase()+status.slice(1);
            badge.className = "status-badge status-"+status;
        }
        displayValue("fullName",member.full_name);
        displayValue("dateOfBirth",formatDate(member.date_of_birth));
        displayValue("email",member.email);
        displayValue("phone",member.phone);
        displayValue("address",member.address);
        displayValue("classYear",member.class_year);
        displayValue("matriculationNumber",member.matriculation_number);
        for (const [key,id] of Object.entries({full_name:"nokFullName",relationship:"nokRelationship",phone:"nokPhone",email:"nokEmail",address:"nokAddress"})) {
            displayValue(id,primaryNok?.[key]);
        }
        editMemberButton.disabled = !canEdit();
        if (!canEdit()) editMemberButton.title = "Application status requires manual review.";
        profileMessage.style.display = "none";
        profileContent.style.display = "block";
    } catch {
        showError("An error occurred while loading the member profile.");
        return;
    }

    editMemberButton.addEventListener("click", () => {
        if (!canEdit() || saving) return;
        fill(identityFields,member);
        fill(contactFields,member);
        fill(nokFields,primaryNok);
        for (const id of Object.values(nokFields)) {
            $(id).disabled = !nokEditable;
            if (!primaryNok) $(id).required = false;
        }
        profileContent.style.display = "none";
        editMemberForm.style.display = "block";
    });
    cancelEditButton.addEventListener("click", () => {
        if (saving) return;
        editMemberForm.style.display = "none";
        profileContent.style.display = "block";
    });
    editMemberForm.addEventListener("submit", async event => {
        event.preventDefault();
        if (!canEdit() || saving) return;
        // Never trust the readonly fields: do not include them in the payload.
        const patch = changedFields(contactFields,member);
        const nokPatch = nokEditable ? changedFields(nokFields,primaryNok) : {};
        if ((patch.phone !== undefined && (patch.phone.length < 1 || patch.phone.length > 50)) ||
            (patch.address !== undefined && (patch.address.length < 1 || patch.address.length > 1000))) {
            alert("Enter a valid phone and address."); return;
        }
        if (Object.keys(nokPatch).length) {
            const values = {...snapshot(nokFields,primaryNok),...nokPatch};
            if (String(values.full_name??"").trim().length < 2 ||
                String(values.full_name??"").length > 250 ||
                !String(values.relationship??"").trim() || String(values.relationship??"").length > 100 ||
                !String(values.phone??"").trim() || String(values.phone??"").length > 50 ||
                String(values.address??"").length > 1000 ||
                String(values.email??"").length>254 ||
                (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))) {
                alert("Enter valid primary next-of-kin information."); return;
            }
        }
        saving = true;
        editMemberButton.disabled = true;
        cancelEditButton.disabled = true;
        try {
            const {data,error} = await supabaseClient.rpc("admin_update_member_contact",{
                p_member_id:memberId,
                p_expected_contact:snapshot(contactFields,member),
                p_contact_patch:patch,
                p_expected_nok: primaryNok ? snapshot(nokFields,primaryNok) : null,
                p_nok_patch:nokPatch
            });
            if (error || !["Profile updated successfully","No profile changes to save"].includes(data)) {
                alert("Profile update could not be confirmed. Refresh and check current details before retrying.");
                return;
            }
            alert(data);
            if (data === "Profile updated successfully") window.location.reload();
        } catch {
            alert("Profile update could not be confirmed. Refresh and check current details before retrying.");
        } finally {
            // Invalidate the loaded edit snapshot after any attempted RPC.
            // A refresh is required before a second save, including on failure.
            saving = false;
            member = null;
            cancelEditButton.disabled = false;
            editMemberButton.disabled = true;
            editMemberForm.style.display = "none";
            profileContent.style.display = "block";
            profileMessage.textContent = "Refresh the profile before making another edit.";
            profileMessage.style.display = "block";
        }
    });
});
