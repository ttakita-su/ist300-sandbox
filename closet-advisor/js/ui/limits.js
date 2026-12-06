// Text limits for form fields. They match what the in-tab server keeps (js/server/records.js:
// MAX_TEXT for brand, name, color or version and "bought from", MAX_NOTES for notes, 64 for a
// serial number; js/server/ops/account.js for a display name). The server cuts longer text
// without saying so, so the forms stop at the same length and say so instead.
// tests/unit/ui-states.test.mjs fails if these and the server drift apart.

export const TEXT_LIMITS = Object.freeze({
  brand: 120,
  name: 120,
  variantName: 120,
  boughtFrom: 120,
  notes: 2000,
  serialNumber: 64,
  displayName: 60,
});

/**
 * Field errors for text controls holding more than their maxlength allows. Typing and pasting
 * stop at maxlength by themselves; this catches a value set some other way (a script, an
 * extension), which the server would otherwise cut short without a word.
 * @param {HTMLFormElement} form
 * @returns {Record<string, string>} { [control name]: message }, empty when everything fits
 */
export function tooLongFields(form) {
  const errors = {};
  for (const el of form.querySelectorAll('input[maxlength], textarea[maxlength]')) {
    const max = Number(el.getAttribute('maxlength'));
    if (el.name && max > 0 && el.value.length > max) errors[el.name] = `Keep it to ${max} characters or fewer`;
  }
  return errors;
}
