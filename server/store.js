import crypto from 'node:crypto';
import { CONFIG } from './config.js';
import { createDatabaseAdapter } from './db.js';
import { maskContactChannel, maskSensitivePii } from './utils/sanitize.js';
import { formatIst, nowIstIso } from './utils/timeIst.js';

function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function rowToItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    publicTitle: row.public_title,
    publicDescription: row.public_description,
    location: row.location,
    occurredAt: row.occurred_at,
    occurredAtIst: row.occurred_at_ist,
    estimatedValueInr: row.estimated_value_inr ?? null,
    reporterName: row.reporter_name,
    reporterContactPrivate: row.reporter_contact_private || '',
    shareVerifiedContact: Boolean(row.share_verified_contact),
    handoverMethod: row.handover_method || null,
    pickupSpotPrivate: row.pickup_spot_private || null,
    privacyMasked: Boolean(row.privacy_masked),
    detectedPiiTypes: safeJsonParse(row.detected_pii_types, []),
    imageUrl: row.image_url || null,
    imageColorSignature: safeJsonParse(row.image_color_signature, null),
    status: row.status,
    attributes: safeJsonParse(row.attributes, null),
    secretCluesPrivate: row.secret_clues_private || '',
    aiAnalysisStatus: row.ai_analysis_status || 'UNAVAILABLE',
    createdAt: row.created_at,
    createdAtIst: row.created_at_ist,
  };
}

function rowToMatch(row, messages = []) {
  if (!row) return null;
  return {
    id: row.id,
    lostItemId: row.lost_item_id,
    foundItemId: row.found_item_id,
    overallScore: Number(row.overall_score),
    isStrongMatch: Boolean(row.is_strong_match),
    scoreBreakdown: safeJsonParse(row.score_breakdown, {}),
    matchReasons: safeJsonParse(row.match_reasons, []),
    status: row.status,
    verificationQuestions: safeJsonParse(row.verification_questions, null),
    verificationAttempts: Number(row.verification_attempts || 0),
    verificationConfidence: row.verification_confidence ?? null,
    escalatedToHelpdesk: Boolean(row.escalated_to_helpdesk),
    claimToken: row.claim_token || null,
    pickupCode: row.pickup_code || null,
    handoffDesk: row.handoff_desk || null,
    handoffSlotIst: row.handoff_slot_ist || null,
    returnCodeAttempts: Number(row.return_code_attempts || 0),
    recoveryTimeline: safeJsonParse(row.recovery_timeline, []),
    chatMessages: messages,
    createdAt: row.created_at,
  };
}

function rowToMessage(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    senderRole: row.sender_role,
    senderLabel: row.sender_label,
    text: row.text,
    sentAt: row.sent_at,
    sentAtIst: row.sent_at_ist,
  };
}

function rowToNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    matchId: row.match_id || null,
    itemId: row.item_id || null,
    severity: row.severity,
    actionType: row.action_type || null,
    overallScore: row.overall_score ?? null,
    read: Boolean(row.is_read),
    createdAt: row.created_at,
    createdAtIst: row.created_at_ist,
  };
}

function rowToAgentLog(row) {
  return {
    id: row.id,
    timestamp: row.timestamp,
    timestampIst: row.timestamp_ist,
    agent: row.agent,
    action: row.action,
    status: row.status,
    itemId: row.item_id || null,
    details: row.details,
  };
}

class DetectiveRepository {
  constructor() {
    this.db = null;
  }

  async init(databaseUrl = CONFIG.databaseUrl) {
    if (this.db) {
      await this.db.close();
    }
    this.db = createDatabaseAdapter(databaseUrl);
    await this.db.init();
  }

  async close() {
    if (this.db) {
      await this.db.close();
      this.db = null;
    }
  }

  async listItems() {
    const rows = await this.db.query('SELECT * FROM items ORDER BY created_at DESC');
    return rows.map(rowToItem);
  }

  async getItemById(id) {
    const rows = await this.db.query('SELECT * FROM items WHERE id = $1', [id]);
    return rowToItem(rows[0]);
  }

  async insertItem(item) {
    await this.db.execute(
      `INSERT INTO items (
        id, type, category, public_title, public_description, location, occurred_at,
        occurred_at_ist, estimated_value_inr, reporter_name, reporter_contact_private,
        share_verified_contact, handover_method, pickup_spot_private, privacy_masked,
        detected_pii_types, image_url, image_color_signature, status, attributes,
        secret_clues_private, ai_analysis_status, created_at, created_at_ist
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14, $15,
        $16, $17, $18, $19, $20,
        $21, $22, $23, $24
      )`,
      [
        item.id,
        item.type,
        item.category,
        item.publicTitle,
        item.publicDescription,
        item.location,
        item.occurredAt,
        item.occurredAtIst,
        item.estimatedValueInr ?? null,
        item.reporterName,
        item.reporterContactPrivate || '',
        item.shareVerifiedContact ? 1 : 0,
        item.handoverMethod || null,
        item.pickupSpotPrivate || null,
        item.privacyMasked ? 1 : 0,
        JSON.stringify(item.detectedPiiTypes || []),
        item.imageUrl || null,
        item.imageColorSignature ? JSON.stringify(item.imageColorSignature) : null,
        item.status,
        item.attributes ? JSON.stringify(item.attributes) : null,
        item.secretCluesPrivate || '',
        item.aiAnalysisStatus || 'UNAVAILABLE',
        item.createdAt,
        item.createdAtIst,
      ]
    );
  }

  async updateItemStatus(id, status) {
    await this.db.execute('UPDATE items SET status = $1 WHERE id = $2', [status, id]);
  }

  async updateItemDepositDesk(id, handoverMethod, pickupSpotPrivate) {
    await this.db.execute(
      'UPDATE items SET handover_method = $1, pickup_spot_private = $2 WHERE id = $3',
      [handoverMethod, pickupSpotPrivate, id]
    );
  }

  async listMatches() {
    const matchRows = await this.db.query(
      'SELECT * FROM matches ORDER BY overall_score DESC, created_at DESC'
    );
    const msgRows = await this.db.query(
      'SELECT * FROM handover_messages ORDER BY sent_at ASC'
    );
    const messagesByMatch = new Map();
    for (const r of msgRows) {
      const m = rowToMessage(r);
      if (!messagesByMatch.has(m.matchId)) messagesByMatch.set(m.matchId, []);
      messagesByMatch.get(m.matchId).push(m);
    }

    const matches = matchRows.map((r) => rowToMatch(r, messagesByMatch.get(r.id) || []));
    matches.sort((a, b) => {
      if (a.status === 'Returned' && b.status !== 'Returned') return 1;
      if (b.status === 'Returned' && a.status !== 'Returned') return -1;
      return b.overallScore - a.overallScore;
    });
    return matches;
  }

  async getMatchById(id) {
    const rows = await this.db.query('SELECT * FROM matches WHERE id = $1', [id]);
    if (!rows[0]) return null;
    const msgRows = await this.db.query(
      'SELECT * FROM handover_messages WHERE match_id = $1 ORDER BY sent_at ASC',
      [id]
    );
    return rowToMatch(rows[0], msgRows.map(rowToMessage));
  }

  async insertMatch(match) {
    await this.db.execute(
      `INSERT INTO matches (
        id, lost_item_id, found_item_id, overall_score, is_strong_match,
        score_breakdown, match_reasons, status, verification_questions,
        verification_attempts, verification_confidence, escalated_to_helpdesk,
        claim_token, pickup_code, handoff_desk, handoff_slot_ist,
        return_code_attempts, recovery_timeline, created_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12,
        $13, $14, $15, $16,
        $17, $18, $19
      )`,
      [
        match.id,
        match.lostItemId,
        match.foundItemId,
        match.overallScore,
        match.overallScore >= 80 ? 1 : 0,
        JSON.stringify(match.scoreBreakdown || {}),
        JSON.stringify(match.matchReasons || []),
        match.status,
        match.verificationQuestions ? JSON.stringify(match.verificationQuestions) : null,
        match.verificationAttempts || 0,
        match.verificationConfidence ?? null,
        match.escalatedToHelpdesk ? 1 : 0,
        match.claimToken || null,
        match.pickupCode || null,
        match.handoffDesk || null,
        match.handoffSlotIst || null,
        match.returnCodeAttempts || 0,
        JSON.stringify(match.recoveryTimeline || []),
        match.createdAt || nowIstIso(),
      ]
    );
  }

  async updateMatch(match) {
    await this.db.execute(
      `UPDATE matches SET
        status = $1,
        verification_questions = $2,
        verification_attempts = $3,
        verification_confidence = $4,
        escalated_to_helpdesk = $5,
        claim_token = $6,
        pickup_code = $7,
        handoff_desk = $8,
        handoff_slot_ist = $9,
        return_code_attempts = $10,
        recovery_timeline = $11
      WHERE id = $12`,
      [
        match.status,
        match.verificationQuestions ? JSON.stringify(match.verificationQuestions) : null,
        match.verificationAttempts || 0,
        match.verificationConfidence ?? null,
        match.escalatedToHelpdesk ? 1 : 0,
        match.claimToken || null,
        match.pickupCode || null,
        match.handoffDesk || null,
        match.handoffSlotIst || null,
        match.returnCodeAttempts || 0,
        JSON.stringify(match.recoveryTimeline || []),
        match.id,
      ]
    );
  }

  async insertChatMessage(matchId, msg) {
    await this.db.execute(
      `INSERT INTO handover_messages (
        id, match_id, sender_role, sender_label, text, sent_at, sent_at_ist
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        msg.id,
        matchId,
        msg.senderRole,
        msg.senderLabel,
        msg.text,
        msg.sentAt || nowIstIso(),
        msg.sentAtIst,
      ]
    );
  }

  async listNotifications() {
    const rows = await this.db.query(
      'SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100'
    );
    return rows.map(rowToNotification);
  }

  async insertNotification(notif) {
    await this.db.execute(
      `INSERT INTO notifications (
        id, type, title, message, match_id, item_id, severity,
        action_type, overall_score, is_read, created_at, created_at_ist
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        notif.id,
        notif.type,
        notif.title,
        notif.message,
        notif.matchId || null,
        notif.itemId || null,
        notif.severity || 'info',
        notif.actionType || null,
        notif.overallScore ?? null,
        notif.read ? 1 : 0,
        notif.createdAt || nowIstIso(),
        notif.createdAtIst || formatIst(new Date()),
      ]
    );
  }

  async markAllNotificationsRead() {
    await this.db.execute('UPDATE notifications SET is_read = 1', []);
  }

  async listAgentLogs() {
    const rows = await this.db.query(
      'SELECT * FROM agent_logs ORDER BY timestamp DESC LIMIT 150'
    );
    return rows.map(rowToAgentLog);
  }

  async insertAgentLog(entry) {
    const log = {
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: nowIstIso(),
      timestampIst: formatIst(new Date()),
      ...entry,
    };
    await this.db.execute(
      `INSERT INTO agent_logs (
        id, timestamp, timestamp_ist, agent, action, status, item_id, details
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        log.id,
        log.timestamp,
        log.timestampIst,
        log.agent,
        log.action,
        log.status,
        log.itemId || null,
        log.details,
      ]
    );
    return log;
  }
}

export const store = new DetectiveRepository();

/**
 * Strict public DTO sanitizer: NEVER exposes private verification clues, raw contacts,
 * unmasked PII, or exact pickup spots before verification.
 * Computes 48-hour unclaimed status from real DB createdAt timestamp.
 */
export function toPublicItem(item) {
  const safeTitle = maskSensitivePii(item.publicTitle).maskedText;
  const safeDesc = maskSensitivePii(item.publicDescription).maskedText;
  const safeReporter = maskSensitivePii(item.reporterName || 'Campus Member').maskedText;
  const ageHours = (Date.now() - new Date(item.createdAt).getTime()) / (1000 * 60 * 60);
  const ageDays = ageHours / 24;
  const isArchived = item.status !== 'Returned' && ageDays >= 30;
  const unclaimedOver48h =
    item.type === 'found' &&
    item.status !== 'Returned' &&
    !isArchived &&
    item.handoverMethod === 'meetup' &&
    ageHours >= 48;

  let lifecycleStatus = 'Active';
  if (isArchived) lifecycleStatus = 'Archived';
  else if (item.status === 'Returned') lifecycleStatus = 'Returned';
  else if (item.status === 'Verified') lifecycleStatus = 'Ready for Pickup';
  else if (item.status === 'Verification Pending') lifecycleStatus = 'Verification Pending';
  else if (item.status === 'Potential Match') lifecycleStatus = 'Match Found';

  return {
    id: item.id,
    type: item.type,
    category: item.category,
    publicTitle: safeTitle,
    publicDescription: safeDesc,
    location: item.location,
    occurredAt: item.occurredAt,
    occurredAtIst: item.occurredAtIst || formatIst(item.occurredAt),
    estimatedValueInr: item.estimatedValueInr ?? null,
    reporterName: safeReporter,
    reporterContactMasked: maskContactChannel(''),
    handoverMethod: item.type === 'found' ? item.handoverMethod || 'desk' : null,
    handoverMethodLabel:
      item.type === 'found'
        ? item.handoverMethod === 'meetup'
          ? 'Direct Campus Meetup (Unlocked after verification)'
          : 'Campus Helpdesk Drop-off (Unlocked after verification)'
        : null,
    unclaimedOver48h,
    isArchived,
    lifecycleStatus,
    privacyMasked: Boolean(item.privacyMasked),
    detectedPiiTypes: item.detectedPiiTypes || [],
    imageUrl: item.imageUrl || null,
    aiAnalysisStatus: item.aiAnalysisStatus || 'UNAVAILABLE',
    status: item.status,
    attributes: item.attributes
      ? {
          brand: item.attributes.brand,
          primaryColor: item.attributes.primaryColor,
          secondaryColor: item.attributes.secondaryColor,
          material: item.attributes.material,
          condition: item.attributes.condition,
          distinguishingMarks: item.attributes.distinguishingMarks || [],
          aiSummary: item.attributes.aiSummary || null,
        }
      : null,
    createdAt: item.createdAt,
    createdAtIst: item.createdAtIst || formatIst(item.createdAt),
  };
}

/**
 * Public Match DTO sanitizer:
 * Unlocks Recovery & Pickup Pass ONLY when verified with a valid claimToken or authorized Staff session.
 */
export function toPublicMatch(
  match,
  itemsById,
  authorizedClaimTokens = new Set(),
  isStaffAuthorized = false
) {
  const lostItem = itemsById[match.lostItemId];
  const foundItem = itemsById[match.foundItemId];
  const isClaimAuthorized =
    isStaffAuthorized ||
    (Boolean(match.claimToken) && authorizedClaimTokens.has(match.claimToken));
  const maxAttempts = 3;
  const attemptsUsed = match.verificationAttempts || 0;
  const attemptsRemaining = Math.max(0, maxAttempts - attemptsUsed);
  const isStrongMatch = match.overallScore >= 80;

  return {
    id: match.id,
    lostItemId: match.lostItemId,
    foundItemId: match.foundItemId,
    lostItem: lostItem ? toPublicItem(lostItem) : null,
    foundItem: foundItem ? toPublicItem(foundItem) : null,
    overallScore: match.overallScore,
    isStrongMatch,
    scoreBreakdown: match.scoreBreakdown,
    matchReasons: match.matchReasons,
    status: match.status,
    verificationAttempts: attemptsUsed,
    maxAttempts,
    attemptsRemaining,
    escalatedToHelpdesk:
      Boolean(match.escalatedToHelpdesk) ||
      (attemptsRemaining === 0 && match.status !== 'Verified' && match.status !== 'Returned'),
    verificationConfidence: match.verificationConfidence ?? null,
    isVerified: match.status === 'Verified' || match.status === 'Returned',
    isReturned: match.status === 'Returned',
    handoffUnlocked: isClaimAuthorized,
    handoffMethod: isClaimAuthorized ? foundItem?.handoverMethod || 'desk' : null,
    pickupCode: isClaimAuthorized ? match.pickupCode : match.pickupCode ? 'AUR-****** (Locked)' : null,
    handoffDesk: isClaimAuthorized
      ? match.handoffDesk
      : match.handoffDesk
        ? 'Locked — Complete Private Clue Verification to reveal pickup spot'
        : null,
    handoffSlotIst: isClaimAuthorized ? match.handoffSlotIst : null,
    finderVerifiedContactAvailable:
      isClaimAuthorized && Boolean(foundItem?.shareVerifiedContact && foundItem?.reporterContactPrivate),
    chatMessages: isClaimAuthorized ? match.chatMessages || [] : [],
    recoveryTimeline: match.recoveryTimeline || [
      {
        key: 'match_found',
        label: isStrongMatch ? `Match Found (${match.overallScore}%)` : `Possible Match (${match.overallScore}%)`,
        atIst: foundItem?.createdAtIst || null,
      },
    ],
  };
}

function escapeCsvCell(val) {
  const str = String(val ?? '').replace(/\r?\n/g, ' ');
  // Neutralize spreadsheet formula injection (=, +, -, @)
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Generates a sanitized Custody CSV report for Campus Helpdesk Staff.
 * Strictly excludes private clues, raw emails, phone numbers, and unmasked IDs.
 */
export function buildSanitizedCustodyCsv({ items, matches }) {
  const header = [
    'Item ID',
    'Report Type',
    'Category',
    'Public Title',
    'Campus Zone',
    'Lifecycle Status',
    'Reported At (IST)',
    'Handover Method',
    'Top Match Score',
    'Verification Attempts',
    'Escalated',
  ];

  const rows = [header.map(escapeCsvCell).join(',')];

  for (const item of items) {
    const pub = toPublicItem(item);
    const linkedMatch = matches.find(
      (m) => m.lostItemId === item.id || m.foundItemId === item.id
    );
    rows.push(
      [
        pub.id,
        pub.type.toUpperCase(),
        pub.category,
        pub.publicTitle,
        pub.location,
        pub.lifecycleStatus,
        pub.createdAtIst,
        pub.handoverMethod || 'N/A',
        linkedMatch ? `${linkedMatch.overallScore}%` : 'None',
        linkedMatch ? `${linkedMatch.verificationAttempts || 0}/3` : '0/3',
        linkedMatch?.escalatedToHelpdesk ? 'Yes' : 'No',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\n');
}
