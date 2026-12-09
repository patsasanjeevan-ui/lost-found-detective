import crypto from 'node:crypto';
import { CAMPUS_DROP_DESKS, ZONE_MAP } from '../config.js';
import { maskSensitivePii, stripHtmlUnsafe } from '../utils/sanitize.js';
import { formatIst, nowIstIso } from '../utils/timeIst.js';

/**
 * Notification & Recovery Coordinator Agent:
 * - Dispatches instant High-Match Alerts (80%+) and verification updates.
 * - Uses the finder's chosen drop-off desk or public campus meetup spot to issue the Recovery & Pickup Pass.
 * - Logs the 4-step recovery timeline: Match Found (80%+) -> Clue Verified -> Ready for Pickup -> Returned.
 */

export function createNotification({
  type,
  title,
  message,
  matchId = null,
  itemId = null,
  severity = 'info',
  actionType = null,
  overallScore = null,
}) {
  const safeTitle = stripHtmlUnsafe(maskSensitivePii(String(title || '')).maskedText, 160);
  const safeMessage = stripHtmlUnsafe(maskSensitivePii(String(message || '')).maskedText, 500);
  return {
    id: `notif-${crypto.randomUUID().slice(0, 8)}`,
    type,
    title: safeTitle,
    message: safeMessage,
    matchId,
    itemId,
    severity,
    actionType,
    overallScore,
    read: false,
    createdAt: nowIstIso(),
    createdAtIst: formatIst(new Date()),
  };
}

export function coordinateCampusHandoff({ foundItem, match, overrideUsed = false }) {
  const method = foundItem.handoverMethod === 'meetup' ? 'meetup' : 'desk';
  const zone = ZONE_MAP[foundItem.location] || ZONE_MAP['Campus Security & Lost-Found Helpdesk'];

  let handoffDesk = '';
  let handoffSlotIst = '';

  if (method === 'meetup') {
    const spot = foundItem.pickupSpotPrivate || 'Cafeteria / Food Court Entrance';
    handoffDesk = `Public Campus Meetup: ${spot}`;
    handoffSlotIst = 'Coordinate exact time via Safe Handover Chat (Daytime Campus Hours: 8:30 AM – 6:30 PM IST)';
  } else {
    const chosenName = foundItem.pickupSpotPrivate || zone.desk;
    const matchedDesk = CAMPUS_DROP_DESKS.find((d) => d.name === chosenName);
    handoffDesk = `${chosenName} — Aurora Deemed To be University, Bhongir`;
    handoffSlotIst = matchedDesk ? matchedDesk.hours : '9:00 AM – 6:30 PM IST';
  }

  const notification = createNotification({
    type: 'HANDOFF_READY',
    title: overrideUsed
      ? 'Helpdesk Override Approved — Ready for Pickup'
      : 'Clue Verified — Recovery & Pickup Pass Ready!',
    message: `Collect "${foundItem.publicTitle}" at ${handoffDesk}. Pickup Code: ${match.pickupCode}.`,
    matchId: match.id,
    itemId: foundItem.id,
    severity: 'success',
    actionType: 'OPEN_CLAIMS',
  });

  const agentLog = {
    agent: 'Notification & Recovery Coordinator Agent',
    action: method === 'meetup' ? 'Issued Public Meetup Recovery Pass' : 'Issued Campus Desk Pickup Pass',
    status: 'HANDOFF_SCHEDULED',
    details: `${handoffDesk} | ${handoffSlotIst} | Pickup Code ${match.pickupCode}`,
  };

  return { handoffMethod: method, handoffDesk, handoffSlotIst, notification, agentLog };
}

export function dispatchMatchNotifications({ matches, itemsById }) {
  const notifications = [];
  let strongCount = 0;

  for (const m of matches.slice(0, 3)) {
    const lost = itemsById[m.lostItemId];
    const found = itemsById[m.foundItemId];
    if (!lost || !found) continue;

    const isStrong = m.overallScore >= 80;
    if (isStrong) strongCount += 1;

    notifications.push(
      createNotification({
        type: isStrong ? 'HIGH_MATCH_ALERT' : 'POTENTIAL_MATCH',
        title: isStrong
          ? `Strong Match (${m.overallScore}%) Found — Ready to Verify!`
          : `Possible Match (${m.overallScore}%) Found`,
        message: `"${found.publicTitle}" (${found.location}) closely matches "${lost.publicTitle}". Click Verify & Claim to answer the finder's private clue.`,
        matchId: m.id,
        itemId: lost.id,
        severity: isStrong ? 'success' : 'warning',
        actionType: 'VERIFY_AND_CLAIM',
        overallScore: m.overallScore,
      })
    );
  }

  const agentLog = {
    agent: 'Notification & Recovery Coordinator Agent',
    action:
      strongCount > 0
        ? `Triggered ${strongCount} Automated 80%+ Match Alert(s)`
        : `Dispatched ${notifications.length} Match Alert(s)`,
    status: notifications.length > 0 ? 'ALERTS_SENT' : 'STANDBY',
    details:
      notifications.length > 0
        ? `Pinned ${strongCount} strong match(es) to My Claims & Alerts with direct Verify & Claim actions.`
        : 'Standing by for high-confidence match candidates.',
  };

  return { notifications, agentLog };
}

export function completeItemReturn({ match, lostItem, foundItem, confirmedBy = 'Owner' }) {
  const returnedAtIst = formatIst(new Date());
  const notification = createNotification({
    type: 'ITEM_RETURNED',
    title: 'Item Returned to Owner!',
    message: `"${foundItem.publicTitle}" handover confirmed (${confirmedBy}) with code ${match.pickupCode} at ${returnedAtIst}.`,
    matchId: match.id,
    itemId: foundItem.id,
    severity: 'success',
  });

  const agentLog = {
    agent: 'Notification & Recovery Coordinator Agent',
    action: `Confirmed Safe Handover (${confirmedBy})`,
    status: 'RETURNED',
    details: `Pickup code ${match.pickupCode} confirmed for Lost(${lostItem.id}) & Found(${foundItem.id}) at ${returnedAtIst}.`,
  };

  return { returnedAtIst, notification, agentLog };
}
