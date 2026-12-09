export const CUSTODY_STAGES = [
  'Reported',
  'Potential Match',
  'Verification Pending',
  'Verified',
  'Returned',
];

export const CATEGORY_PILLS = [
  { key: 'All', label: 'All' },
  { key: 'Identification Cards', label: 'ID Cards' },
  { key: 'Electronic Devices', label: 'Electronics' },
  { key: 'Wallets', label: 'Wallets' },
  { key: 'Books', label: 'Books' },
  { key: 'Personal Accessories', label: 'Accessories' },
  { key: 'Other / Miscellaneous', label: 'Other' },
];

export function getShortCategoryLabel(category) {
  const found = CATEGORY_PILLS.find((c) => c.key === category);
  return found ? found.label : category;
}

export function getFriendlyStatus(status) {
  switch (status) {
    case 'Potential Match':
      return 'Ready to Verify';
    case 'Verification Pending':
      return 'Verification Started';
    case 'Verified':
      return 'Verified — Ready for Pickup';
    case 'Returned':
      return 'Returned to Owner';
    case 'Escalated to Helpdesk':
      return 'Needs Helpdesk Check';
    case 'Reported':
      return 'Listed';
    default:
      return status || 'Listed';
  }
}

export function getFriendlyMatchLabel(score) {
  const num = Number(score) || 0;
  if (num >= 80) return `Strong Match (${num}%)`;
  if (num >= 65) return `Good Match (${num}%)`;
  return `Possible Match (${num}%)`;
}

export function getNowIstDatetimeLocal() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
}

export function formatInr(amount) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return null;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount));
}
