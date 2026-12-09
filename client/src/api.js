const CLAIM_STORAGE_KEY = 'lfd_claim_tokens_v1';
const STAFF_TOKEN_KEY = 'lfd_staff_token_v1';

export function getStoredClaimTokens() {
  try {
    const raw = localStorage.getItem(CLAIM_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveClaimToken(token) {
  if (!token) return;
  const existing = getStoredClaimTokens();
  if (!existing.includes(token)) {
    localStorage.setItem(CLAIM_STORAGE_KEY, JSON.stringify([...existing, token]));
  }
}

export function getClaimTokenMap() {
  try {
    const raw = localStorage.getItem(`${CLAIM_STORAGE_KEY}_map`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveMatchClaimReceipt(matchId, receipt) {
  if (!matchId || !receipt?.claimToken) return;
  saveClaimToken(receipt.claimToken);
  const map = getClaimTokenMap();
  map[matchId] = receipt;
  localStorage.setItem(`${CLAIM_STORAGE_KEY}_map`, JSON.stringify(map));
}

export function getStaffToken() {
  try {
    return sessionStorage.getItem(STAFF_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStaffToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(STAFF_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(STAFF_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

async function request(url, options = {}) {
  const tokens = getStoredClaimTokens();
  const staffToken = getStaffToken();
  const headers = {
    ...(options.headers || {}),
    'x-claim-tokens': tokens.join(','),
    ...(staffToken ? { 'x-staff-token': staffToken } : {}),
  };

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Request failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  getHealth: () => request('/api/health'),
  getDashboard: () => request('/api/dashboard'),
  precheckItem: (payload) =>
    request('/api/items/precheck', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  submitItem: (formData) => request('/api/items', { method: 'POST', body: formData }),
  scanMatches: () => request('/api/matches/scan', { method: 'POST' }),
  startVerification: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/verification/start`, {
      method: 'POST',
    }),
  submitVerification: (matchId, answers) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/verification/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers }),
    }),
  unlockStaffMode: async (pin) => {
    const res = await request('/api/staff/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    if (res.staffToken) setStaffToken(res.staffToken);
    return res;
  },
  lockStaffMode: async () => {
    try {
      await request('/api/staff/lock', { method: 'POST' });
    } finally {
      setStaffToken('');
    }
  },
  helpdeskOverride: (matchId, officerNote) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/helpdesk-override`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ officerNote }),
    }),
  completeReturn: (matchId, pickupCode, claimToken, confirmedBy = 'Owner') =>
    request(`/api/matches/${encodeURIComponent(matchId)}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pickupCode, claimToken, confirmedBy }),
    }),
  revealFinderContact: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/reveal-contact`, {
      method: 'POST',
    }),
  sendHandoverChat: (matchId, senderRole, text) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senderRole, text }),
    }),
  depositAtDesk: (itemId) =>
    request(`/api/items/${encodeURIComponent(itemId)}/deposit-desk`, {
      method: 'POST',
    }),
  getStaffOverview: () => request('/api/staff/overview'),
  logStaffDropoff: (itemId, deskName) =>
    request('/api/staff/dropoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, deskName }),
    }),
  downloadCustodyCsv: async () => {
    const staffToken = getStaffToken();
    const res = await fetch('/api/staff/export-csv', {
      headers: staffToken ? { 'x-staff-token': staffToken } : {},
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Could not export CSV.');
    }
    return res.blob();
  },
  markAllNotificationsRead: () =>
    request('/api/notifications/read-all', { method: 'POST' }),
};
