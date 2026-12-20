
// =====================================================
// SOBA SOLIDARITY GLOBAL GROUP
// Secure Membership Registration
// Version: 2.4
// Scope: Individual SOBA Registration
// =====================================================

document.addEventListener("DOMContentLoaded", () => {

  "use strict";

  const TURNSTILE_SITE_KEY =
    "0x4AAAAAAGex7u1PMxA7EdBN";

  const EXPECTED_SUPABASE_URL =
    "https://kzzctsvelxdafjhlpant.supabase.co";

  // ===================================================
  // DOM REFERENCES
  // ===================================================

  const $ = id => document.getElementById(id);

  const form = $("registrationForm");

  const classYearInput = $("classYear");
  const alumniInput = $("alumniId");
  const matriculationInput = $("matriculationNumber");
  const fullNameInput = $("fullName");

  const loadClassYearsButton = $("loadClassYearsButton");
  const loadAlumniButton = $("loadAlumniButton");
  const verifyButton = $("verifyButton");
  const submitButton = $("submitButton");

  const verificationResult = $("verificationResult");
  const registrationResult = $("registrationResult");

  const personalDetails = $("personalDetails");
  const nextOfKinDetails = $("nextOfKinDetails");
  const registrationConfirmation =
    $("registrationConfirmation");

  const privacyAcknowledgement =
    $("privacyAcknowledgement");

  const pilotAccessCodeInput = $("pilotAccessCode");

  const identityCheckbox = $("alumniIdentityConfirmation");
  const conflictNotice = $("matriculationConflictNotice");
  const retryButton = $("retryAlumniLookupButton");
  if (!identityCheckbox || !conflictNotice || !retryButton || !matriculationInput?.readOnly) {
    if (verificationResult) verificationResult.textContent = "Registration interface version mismatch. Please refresh or contact administration.";
    return;
  }
  let selectedAlumni = null;
  let confirmedAlumni = null;
  let pendingAlumniLookup = null;
  let lookupGeneration = 0;
  let retryAvailable = false;
  let registrationGeneration = 0;
  // Both endpoints are subject to database rate limiting. Keep the
  // cooldown and unresolved-outcome flag across refreshes in this tab.
  const cooldownKey = "ssgg.registration.cooldown.v2";
  const unresolvedKey = "ssgg.registration.unresolved.v2";
  function readTabFlag(key) {
    try { return window.sessionStorage.getItem(key); } catch { return null; }
  }
  function writeTabFlag(key, value) {
    try {
      if (value === null) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, String(value));
    } catch { /* in-memory protection remains active */ }
  }
  const savedCooldown = Number(readTabFlag(cooldownKey));
  let lookupBlockedUntil = Number.isFinite(savedCooldown) &&
    savedCooldown <= 8640000000000000 ? Math.max(0, savedCooldown) : 0;
  let cooldownTimer = null;
  let registrationOutcomeUncertain = readTabFlag(unresolvedKey) === "1";
  const submissionGuard = $("submissionGuard");
  if (!submissionGuard) {
    showStatus(verificationResult, "Registration interface version mismatch. Please refresh or contact administration.", "error");
    return;
  }
  const UNCERTAIN_MESSAGE = "A registration outcome could not be confirmed or an application may already exist. Do not resubmit, even after refreshing. Contact SSGG administration to check the application before attempting another registration.";
  let registrationSecurityFailed = false;
  const securityRetryButton = $("retryRegistrationSecurityButton");
  if (!securityRetryButton) return;

  let lookupWidgetId = null;
  let registrationWidgetId = null;

  let lookupToken = null;
  let registrationToken = null;

  let busy = false;
  let securityReady = false;

  // ===================================================
  // STATUS MESSAGES
  // ===================================================

  function showStatus(element, message, type = "") {

    element.textContent = message;

    element.className = "status-message";

    if (type === "success") {
      element.classList.add("status-success");
    }

    if (type === "error") {
      element.classList.add("status-error");
    }
  }

  // ===================================================
  // CONFIGURATION VALIDATION
  // ===================================================

  if (
    typeof SUPABASE_URL === "undefined" ||
    SUPABASE_URL !== EXPECTED_SUPABASE_URL ||
    typeof SUPABASE_PUBLISHABLE_KEY === "undefined" ||
    !SUPABASE_PUBLISHABLE_KEY
  ) {

    showStatus(
      verificationResult,
      "Registration configuration is unavailable.",
      "error"
    );

    return;
  }

  // ===================================================
  // FORM STATE MANAGEMENT
  // ===================================================

  function cooldownActive() {
    return Date.now() < lookupBlockedUntil;
  }

  function scheduleCooldown() {
    clearTimeout(cooldownTimer);
    const remaining = lookupBlockedUntil - Date.now();
    if (remaining > 0) {
      // Re-arm if a very long Retry-After exceeds the browser timer range.
      cooldownTimer = setTimeout(() => {
        updateButtons();
        scheduleCooldown();
      }, Math.min(remaining + 25, 2147483647));
    } else {
      lookupBlockedUntil = 0;
      writeTabFlag(cooldownKey, null);
    }
  }

  function updateButtons() {

    const blocked = cooldownActive();
    const locked = registrationOutcomeUncertain;
    submissionGuard.hidden = !locked && !blocked;
    submissionGuard.textContent = locked ? UNCERTAIN_MESSAGE : blocked
      ? "Too many requests. Please wait until the cooldown ends before retrying. Do not refresh to bypass the wait."
      : "";

    const lookupAvailable =
      securityReady && Boolean(lookupToken) && !busy && !blocked && !locked;

    loadClassYearsButton.disabled =
      !lookupAvailable;

    loadAlumniButton.disabled =
      !lookupAvailable || !classYearInput.value;

    identityCheckbox.disabled = busy || locked || !selectedAlumni;
    verifyButton.disabled = busy || locked || !selectedAlumni || !identityCheckbox.checked || Boolean(confirmedAlumni);
    retryButton.hidden = !retryAvailable;
    retryButton.disabled = busy || locked || !retryAvailable || blocked;
    securityRetryButton.hidden = !registrationSecurityFailed;
    securityRetryButton.disabled = busy || locked || blocked || !confirmedAlumni || !registrationSecurityFailed;

    submitButton.disabled =
      busy || blocked || locked ||
      !confirmedAlumni ||
      !identityCheckbox.checked ||
      !registrationToken ||
      !privacyAcknowledgement.checked;

    classYearInput.disabled =
      busy || locked || classYearInput.options.length <= 1;

    alumniInput.disabled =
      busy || locked || alumniInput.options.length <= 1;

    matriculationInput.readOnly = true;
  }

  function setBusy(value) {

    busy = value;

    personalDetails.disabled =
      busy || registrationOutcomeUncertain || !confirmedAlumni;

    nextOfKinDetails.disabled =
      busy || registrationOutcomeUncertain || !confirmedAlumni;

    registrationConfirmation.disabled =
      busy || registrationOutcomeUncertain || !confirmedAlumni;

    updateButtons();
    if (!busy) void runPendingLookup();
  }

  function lockRegistration() {
    lookupGeneration++;
    pendingAlumniLookup = null;
    selectedAlumni = null;
    retryAvailable = false;
    identityCheckbox.checked = false;
    matriculationInput.value = "";
    conflictNotice.hidden = true;
    clearApplicantFields();
    revokeConfirmation();
  }

  function clearApplicantFields() {
    for (const section of [personalDetails, nextOfKinDetails]) {
      for (const field of section.querySelectorAll("input, select, textarea")) field.value = "";
    }
  }

  function revokeConfirmation() {
    registrationGeneration++;
    registrationSecurityFailed = false;
    confirmedAlumni = null;

    fullNameInput.value = "";
    pilotAccessCodeInput.value = "";

    personalDetails.disabled = true;
    nextOfKinDetails.disabled = true;
    registrationConfirmation.disabled = true;

    privacyAcknowledgement.checked = false;

    registrationToken = null;

    if (
      registrationWidgetId !== null &&
      window.turnstile
    ) {

      try { window.turnstile.remove(registrationWidgetId); } catch { /* callbacks invalidated */ }

      registrationWidgetId = null;
    }

    updateButtons();
  }

  function unlockRegistration() {

    personalDetails.disabled = false;
    nextOfKinDetails.disabled = false;
    registrationConfirmation.disabled = false;

    startRegistrationSecurity();

    updateButtons();
  }

  function resetSelect(element, placeholder) {

    element.replaceChildren();

    const option = document.createElement("option");

    option.value = "";
    option.textContent = placeholder;

    element.appendChild(option);
  }

  // ===================================================
  // CLOUDFLARE TURNSTILE
  // ===================================================

  function resetLookupWidget() {

    lookupToken = null;

    if (
      lookupWidgetId !== null &&
      window.turnstile
    ) {

      window.turnstile.reset(lookupWidgetId);
    }

    updateButtons();
  }

  function resetRegistrationWidget() {

    registrationToken = null;

    if (
      registrationWidgetId !== null &&
      window.turnstile
    ) {

      try { window.turnstile.reset(registrationWidgetId); } catch { registrationSecurityFailure(); }
    }

    updateButtons();
  }

  function renderLookupWidget() {

    lookupWidgetId = window.turnstile.render(
      "#lookupTurnstile",
      {
        sitekey: TURNSTILE_SITE_KEY,

        action: "alumni_lookup",

        callback: token => {

          lookupToken = token;

          updateButtons();
          void runPendingLookup();
        },

        "expired-callback": () => {

          lookupToken = null;
          if (pendingAlumniLookup) showStatus(verificationResult, "Waiting for a fresh security check.");
          updateButtons();
        },

        "error-callback": () => {

          lookupToken = null;
          if (pendingAlumniLookup) { pendingAlumniLookup = null; retryAvailable = true; }

          showStatus(
            verificationResult,
            "Security verification failed. Retry the lookup or refresh the page.",
            "error"
          );

          updateButtons();
        }
      }
    );
  }

  function registrationSecurityFailure() {
    registrationGeneration++;
    registrationToken = null;
    registrationSecurityFailed = true;
    const old = registrationWidgetId;
    registrationWidgetId = null;
    if (old !== null) {
      try { window.turnstile.remove(old); } catch { /* old callbacks invalidated */ }
    }
    $("registrationTurnstile").replaceChildren();
    showStatus(registrationResult, "Registration security unavailable. Retry the security check before submitting.", "error");
    updateButtons();
  }

  function startRegistrationSecurity() {
    if (!confirmedAlumni) return;
    registrationSecurityFailed = false;
    try {
      if (!window.turnstile || typeof window.turnstile.render !== "function") throw new Error("Security unavailable");
      renderRegistrationWidget();
      if (registrationWidgetId == null) throw new Error("Security widget unavailable");
    } catch { registrationSecurityFailure(); }
    updateButtons();
  }

  securityRetryButton.addEventListener("click", () => {
    if (!busy && !registrationOutcomeUncertain && !cooldownActive() && confirmedAlumni && registrationSecurityFailed) startRegistrationSecurity();
  });

  function renderRegistrationWidget() {

    if (
      !window.turnstile ||
      registrationWidgetId !== null
    ) {
      return;
    }

    const generation = registrationGeneration;
    const widgetId = window.turnstile.render(
      "#registrationTurnstile",
      {
        sitekey: TURNSTILE_SITE_KEY,

        action: "registration_submit",

        callback: token => {

          if (generation !== registrationGeneration || !confirmedAlumni) return;
          registrationToken = token;

          updateButtons();
        },

        "expired-callback": () => {

          if (generation !== registrationGeneration || !confirmedAlumni) return;
          registrationToken = null;

          updateButtons();
        },

        "error-callback": () => {

          if (generation !== registrationGeneration || !confirmedAlumni) return;
          registrationSecurityFailure();
        }
      }
    );
    if (generation === registrationGeneration) registrationWidgetId = widgetId;
    else { try { window.turnstile.remove(widgetId); } catch {} }
  }

  async function initializeSecurity() {

    // Wait for the deferred Turnstile script.

    for (let attempt = 0; attempt < 100; attempt++) {

      if (
        window.turnstile &&
        typeof window.turnstile.render === "function"
      ) {

        try {

          renderLookupWidget();

          securityReady = true;

          updateButtons();

          showStatus(
            verificationResult,
            "Complete the security check and load the class years."
          );

        } catch {

          showStatus(
            verificationResult,
            "Unable to initialize security verification.",
            "error"
          );
        }

        return;
      }

      await new Promise(
        resolve => setTimeout(resolve, 100)
      );
    }

    showStatus(
      verificationResult,
      "Security verification could not be loaded. Please refresh the page.",
      "error"
    );
  }

  // ===================================================
  // SECURE EDGE FUNCTION COMMUNICATION
  // ===================================================

  async function callEdgeFunction(functionName, payload) {

    const endpoint =
      `${SUPABASE_URL}/functions/v1/${functionName}`;

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      30000
    );

    try {

      const response = await fetch(endpoint, {

        method: "POST",

        headers: {
          "Content-Type": "application/json",
          "apikey": SUPABASE_PUBLISHABLE_KEY
        },

        body: JSON.stringify(payload),

        signal: controller.signal,

        cache: "no-store"
      });

      if (response.status === 429) {
        const raw = response.headers.get("Retry-After");
        const seconds = raw && /^\d+$/.test(raw) ? Number(raw) : NaN;
        const date = raw ? Date.parse(raw) : NaN;
        const delay = Math.max(60000, Number.isFinite(seconds) ? seconds * 1000 : Number.isFinite(date) ? date - Date.now() : 0);
        lookupBlockedUntil = Math.max(lookupBlockedUntil, Math.min(Date.now() + delay, 8640000000000000));
        pendingAlumniLookup = null;
        writeTabFlag(cooldownKey, lookupBlockedUntil);
        scheduleCooldown();
        updateButtons();
        throw Object.assign(new Error("Too many requests. Wait for the cooldown to end before retrying."), { status: 429, safeRejection: true });
      }
      let result;

      try {

        result = await response.json();

      } catch {

        throw Object.assign(new Error(
          "Invalid server response. Please contact the SSGG administration."
        ), { status: response.status });
      }

      if (
        !response.ok ||
        result?.success !== true
      ) {

        throw Object.assign(new Error(
          typeof result?.error === "string"
            ? result.error
            : "Unable to complete the request."
        ), {
          status: response.status,
          // Only the explicit pre-write rejection responses in V1.2
          // permit correction and another manual attempt.
          safeRejection: result?.success === false &&
            [400, 403, 405, 413, 415, 422].includes(response.status)
        });
      }

      return result;

    } catch (error) {

      if (error.name === "AbortError") {

        throw new Error(
          "The request timed out. Contact the administration if you were submitting a registration."
        );
      }

      throw error;

    } finally {

      clearTimeout(timeout);
    }
  }

  // ===================================================
  // ALUMNI LOOKUP REQUEST
  // ===================================================

  async function alumniLookup(action, parameters = {}) {

    if (registrationOutcomeUncertain || cooldownActive()) {
      throw new Error("Alumni lookup temporarily unavailable.");
    }
    if (!lookupToken) {

      throw new Error(
        "Please complete the security verification."
      );
    }

    const token = lookupToken;

    lookupToken = null;

    updateButtons();

    try {

      return await callEdgeFunction(
        "alumni-lookup",
        {
          action,
          ...parameters,
          turnstileToken: token
        }
      );

    } finally {

      // Turnstile tokens are single-use.

      resetLookupWidget();
    }
  }

  // ===================================================
  // LOAD CLASS YEARS
  // ===================================================

  async function loadClassYears() {

    if (busy || registrationOutcomeUncertain || cooldownActive()) return;

    lockRegistration();

    setBusy(true);

    resetSelect(
      classYearInput,
      "Select your class year"
    );

    resetSelect(
      alumniInput,
      "Select your alumni record"
    );

    showStatus(
      verificationResult,
      "Loading available class years..."
    );

    try {

      const result = await alumniLookup("class_years");

      if (!Array.isArray(result.data)) {

        throw new Error("Invalid class year response.");
      }

      const years = [...new Set(
        result.data
          .map(item =>
            Number(
              typeof item === "object" && item !== null
                ? item.class_year
                : item
            )
          )
          .filter(year =>
            Number.isInteger(year) &&
            year >= 1939 &&
            year <= 2100
          )
      )].sort((a, b) => b - a);

      if (years.length === 0) {

        throw new Error("No class years are available.");
      }

      for (const year of years) {

        const option = document.createElement("option");

        option.value = String(year);
        option.textContent = String(year);

        classYearInput.appendChild(option);
      }

      showStatus(
        verificationResult,
        "Select your class year and load the alumni records.",
        "success"
      );

    } catch (error) {

      showStatus(
        verificationResult,
        error.message,
        "error"
      );

    } finally {

      setBusy(false);
    }
  }

  // ===================================================
  // LOAD ALUMNI BY CLASS YEAR
  // ===================================================

  async function loadAlumniRecords() {

    if (busy || registrationOutcomeUncertain || cooldownActive()) return;

    const classYear = Number(classYearInput.value);

    if (
      !Number.isInteger(classYear) ||
      classYear < 1939 ||
      classYear > 2100
    ) {

      showStatus(
        verificationResult,
        "Please select a valid class year.",
        "error"
      );

      return;
    }

    lockRegistration();

    setBusy(true);

    resetSelect(
      alumniInput,
      "Select your alumni record"
    );

    showStatus(
      verificationResult,
      "Loading alumni records..."
    );

    try {

      const result = await alumniLookup(
        "alumni_by_year",
        { classYear }
      );

      if (!Array.isArray(result.data)) {

        throw new Error("Invalid alumni response.");
      }

      let count = 0;

      for (const alumni of result.data) {

        const alumniId = Number(alumni.alumni_id);

        if (
          !Number.isSafeInteger(alumniId) ||
          alumniId <= 0 ||
          typeof alumni.full_name !== "string"
        ) {
          continue;
        }

        const option = document.createElement("option");

        option.value = String(alumniId);
        option.textContent = alumni.full_name;

        alumniInput.appendChild(option);

        count++;
      }

      if (count === 0) {

        throw new Error(
          "No alumni records found for this class year."
        );
      }

      showStatus(
        verificationResult,
        "Select your name to retrieve your masked matriculation number.",
        "success"
      );

    } catch (error) {

      showStatus(
        verificationResult,
        error.message,
        "error"
      );

    } finally {

      setBusy(false);
    }
  }

  // ===================================================
  // VERIFY ALUMNI RECORD
  // ===================================================

  function validMaskedMatriculation(mask) {
    const chars = Array.from(mask);
    if (chars.length === 0) return false;
    const prefix = chars.length <= 2 ? chars : chars.slice(0, -2);
    return prefix.every(char => char === "•");
  }

  function selectionMatches(record) {
    return Boolean(record) && Number(classYearInput.value) === record.class_year &&
      Number(alumniInput.value) === record.alumni_id;
  }

  function queueAlumniLookup() {
    if (busy || registrationOutcomeUncertain) return;
    lockRegistration();
    const classYear = Number(classYearInput.value);
    const alumniId = Number(alumniInput.value);
    if (!Number.isInteger(classYear) || classYear < 1939 || classYear > 2100 ||
        !Number.isSafeInteger(alumniId) || alumniId <= 0) return;
    if (Date.now() < lookupBlockedUntil) {
      retryAvailable = true;
      showStatus(verificationResult, "Too many requests. Wait before retrying the alumni lookup.", "error");
      updateButtons();
      return;
    }
    pendingAlumniLookup = { classYear, alumniId, generation: lookupGeneration };
    showStatus(verificationResult, "Retrieving your alumni record. Complete the security check if requested.");
    if (!lookupToken) resetLookupWidget();
    void runPendingLookup();
  }

  async function runPendingLookup() {
    if (busy || registrationOutcomeUncertain || !securityReady || !lookupToken || !pendingAlumniLookup || cooldownActive()) return;
    const request = pendingAlumniLookup;
    pendingAlumniLookup = null;
    const { classYear, alumniId, generation } = request;
    const current = () => generation === lookupGeneration &&
      Number(classYearInput.value) === classYear && Number(alumniInput.value) === alumniId;
    if (!current()) return;
    setBusy(true);
    try {
      const result = await alumniLookup("get_selected_alumni", { classYear, alumniId });
      if (!current()) return;
      if (result.matched !== true) {
        showStatus(verificationResult, "Manual administrator review is required. Please contact SSGG.", "error");
        return;
      }
      const alumni = result.alumni;
      const mask = alumni?.masked_matriculation_number;
      if (!alumni || Number(alumni.alumni_id) !== alumniId || Number(alumni.class_year) !== classYear ||
          typeof alumni.full_name !== "string" || !alumni.full_name.trim() ||
          typeof mask !== "string" || mask.length > 100 || !validMaskedMatriculation(mask) ||
          typeof alumni.matriculation_conflict !== "boolean" || alumni.identity_verification_required !== true ||
          Object.hasOwn(alumni, "matriculation_number")) {
        throw new Error("The alumni response could not be confirmed.");
      }
      selectedAlumni = Object.freeze({ alumni_id: alumniId, class_year: classYear,
        full_name: alumni.full_name, masked_matriculation_number: mask,
        matriculation_conflict: alumni.matriculation_conflict });
      matriculationInput.value = mask;
      conflictNotice.hidden = !alumni.matriculation_conflict;
      showStatus(verificationResult, "Alumni record located. Confirm your selection to continue.", "success");
    } catch (error) {
      if (current()) {
        retryAvailable = true;
        showStatus(verificationResult, error.message || "Alumni lookup failed. Please retry.", "error");
      }
    } finally {
      setBusy(false);
    }
  }

  function confirmAlumni() {
    if (busy || registrationOutcomeUncertain || !identityCheckbox.checked || !selectionMatches(selectedAlumni)) return;
    confirmedAlumni = selectedAlumni;
    fullNameInput.value = confirmedAlumni.full_name;
    unlockRegistration();
    showStatus(verificationResult, "Alumni selection confirmed. Administrator identity verification is still required.", "success");
  }

  classYearInput.addEventListener("change", () => {
    if (busy || registrationOutcomeUncertain) return;
    lockRegistration();
    resetSelect(alumniInput, "Select your alumni record");
    showStatus(verificationResult, "Load the alumni records for your selected class year.");
    updateButtons();
  });
  alumniInput.addEventListener("change", queueAlumniLookup);
  retryButton.addEventListener("click", queueAlumniLookup);
  identityCheckbox.addEventListener("change", () => {
    if (busy || registrationOutcomeUncertain) return;
    if (!identityCheckbox.checked) revokeConfirmation();
    updateButtons();
  });

  privacyAcknowledgement.addEventListener(
    "change",
    updateButtons
  );

  // ===================================================
  // REGISTRATION SUBMISSION
  // ===================================================

  form.addEventListener("submit", async event => {

    event.preventDefault();

    if (busy) return;
    if (registrationOutcomeUncertain || cooldownActive()) {
      updateButtons();
      return;
    }

    if (!confirmedAlumni) {

      showStatus(
        registrationResult,
        "Please confirm your alumni record first.",
        "error"
      );

      return;
    }

    if (
      Number(classYearInput.value) !==
        confirmedAlumni.class_year ||

      Number(alumniInput.value) !==
        confirmedAlumni.alumni_id ||

      !identityCheckbox.checked ||
      selectedAlumni !== confirmedAlumni
    ) {

      lockRegistration();

      showStatus(
        registrationResult,
        "Alumni details changed. Please confirm again.",
        "error"
      );

      return;
    }

    if (!form.reportValidity()) return;

    if (!privacyAcknowledgement.checked) {

      showStatus(
        registrationResult,
        "Privacy acknowledgement is required.",
        "error"
      );

      return;
    }

    if (!registrationToken) {

      showStatus(
        registrationResult,
        "Please complete the registration security check.",
        "error"
      );

      return;
    }

    const payload = {

      registrationType: "individual_soba",

      alumniIdentityConfirmation: true,

      privacyAcknowledgement: true,

      turnstileToken: registrationToken,

      principal: {

        alumni_id:
          confirmedAlumni.alumni_id,

        class_year:
          confirmedAlumni.class_year,

        full_name:
          confirmedAlumni.full_name,

        date_of_birth:
          $("dateOfBirth").value,

        email:
          $("email").value.trim().toLowerCase(),

        phone:
          $("phone").value.trim(),

        address:
          $("address").value.trim(),

        city:
          $("city").value.trim(),

        country:
          $("country").value.trim(),

        next_of_kin: {

          full_name:
            $("nextOfKinName").value.trim(),

          relationship:
            $("relationship").value,

          phone:
            $("nextOfKinPhone").value.trim(),

          email:
            $("nextOfKinEmail").value.trim(),

          address:
            $("nextOfKinAddress").value.trim(),

          country:
            $("nextOfKinCountry").value.trim()
        }
      }
    };

    const pilotCode = pilotAccessCodeInput.value;
    if (pilotCode && !/^[0-9a-f]{64}$/.test(pilotCode)) {
      showStatus(registrationResult, "Invalid pilot access code format.", "error");
      return;
    }
    if (pilotCode) payload.pilotAccessCode = pilotCode;
    pilotAccessCodeInput.value = "";

    registrationToken = null;

    setBusy(true);

    submitButton.textContent = "Submitting...";

    showStatus(
      registrationResult,
      "Validating your registration information..."
    );

    // Mark before sending: refreshing during an in-flight request is not
    // proof that it failed. Only a confirmed response clears the marker.
    writeTabFlag(unresolvedKey, "1");
    try {

      const result = await callEdgeFunction(
        "submit-registration",
        payload
      );

      if (result.registration_type !== "individual_soba" ||
          result.registration_fee !== 50 || result.currency !== "EUR") {
        throw new Error("Unexpected registration fee, currency or type.");
      }

      // ===============================================
      // TEST MODE RESPONSE
      // ===============================================

      if (
        result.mode === "TEST" &&
        result.dry_run === true &&
        result.alumni_matched === true &&
        result.registration_created === false
      ) {

        writeTabFlag(unresolvedKey, null);
        showStatus(
          registrationResult,
          "TEST SUCCESS: Registration validation completed. No membership record was created. No payment is required.",
          "success"
        );

        alert(
          "SSGG CONTROLLED REGISTRATION TEST\n\n" +
          "Registration validation successful.\n\n" +
          "Alumni record matched.\n" +
          "No membership record created.\n" +
          "No registration fee is payable.\n" +
          "No registration email has been queued."
        );

        return;
      }

      // ===============================================
      // PILOT OR PRODUCTION RESPONSE
      // ===============================================

      if (
        ["PILOT", "PRODUCTION"].includes(result.mode) &&
        result.dry_run === false &&
        result.registration_created === true &&
        result.registration_status === "pending" &&
        typeof result.membership_number === "string" &&
        result.membership_number.trim().length > 0
      ) {

        writeTabFlag(unresolvedKey, null);
        const membershipNumber =
          result.membership_number;

        form.reset();

        lockRegistration();

        resetSelect(
          alumniInput,
          "Select your alumni record"
        );

        showStatus(
          verificationResult,
          "Registration completed."
        );

        showStatus(
          registrationResult,
          "Registration received. Membership reference: " +
          membershipNumber +
          ". Your membership is pending approval.",
          "success"
        );

        alert(
          "SOBA SOLIDARITY GLOBAL GROUP\n\n" +
          "Your registration has been received.\n\n" +
          "Membership reference: " +
          membershipNumber +
          "\n\n" +
          "Registration fee: EUR 50.00. Await official payment instructions.\n\n" +
          "Your application is pending identity verification, " +
          "payment confirmation and administrator approval."
        );

        return;
      }

      throw new Error(
        "Registration outcome could not be confirmed. Contact the administration before retrying."
      );

    } catch (error) {

      if (error?.safeRejection === true) {
        writeTabFlag(unresolvedKey, null);
        showStatus(registrationResult, error.message || "Registration was rejected.", "error");
      } else {
        // Network errors, timeouts, 409 conflicts, 5xx, invalid JSON and
        // unexpected successes do not establish that no application exists.
        registrationOutcomeUncertain = true;
        writeTabFlag(unresolvedKey, "1");
        showStatus(registrationResult, UNCERTAIN_MESSAGE, "error");
      }

    } finally {

      delete payload.pilotAccessCode;
      pilotAccessCodeInput.value = "";
      submitButton.textContent = "Submit Registration";

      if (!registrationOutcomeUncertain) resetRegistrationWidget();

      setBusy(false);
    }
  });

  // ===================================================
  // BUTTON EVENT HANDLERS
  // ===================================================

  loadClassYearsButton.addEventListener(
    "click",
    loadClassYears
  );

  loadAlumniButton.addEventListener(
    "click",
    loadAlumniRecords
  );

  verifyButton.addEventListener(
    "click",
    confirmAlumni
  );

  // ===================================================
  // INITIALIZATION
  // ===================================================

  lockRegistration();

  updateButtons();
  scheduleCooldown();

  if (!registrationOutcomeUncertain) initializeSecurity();

});
