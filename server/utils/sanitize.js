/**
 * Security sanitization, XSS prevention, and Indian PII / ID masking utilities.
 */

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function sanitizeText(input, maxLen = 1000) {
  if (typeof input !== 'string') return '';
  // Remove control characters except newline/tab, collapse excessive whitespace, escape HTML
  const cleaned = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
  return cleaned.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function stripHtmlUnsafe(input, maxLen = 1000) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Detects and masks sensitive Indian IDs & PII (Aadhaar, PAN, Driving Licence,
 * Student Roll Numbers, Phone numbers, Email addresses) so public views never expose them.
 */
export function maskSensitivePii(text) {
  if (!text || typeof text !== 'string') {
    return { maskedText: '', detectedTypes: [], hasSensitivePii: false };
  }

  let masked = text;
  const detectedTypes = new Set();

  // 1. Aadhaar (12 digits with optional spaces/hyphens)
  const aadhaarRegex = /\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g;
  if (aadhaarRegex.test(masked)) {
    detectedTypes.add('Aadhaar Number');
    masked = masked.replace(aadhaarRegex, 'XXXX-XXXX-$3');
  }

  // 2. PAN Card (e.g., ABCDE1234F)
  const panRegex = /\b([A-Z]{5})(\d{4})([A-Z])\b/gi;
  if (panRegex.test(masked)) {
    detectedTypes.add('PAN Card Number');
    masked = masked.replace(panRegex, (_, p1, _digits, p3) => `${p1.slice(0, 2)}XXX****${p3.toUpperCase()}`);
  }

  // 3. Driving Licence (e.g., TS09 20210012345 or TS-09-2021-0012345)
  const dlRegex = /\b([A-Z]{2})[\s-]?(\d{2})[\s-]?(\d{4})[\s-]?(\d{5,7})\b/gi;
  if (dlRegex.test(masked)) {
    detectedTypes.add('Driving Licence');
    masked = masked.replace(dlRegex, (_, st, rto, yr, num) => `${st.toUpperCase()}${rto}-${yr}-XXXX${num.slice(-2)}`);
  }

  // 4. University Roll / Student ID (e.g., 24AU1A0512, 23AUR0456, AU2024CS089)
  const studentIdRegex = /\b(\d{2}[A-Z]{2,4}\d[A-Z]\d{3,4}|[A-Z]{2,4}\d{4}[A-Z]{1,3}\d{2,4})\b/gi;
  if (studentIdRegex.test(masked)) {
    detectedTypes.add('Student ID / Roll No');
    masked = masked.replace(studentIdRegex, (match) => {
      if (match.length <= 4) return 'XXXX';
      return `${match.slice(0, 3)}****${match.slice(-2)}`;
    });
  }

  // 5. Indian Phone Number (+91 or 10 digits starting with 6-9) -> fully redact for public view
  const phoneRegex = /(\+91[\s-]?)?\b[6-9]\d{9}\b/g;
  if (phoneRegex.test(masked)) {
    detectedTypes.add('Phone Number');
    masked = masked.replace(phoneRegex, '[Phone Redacted — Use Helpdesk]');
  }

  // 6. Email Address -> mask to single initial + *** + domain (e.g., p***@aurora.edu.in)
  const emailRegex = /\b([a-zA-Z0-9])[a-zA-Z0-9._%+-]*(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g;
  if (emailRegex.test(masked)) {
    detectedTypes.add('Email Address');
    masked = masked.replace(emailRegex, '$1***$2');
  }

  return {
    maskedText: masked,
    detectedTypes: Array.from(detectedTypes),
    hasSensitivePii: detectedTypes.size > 0,
  };
}

export function maskContactChannel(_contact) {
  return 'Contact via Campus Helpdesk / Verified Claim';
}

/**
 * Basic safety check to block harmful/abusive/NSFW text submissions.
 */
const BLOCKED_TERMS = [
  'porn',
  'nude',
  'nsfw',
  'xxx',
  'bomb threat',
  'weapon',
  'explosive',
  'kill',
  'terrorist',
];

export function checkTextSafety(text) {
  const lower = (text || '').toLowerCase();
  for (const term of BLOCKED_TERMS) {
    const pattern = new RegExp(`\\b${term}\\b`, 'i');
    if (pattern.test(lower)) {
      return {
        safe: false,
        reason: `Blocked unsafe or prohibited content matching safety policy ("${term}").`,
      };
    }
  }
  return { safe: true, reason: 'Passed safety & campus conduct screening.' };
}
