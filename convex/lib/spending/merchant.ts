/**
 * Turns a statement description into a stable merchant key, so one merchant
 * maps to one key across statements and cards.
 *
 *   "GRAB* A-6XZ12 SINGAPORE SG"           → "GRAB"
 *   "NTUC FAIRPRICE - TAMPINES SINGAPORE"  → "NTUC FAIRPRICE TAMPINES"
 *   "NETFLIX.COM 866-579-7172 NL"          → "NETFLIX.COM"
 *   "UNIQLO TAMPINES (Apple Pay 1234)"     → "UNIQLO TAMPINES"
 *   "CCY CONVERSION FEE SGD 12.74"         → "CCY CONVERSION FEE"
 *
 * Steps: upper case; drop SINGAPORE/SG/SGP words and a trailing country code; drop
 * reference tokens (long digit runs, phone numbers, printed dates, mixed
 * letter+digit codes); drop punctuation that is not part of a name;
 * collapse spaces.
 *
 * Rules compare with this key, so a change here can change rule matches.
 * Keep the tests in merchant.test.ts green.
 */
export function merchantKey(description: string): string {
  let text = description.toUpperCase();

  // Printed dates with slashes, before "/" becomes a space: "12/11", "12/11/26".
  text = text.replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " ");

  // Phone wallet suffix: "(Apple Pay 1234)", "GOOGLE PAY 9876".
  text = text.replace(/\b(APPLE|GOOGLE|SAMSUNG)\s*PAY\b(\s*\d{4})?/g, " ");

  // Printed amounts, with an optional currency: "SGD 30.00", "12.74".
  text = text.replace(/\b(?:[A-Z]{3}\s*)?\d{1,3}(?:,\d{3})*\.\d{2}\b/g, " ");

  // Apostrophes join: "MCDONALD'S" → "MCDONALDS".
  text = text.replace(/['`\u2019]/g, "");

  // Separators that glue a name to a reference: "GRAB*A-6XZ12", "APPLE.COM/BILL".
  text = text.replace(/[*/\\|#_,:;()[\]{}"~^<>=+!?@]/g, " ");

  const tokens = text
    .split(/\s+/)
    .filter(Boolean)
    // Singapore anywhere, as a whole word.
    .filter((token) => !SINGAPORE_TOKENS.has(token))
    .filter((token) => !isNoiseToken(token));

  // A trailing country code ("SG", "US", "NL") after a real name.
  while (tokens.length > 1 && COUNTRY_CODES.has(tokens[tokens.length - 1])) {
    tokens.pop();
  }

  return tokens.join(" ").trim();
}

/**
 * Normalises a rule pattern the same way as a key, without dropping the
 * country code (a pattern may be one word).
 */
export function normalisePattern(pattern: string): string {
  return pattern.toUpperCase().replace(/\s+/g, " ").trim();
}

function isNoiseToken(token: string): boolean {
  // Lone punctuation: "-", "&" stays (as in "M&S"), "." alone goes.
  if (/^[-.&]+$/.test(token)) return token !== "&";
  // Branch or store numbers glued to a dash: "7-ELEVEN -768".
  if (/^-\d+$/.test(token)) return true;
  // Printed dates: 12/11 was split above, so catch 12-11, 12.11.26, 2026-11-12.
  if (/^\d{1,4}[-.]\d{1,2}([-.]\d{2,4})?$/.test(token)) return true;
  // Long digit runs and phone numbers: 4+ digits, with or without dashes.
  if (/^[\d-]+$/.test(token) && token.replace(/-/g, "").length >= 4) return true;
  // Mixed letter + digit reference codes: 6+ chars with 3+ digits ("A-6XZ12").
  if (
    token.length >= 6 &&
    /[A-Z]/.test(token) &&
    (token.match(/\d/g)?.length ?? 0) >= 3
  ) {
    return true;
  }
  return false;
}

const SINGAPORE_TOKENS = new Set(["SINGAPORE", "SG", "SGP"]);

// Common ISO 3166 alpha-2 codes printed at the end of card descriptions.
// "MP" and similar merchant suffixes are not in this list on purpose.
const COUNTRY_CODES = new Set([
  "SG", "MY", "ID", "TH", "VN", "PH", "HK", "TW", "CN", "JP", "KR", "IN",
  "AU", "NZ", "US", "CA", "GB", "UK", "IE", "NL", "DE", "FR", "ES", "IT",
  "SE", "CH", "LU", "BE", "DK", "NO", "FI", "AE",
]);
