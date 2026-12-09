/**
 * Indian Standard Time (IST / Asia/Kolkata) formatting & spatio-temporal plausibility helpers.
 */

export function formatIst(isoOrDate) {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    return 'Invalid IST Time';
  }
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

export function nowIstIso() {
  // Returns canonical UTC ISO string; display always formats in Asia/Kolkata IST.
  return new Date().toISOString();
}

/**
 * Normalizes an incoming datetime string.
 * If a naive datetime-local string (YYYY-MM-DDTHH:mm) is passed from browser,
 * interpret it explicitly as IST (+05:30).
 */
export function parseIstInput(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
    const d = new Date(`${withSeconds}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Evaluates temporal plausibility between a LOST event timestamp and a FOUND event timestamp.
 * Generally, a lost item is found at or shortly after the lost timestamp, allowing a small
 * reporting clock uncertainty window (-2 hours) for people estimating when they dropped it.
 */
export function evaluateTemporalPlausibility(lostIso, foundIso) {
  const lostMs = new Date(lostIso).getTime();
  const foundMs = new Date(foundIso).getTime();
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) {
    return { score: 0.4, hoursDelta: null, note: 'Uncertain timestamp comparison' };
  }

  const hoursDelta = (foundMs - lostMs) / (1000 * 60 * 60);

  if (hoursDelta < -24) {
    return {
      score: 0.08,
      hoursDelta,
      note: `Found ${Math.abs(hoursDelta).toFixed(1)}h before reported loss (low temporal plausibility)`,
    };
  }
  if (hoursDelta < -2) {
    return {
      score: 0.42,
      hoursDelta,
      note: `Found ${Math.abs(hoursDelta).toFixed(1)}h before estimated loss window (possible clock/recall offset)`,
    };
  }
  if (hoursDelta <= 6) {
    return {
      score: 0.98,
      hoursDelta,
      note: `Found within ${Math.max(0, hoursDelta).toFixed(1)}h of loss (highly plausible window)`,
    };
  }
  if (hoursDelta <= 24) {
    return {
      score: 0.85,
      hoursDelta,
      note: `Found ${hoursDelta.toFixed(1)}h after loss (same-day/next-day campus recovery)`,
    };
  }
  if (hoursDelta <= 72) {
    return {
      score: 0.68,
      hoursDelta,
      note: `Found ${hoursDelta.toFixed(1)}h (${(hoursDelta / 24).toFixed(1)} days) after loss`,
    };
  }
  if (hoursDelta <= 168) {
    return {
      score: 0.45,
      hoursDelta,
      note: `Found ${(hoursDelta / 24).toFixed(1)} days after loss`,
    };
  }
  return {
    score: 0.25,
    hoursDelta,
    note: `Found ${(hoursDelta / 24).toFixed(1)} days after loss (wide time gap)`,
  };
}
