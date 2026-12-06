
// =====================================================
// SOBA SOLIDARITY GLOBAL GROUP
// Secure Membership Registration
// Version: 2.1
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

  let verifiedAlumni = null;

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

  function updateButtons() {

    const lookupAvailable =
      securityReady && Boolean(lookupToken) && !busy;

    loadClassYearsButton.disabled =
      !lookupAvailable;

    loadAlumniButton.disabled =
      !lookupAvailable || !classYearInput.value;

    verifyButton.disabled =
      !lookupAvailable ||
      !classYearInput.value ||
      !alumniInput.value ||
      !matriculationInput.value.trim();

    submitButton.disabled =
      busy ||
      !verifiedAlumni ||
      !registrationToken ||
      !privacyAcknowledgement.checked;

    classYearInput.disabled =
      busy || classYearInput.options.length <= 1;

    alumniInput.disabled =
      busy || alumniInput.options.length <= 1;

    matriculationInput.disabled = busy;
  }

  function setBusy(value) {

    busy = value;

    personalDetails.disabled =
      busy || !verifiedAlumni;

    nextOfKinDetails.disabled =
      busy || !verifiedAlumni;

    registrationConfirmation.disabled =
      busy || !verifiedAlumni;

    updateButtons();
  }

  function lockRegistration() {

    verifiedAlumni = null;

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

      window.turnstile.remove(registrationWidgetId);

      registrationWidgetId = null;
    }

    updateButtons();
  }

  function unlockRegistration() {

    personalDetails.disabled = false;
    nextOfKinDetails.disabled = false;
    registrationConfirmation.disabled = false;

    renderRegistrationWidget();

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

      window.turnstile.reset(registrationWidgetId);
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
        },

        "expired-callback": () => {

          lookupToken = null;

          updateButtons();
        },

        "error-callback": () => {

          lookupToken = null;

          showStatus(
            verificationResult,
            "Security verification failed. Please refresh the page.",
            "error"
          );

          updateButtons();
        }
      }
    );
  }

  function renderRegistrationWidget() {

    if (
      !window.turnstile ||
      registrationWidgetId !== null
    ) {
      return;
    }

    registrationWidgetId = window.turnstile.render(
      "#registrationTurnstile",
      {
        sitekey: TURNSTILE_SITE_KEY,

        action: "registration_submit",

        callback: token => {

          registrationToken = token;

          updateButtons();
        },

        "expired-callback": () => {

          registrationToken = null;

          updateButtons();
        },

        "error-callback": () => {

          registrationToken = null;

          showStatus(
            registrationResult,
            "Security verification failed. Please try again.",
            "error"
          );

          updateButtons();
        }
      }
    );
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

      let result;

      try {

        result = await response.json();

      } catch {

        throw new Error(
          "Invalid server response. Please contact the SSGG administration."
        );
      }

      if (
        !response.ok ||
        result?.success !== true
      ) {

        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Unable to complete the request."
        );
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

    if (busy) return;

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

    if (busy) return;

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
        "Select your name and enter your matriculation number.",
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

  async function verifyAlumni() {

    if (busy) return;

    const classYear = Number(classYearInput.value);
    const alumniId = Number(alumniInput.value);

    const matriculationNumber =
      matriculationInput.value.trim();

    if (
      !Number.isInteger(classYear) ||
      classYear < 1939 ||
      classYear > 2100 ||
      !Number.isSafeInteger(alumniId) ||
      alumniId <= 0 ||
      !matriculationNumber ||
      matriculationNumber.length > 100
    ) {

      showStatus(
        verificationResult,
        "Please complete your alumni details.",
        "error"
      );

      return;
    }

    lockRegistration();

    setBusy(true);

    showStatus(
      verificationResult,
      "Verifying your Sasse alumni record..."
    );

    try {

      const result = await alumniLookup(
        "verify_alumni",
        {
          classYear,
          alumniId,
          matriculationNumber
        }
      );

      if (
        result.matched !== true ||
        !result.alumni
      ) {

        showStatus(
          verificationResult,
          result.message ||
          "Alumni record could not be matched. Administrator review is required.",
          "error"
        );

        return;
      }

      const alumni = result.alumni;

      if (
        Number(alumni.alumni_id) !== alumniId ||
        Number(alumni.class_year) !== classYear ||
        typeof alumni.full_name !== "string" ||
        !alumni.full_name.trim()
      ) {

        throw new Error(
          "The verification response could not be confirmed."
        );
      }

      verifiedAlumni = {

        alumni_id: alumniId,

        class_year: classYear,

        matriculation_number: matriculationNumber,

        full_name: alumni.full_name,

        matriculation_conflict:
          alumni.matriculation_conflict === true
      };

      fullNameInput.value =
        verifiedAlumni.full_name;

      let message =
        "Alumni record matched: " +
        verifiedAlumni.full_name +
        ". Administrator identity verification is still required.";

      if (verifiedAlumni.matriculation_conflict) {

        message +=
          " This record also requires manual review.";
      }

      showStatus(
        verificationResult,
        message,
        "success"
      );

      unlockRegistration();

    } catch (error) {

      lockRegistration();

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
  // INVALIDATE PREVIOUS ALUMNI VERIFICATION
  // ===================================================

  classYearInput.addEventListener("change", () => {

    lockRegistration();

    resetSelect(
      alumniInput,
      "Select your alumni record"
    );

    showStatus(
      verificationResult,
      "Load the alumni records for your selected class year."
    );

    updateButtons();
  });

  alumniInput.addEventListener("change", () => {

    lockRegistration();

    showStatus(
      verificationResult,
      "Enter your matriculation number and verify your alumni record."
    );

    updateButtons();
  });

  matriculationInput.addEventListener("input", () => {

    lockRegistration();

    showStatus(
      verificationResult,
      "Please verify your alumni details."
    );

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

    if (!verifiedAlumni) {

      showStatus(
        registrationResult,
        "Please verify your alumni record first.",
        "error"
      );

      return;
    }

    if (
      Number(classYearInput.value) !==
        verifiedAlumni.class_year ||

      Number(alumniInput.value) !==
        verifiedAlumni.alumni_id ||

      matriculationInput.value.trim() !==
        verifiedAlumni.matriculation_number
    ) {

      lockRegistration();

      showStatus(
        registrationResult,
        "Alumni details changed. Please verify again.",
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

      privacyAcknowledgement: true,

      turnstileToken: registrationToken,

      principal: {

        alumni_id:
          verifiedAlumni.alumni_id,

        class_year:
          verifiedAlumni.class_year,

        matriculation_number:
          verifiedAlumni.matriculation_number,

        full_name:
          verifiedAlumni.full_name,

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

    try {

      const result = await callEdgeFunction(
        "submit-registration",
        payload
      );

      // ===============================================
      // TEST MODE RESPONSE
      // ===============================================

      if (
        result.mode === "TEST" &&
        result.dry_run === true &&
        result.alumni_matched === true &&
        result.registration_created === false
      ) {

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
        typeof result.membership_number === "string"
      ) {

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
          "Registration fee: EUR 50.00\n\n" +
          "Your application is pending identity verification, " +
          "payment confirmation and administrator approval."
        );

        return;
      }

      throw new Error(
        "Registration outcome could not be confirmed. Contact the administration before retrying."
      );

    } catch (error) {

      showStatus(
        registrationResult,
        error.message ||
        "Registration could not be completed.",
        "error"
      );

    } finally {

      delete payload.pilotAccessCode;
      pilotAccessCodeInput.value = "";
      submitButton.textContent = "Submit Registration";

      resetRegistrationWidget();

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
    verifyAlumni
  );

  // ===================================================
  // INITIALIZATION
  // ===================================================

  lockRegistration();

  updateButtons();

  initializeSecurity();

});
