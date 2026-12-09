import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import {
  CAMPUS_DROP_DESKS,
  CAMPUS_MEETUP_SPOTS,
  CAMPUS_ZONES,
  CATEGORIES,
  CONFIG,
  CUSTODY_STAGES,
  ZONE_MAP,
} from '../config.js';
import { runIntakeVisionAgent } from '../agents/intakeVisionAgent.js';
import { runMatchmakerAgent } from '../agents/matchmakerAgent.js';
import {
  evaluateVerificationAttempt,
  generateVerificationQuestions,
} from '../agents/verificationAgent.js';
import {
  completeItemReturn,
  coordinateCampusHandoff,
  createNotification,
  dispatchMatchNotifications,
} from '../agents/recoveryCoordinatorAgent.js';
import { isSmtpConfigured, sendRecoveryEmail } from '../services/emailService.js';
import { callGeminiJson, isLlmConfigured } from '../services/llmClient.js';
import { buildSanitizedCustodyCsv, store, toPublicItem, toPublicMatch } from '../store.js';
import { saveValidatedUpload, validateImageBuffer } from '../utils/imageCheck.js';
import { sanitizeText, stripHtmlUnsafe } from '../utils/sanitize.js';
import { formatIst, nowIstIso, parseIstInput } from '../utils/timeIst.js';

const router = express.Router();
const MAX_VERIFICATION_ATTEMPTS = 3;
const MAX_RETURN_CODE_ATTEMPTS = 5;
const STAFF_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const staffSessions = new Map();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const submissionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many submissions from this IP. Please slow down.' },
});

function isValidStaffToken(token) {
  if (!token || typeof token !== 'string') return false;
  const expiresAt = staffSessions.get(token.trim());
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    staffSessions.delete(token.trim());
    return false;
  }
  return true;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CONFIG.uploadMaxBytes, files: 1 },
});

function parseClaimTokensHeader(req) {
  const raw = req.get('x-claim-tokens') || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 16 && s.length <= 128)
  );
}

function timingSafeMatch(input, expected) {
  if (!input || !expected) return false;
  const a = Buffer.from(String(input), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function normalizePickupCodeInput(rawCode, expectedCode) {
  let cleaned = String(rawCode || '').trim().toUpperCase();
  if (!expectedCode) return false;
  // Support scanned QR payload format: LFD-CLAIM:<matchId>|AUR-123456
  if (cleaned.startsWith('LFD-CLAIM:') && cleaned.includes('|')) {
    cleaned = cleaned.split('|').pop().trim();
  }
  if (timingSafeMatch(cleaned, expectedCode)) return true;
  const expectedDigits = expectedCode.replace(/^AUR-/, '');
  if (/^\d{6}$/.test(cleaned) && timingSafeMatch(cleaned, expectedDigits)) return true;
  return false;
}

function requireStaffAuth(req, res, next) {
  if (!CONFIG.staffOverridePin) {
    return res.status(503).json({
      error: 'Helpdesk Console is disabled because STAFF_OVERRIDE_PIN is not configured.',
    });
  }
  const staffToken = req.get('x-staff-token');
  if (!staffToken) {
    return res.status(401).json({ error: 'Staff authentication token required.' });
  }
  if (!isValidStaffToken(staffToken)) {
    return res.status(403).json({ error: 'Invalid or expired Staff Mode token.' });
  }
  return next();
}

router.get('/health', (_req, res) => {
  const aiConfigured = isLlmConfigured();
  res.json({
    ok: true,
    campusName: CONFIG.campusName,
    aiConfigured,
    aiMode: aiConfigured ? 'External AI Vision Connected' : 'AI Vision Unavailable (API_KEY unset)',
    smtpConfigured: isSmtpConfigured(),
    staffOverrideConfigured: Boolean(CONFIG.staffOverridePin),
    categories: CATEGORIES,
    campusZones: CAMPUS_ZONES,
    dropDesks: CAMPUS_DROP_DESKS,
    meetupSpots: CAMPUS_MEETUP_SPOTS,
    custodyStages: CUSTODY_STAGES,
    uploadMaxMb: Math.round(CONFIG.uploadMaxBytes / (1024 * 1024)),
    serverTimeIst: formatIst(new Date()),
  });
});

router.get('/dashboard', async (req, res, next) => {
  try {
    const [items, matches, notifications, agentLogs] = await Promise.all([
      store.listItems(),
      store.listMatches(),
      store.listNotifications(),
      store.listAgentLogs(),
    ]);
    const itemsById = Object.fromEntries(items.map((i) => [i.id, i]));
    const authorizedTokens = parseClaimTokensHeader(req);
    const staffAuthorized = isValidStaffToken(req.get('x-staff-token'));

    const stageCounts = Object.fromEntries(CUSTODY_STAGES.map((s) => [s, 0]));
    for (const item of items) {
      if (stageCounts[item.status] !== undefined) {
        stageCounts[item.status] += 1;
      }
    }

    const categoryCounts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    for (const item of items) {
      if (categoryCounts[item.category] !== undefined) {
        categoryCounts[item.category] += 1;
      }
    }

    // Live count of unclaimed, non-archived found items per campus zone
    const zoneCounts = Object.fromEntries(CAMPUS_ZONES.map((z) => [z.name, 0]));
    for (const item of items) {
      const pub = toPublicItem(item);
      if (pub.type === 'found' && pub.status !== 'Returned' && !pub.isArchived) {
        if (zoneCounts[pub.location] !== undefined) {
          zoneCounts[pub.location] += 1;
        }
      }
    }

    res.json({
      items: items.map(toPublicItem),
      matches: matches.map((m) =>
        toPublicMatch(m, itemsById, authorizedTokens, staffAuthorized)
      ),
      notifications,
      agentLogs,
      staffSessionActive: staffAuthorized,
      zoneCounts,
      stats: {
        totalItems: items.length,
        lostCount: items.filter((i) => i.type === 'lost').length,
        foundCount: items.filter((i) => i.type === 'found').length,
        activeMatches: matches.length,
        verifiedCount: matches.filter((m) => m.status === 'Verified' || m.status === 'Returned').length,
        returnedCount: matches.filter((m) => m.status === 'Returned').length,
        stageCounts,
        categoryCounts,
      },
    });
  } catch (e) {
    next(e);
  }
});

router.post('/ai/analyze', submissionLimiter, (req, res, next) => {
  upload.single('image')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: 'Invalid image upload for AI analysis.' });
    }
    try {
      let imageMeta = null;
      if (req.file) {
        const check = validateImageBuffer(
          req.file.buffer,
          req.file.originalname,
          CONFIG.uploadMaxBytes
        );
        if (!check.valid) return res.status(400).json({ error: check.error });
        imageMeta = check;
      }

      const description = stripHtmlUnsafe(String(req.body?.description || ''), 800);
      const aiRes = await callGeminiJson({
        prompt: `Analyze this lost/found item image or description and return JSON {"category","brand","primaryColor","summary"}. Description: ${description}`,
        imageBuffer: req.file?.buffer || null,
        imageMime: imageMeta?.mime || null,
      });

      if (!aiRes.ok) {
        return res.status(503).json({
          error: aiRes.error,
          code: aiRes.code,
        });
      }

      return res.json({ ok: true, analysis: aiRes.data });
    } catch (e) {
      return next(e);
    }
  });
});

router.post('/items/precheck', async (req, res, next) => {
  try {
    const { type, title, category, description, location, occurredAt } = req.body || {};
    if ((type !== 'lost' && type !== 'found') || !CATEGORIES.includes(category)) {
      return res.json({ possibleMatches: [], nearDuplicates: [] });
    }

    const cleanTitle = stripHtmlUnsafe(String(title || ''), 140);
    const cleanDesc = stripHtmlUnsafe(String(description || ''), 600);
    if (cleanTitle.length < 3) {
      return res.json({ possibleMatches: [], nearDuplicates: [] });
    }

    const keywords = Array.from(
      new Set(
        `${cleanTitle} ${cleanDesc}`
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3)
      )
    );

    const probeItem = {
      id: 'precheck-probe',
      type,
      category,
      publicTitle: cleanTitle,
      publicDescription: cleanDesc,
      location: ZONE_MAP[location] ? location : CAMPUS_ZONES[0].name,
      occurredAt: parseIstInput(occurredAt) || nowIstIso(),
      attributes: { keywords },
      status: 'Reported',
    };

    const allItems = await store.listItems();
    const { matches } = runMatchmakerAgent({
      targetItem: probeItem,
      allItems,
      existingMatches: [],
      minScore: 75,
    });

    const itemsById = Object.fromEntries(allItems.map((i) => [i.id, i]));
    const possibleMatches = matches.slice(0, 2).map((m) => {
      const otherId = type === 'lost' ? m.foundItemId : m.lostItemId;
      const other = itemsById[otherId];
      return {
        itemId: otherId,
        publicTitle: other ? toPublicItem(other).publicTitle : '',
        location: other?.location || '',
        score: m.overallScore,
      };
    });

    // Near-duplicate check against same-side reports in same category
    const sameSide = allItems.filter(
      (i) => i.type === type && i.category === category && i.status !== 'Returned'
    );
    const probeSet = new Set(keywords);
    const nearDuplicates = [];
    for (const s of sameSide) {
      const sTokens = new Set(
        `${s.publicTitle} ${s.publicDescription}`
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3)
      );
      let hits = 0;
      for (const t of probeSet) {
        if (sTokens.has(t)) hits += 1;
      }
      const union = new Set([...probeSet, ...sTokens]).size || 1;
      const sim = Math.round((hits / union) * 100 + (s.location === probeItem.location ? 20 : 0));
      if (sim >= 65) {
        nearDuplicates.push({
          itemId: s.id,
          publicTitle: toPublicItem(s).publicTitle,
          location: s.location,
          similarity: Math.min(99, sim),
        });
      }
    }

    res.json({
      possibleMatches,
      nearDuplicates: nearDuplicates.slice(0, 2),
    });
  } catch (e) {
    next(e);
  }
});

router.post('/items', submissionLimiter, (req, res, next) => {
  upload.single('image')(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          error: `Image exceeds max size of ${Math.round(CONFIG.uploadMaxBytes / (1024 * 1024))} MB.`,
        });
      }
      return res.status(400).json({ error: 'Invalid upload request.' });
    }

    try {
      const {
        type,
        title,
        category,
        description,
        location,
        occurredAt,
        estimatedValueInr,
        reporterName,
        reporterContact,
        secretClues,
        handoverMethod,
        pickupSpot,
        shareVerifiedContact,
      } = req.body || {};

      if (type !== 'lost' && type !== 'found') {
        return res.status(400).json({ error: 'Report type must be "lost" or "found".' });
      }
      if (!title || String(title).trim().length < 3) {
        return res.status(400).json({ error: 'Title must be at least 3 characters.' });
      }
      if (!CATEGORIES.includes(category)) {
        return res.status(400).json({ error: 'Please select a valid item category.' });
      }
      if (!description || String(description).trim().length < 8) {
        return res.status(400).json({ error: 'Description must be at least 8 characters.' });
      }
      if (!ZONE_MAP[location]) {
        return res.status(400).json({ error: 'Please select a valid campus location.' });
      }

      const normalizedOccurredAt = parseIstInput(occurredAt) || nowIstIso();
      let parsedValue = null;
      if (
        estimatedValueInr !== undefined &&
        estimatedValueInr !== null &&
        String(estimatedValueInr).trim() !== ''
      ) {
        const num = Number(estimatedValueInr);
        if (Number.isNaN(num) || num < 0 || num > 10000000) {
          return res.status(400).json({
            error: 'Estimated value (₹) must be between 0 and 1,00,00,000.',
          });
        }
        parsedValue = Math.round(num);
      }

      const normalizedHandover =
        type === 'found' ? (handoverMethod === 'meetup' ? 'meetup' : 'desk') : null;
      let validatedPickupSpot = null;
      if (type === 'found') {
        if (normalizedHandover === 'desk') {
          const validDesk = CAMPUS_DROP_DESKS.find((d) => d.name === pickupSpot);
          validatedPickupSpot = validDesk ? validDesk.name : CAMPUS_DROP_DESKS[0].name;
        } else {
          validatedPickupSpot = CAMPUS_MEETUP_SPOTS.includes(pickupSpot)
            ? pickupSpot
            : CAMPUS_MEETUP_SPOTS[0];
        }
      }

      let imageMeta = null;
      let imageUrl = null;
      if (req.file) {
        const check = validateImageBuffer(
          req.file.buffer,
          req.file.originalname,
          CONFIG.uploadMaxBytes
        );
        if (!check.valid) {
          return res.status(400).json({ error: check.error });
        }
        imageMeta = check;
      }

      // Agent 1: Intake & Vision Intelligence Agent
      const intakeResult = await runIntakeVisionAgent({
        type,
        title: String(title),
        category,
        description: String(description),
        location,
        occurredAtIst: formatIst(normalizedOccurredAt),
        secretClues: String(secretClues || ''),
        imageMeta,
        imageBuffer: req.file?.buffer || null,
      });

      if (intakeResult.blocked) {
        await store.insertAgentLog({ ...intakeResult.agentLog, itemId: null });
        return res.status(422).json({
          error: intakeResult.reason,
          blockedBySafetyAgent: true,
        });
      }

      if (req.file && imageMeta) {
        imageUrl = await saveValidatedUpload(req.file.buffer, imageMeta.ext, CONFIG.uploadsDir);
      }

      const itemId = `item-${crypto.randomUUID().slice(0, 8)}`;
      const createdAt = nowIstIso();
      const privateContactClean = stripHtmlUnsafe(String(reporterContact || ''), 120);

      const newItem = {
        id: itemId,
        type,
        category,
        publicTitle: intakeResult.publicTitle,
        publicDescription: intakeResult.publicDescription,
        location,
        occurredAt: normalizedOccurredAt,
        occurredAtIst: formatIst(normalizedOccurredAt),
        estimatedValueInr: parsedValue,
        reporterName: stripHtmlUnsafe(String(reporterName || 'Aurora Campus Member'), 60) || 'Aurora Campus Member',
        reporterContactPrivate: privateContactClean,
        shareVerifiedContact:
          shareVerifiedContact === true ||
          shareVerifiedContact === 'true' ||
          shareVerifiedContact === 'on',
        handoverMethod: normalizedHandover,
        pickupSpotPrivate: validatedPickupSpot,
        privacyMasked: intakeResult.privacyMasked,
        detectedPiiTypes: intakeResult.detectedPiiTypes,
        imageUrl,
        imageColorSignature: imageMeta?.colorSignature || null,
        status: 'Reported',
        attributes: intakeResult.attributes,
        secretCluesPrivate: intakeResult.secretCluesPrivate,
        aiAnalysisStatus: intakeResult.aiAnalysisStatus,
        createdAt,
        createdAtIst: formatIst(createdAt),
      };

      await store.insertItem(newItem);
      await store.insertAgentLog({ ...intakeResult.agentLog, itemId });

      if (intakeResult.privacyMasked) {
        await store.insertNotification(
          createNotification({
            type: 'PRIVACY_SHIELD',
            title: 'Privacy Shield Activated on Intake',
            message: `Sensitive details in "${newItem.publicTitle}" were automatically masked for public protection.`,
            itemId,
            severity: 'info',
          })
        );
      }

      // Agent 2: Matchmaker & Spatio-Temporal Agent
      const allItems = await store.listItems();
      const existingMatches = await store.listMatches();
      const { matches: candidateMatches, agentLog: matchLog } = runMatchmakerAgent({
        targetItem: newItem,
        allItems,
        existingMatches,
        minScore: 45,
      });

      await store.insertAgentLog({ ...matchLog, itemId });

      const itemsById = Object.fromEntries(allItems.map((i) => [i.id, i]));
      const newlyAddedMatches = [];

      for (const m of candidateMatches) {
        if (!existingMatches.some((ex) => ex.id === m.id)) {
          const enrichedMatch = {
            ...m,
            isStrongMatch: m.overallScore >= 80,
            chatMessages: [],
            returnCodeAttempts: 0,
            createdAt: nowIstIso(),
            recoveryTimeline: [
              {
                key: 'match_found',
                label:
                  m.overallScore >= 80
                    ? `Match Found (${m.overallScore}%)`
                    : `Possible Match (${m.overallScore}%)`,
                atIst: formatIst(new Date()),
              },
            ],
          };
          await store.insertMatch(enrichedMatch);
          newlyAddedMatches.push(enrichedMatch);

          const lost = itemsById[m.lostItemId];
          const found = itemsById[m.foundItemId];
          if (lost && lost.status === 'Reported') {
            lost.status = 'Potential Match';
            await store.updateItemStatus(lost.id, 'Potential Match');
          }
          if (found && found.status === 'Reported') {
            found.status = 'Potential Match';
            await store.updateItemStatus(found.id, 'Potential Match');
          }
        }
      }

      // Agent 4: Notification & Recovery Coordinator Agent
      if (newlyAddedMatches.length > 0) {
        const { notifications, agentLog: notifLog } = dispatchMatchNotifications({
          matches: newlyAddedMatches,
          itemsById,
        });
        for (const n of notifications) await store.insertNotification(n);
        await store.insertAgentLog({ ...notifLog, itemId });

        // Optional SMTP Email dispatch for 80%+ matches (gracefully skipped if unconfigured)
        for (const m of newlyAddedMatches.filter((x) => x.overallScore >= 80)) {
          const lost = itemsById[m.lostItemId];
          const found = itemsById[m.foundItemId];
          if (lost?.reporterContactPrivate && found) {
            await sendRecoveryEmail({
              recipientContact: lost.reporterContactPrivate,
              subject: `[Lost & Found Detective] Strong Match (${m.overallScore}%) Found`,
              text: `A matching item "${toPublicItem(found).publicTitle}" was reported near ${found.location}. Open My Claims & Alerts to verify ownership and claim.`,
            });
          }
        }
      }

      return res.status(201).json({
        item: toPublicItem(newItem),
        matchesCreated: newlyAddedMatches.map((m) => toPublicMatch(m, itemsById)),
        intakeSummary: {
          aiAnalysisStatus: intakeResult.aiAnalysisStatus,
          aiError: intakeResult.aiError,
          privacyMasked: intakeResult.privacyMasked,
          detectedPiiTypes: intakeResult.detectedPiiTypes,
          attributes: toPublicItem(newItem).attributes,
        },
      });
    } catch (e) {
      return next(e);
    }
  });
});

router.post('/items/precheck', async (req, res, next) => {
  try {
    const { type, title, category, description, location, occurredAt } = req.body || {};
    if ((type !== 'lost' && type !== 'found') || !CATEGORIES.includes(category)) {
      return res.json({ possibleMatches: [], nearDuplicates: [] });
    }

    const cleanTitle = stripHtmlUnsafe(String(title || ''), 140);
    const cleanDesc = stripHtmlUnsafe(String(description || ''), 600);
    if (cleanTitle.length < 3) {
      return res.json({ possibleMatches: [], nearDuplicates: [] });
    }

    const keywords = Array.from(
      new Set(
        `${cleanTitle} ${cleanDesc}`
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3)
      )
    );

    const probeItem = {
      id: 'precheck-probe',
      type,
      category,
      publicTitle: cleanTitle,
      publicDescription: cleanDesc,
      location: ZONE_MAP[location] ? location : CAMPUS_ZONES[0].name,
      occurredAt: parseIstInput(occurredAt) || nowIstIso(),
      attributes: { keywords },
      status: 'Reported',
    };

    const allItems = await store.listItems();
    const { matches } = runMatchmakerAgent({
      targetItem: probeItem,
      allItems,
      existingMatches: [],
      minScore: 75,
    });

    const itemsById = Object.fromEntries(allItems.map((i) => [i.id, i]));
    const possibleMatches = matches.slice(0, 2).map((m) => {
      const otherId = type === 'lost' ? m.foundItemId : m.lostItemId;
      const other = itemsById[otherId];
      return {
        itemId: otherId,
        publicTitle: other ? toPublicItem(other).publicTitle : '',
        location: other?.location || '',
        score: m.overallScore,
      };
    });

    // Near-duplicate check against same-side reports in same category
    const sameSide = allItems.filter(
      (i) => i.type === type && i.category === category && i.status !== 'Returned'
    );
    const probeSet = new Set(keywords);
    const nearDuplicates = [];
    for (const s of sameSide) {
      const sTokens = new Set(
        `${s.publicTitle} ${s.publicDescription}`
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3)
      );
      let hits = 0;
      for (const t of probeSet) {
        if (sTokens.has(t)) hits += 1;
      }
      const union = new Set([...probeSet, ...sTokens]).size || 1;
      const sim = Math.round((hits / union) * 100 + (s.location === probeItem.location ? 20 : 0));
      if (sim >= 65) {
        nearDuplicates.push({
          itemId: s.id,
          publicTitle: toPublicItem(s).publicTitle,
          location: s.location,
          similarity: Math.min(99, sim),
        });
      }
    }

    res.json({
      possibleMatches,
      nearDuplicates: nearDuplicates.slice(0, 2),
    });
  } catch (e) {
    next(e);
  }
});

router.post('/matches/scan', async (_req, res, next) => {
  try {
    const items = await store.listItems();
    const existingMatches = await store.listMatches();
    const itemsById = Object.fromEntries(items.map((i) => [i.id, i]));
    const newlyAddedMatches = [];

    for (const item of items) {
      if (item.type !== 'lost' || item.status === 'Returned') continue;
      const { matches } = runMatchmakerAgent({
        targetItem: item,
        allItems: items,
        existingMatches,
        minScore: 45,
      });
      for (const m of matches) {
        if (
          !existingMatches.some((ex) => ex.id === m.id) &&
          !newlyAddedMatches.some((nx) => nx.id === m.id)
        ) {
          const enriched = {
            ...m,
            isStrongMatch: m.overallScore >= 80,
            chatMessages: [],
            returnCodeAttempts: 0,
            createdAt: nowIstIso(),
            recoveryTimeline: [
              {
                key: 'match_found',
                label:
                  m.overallScore >= 80
                    ? `Match Found (${m.overallScore}%)`
                    : `Possible Match (${m.overallScore}%)`,
                atIst: formatIst(new Date()),
              },
            ],
          };
          await store.insertMatch(enriched);
          newlyAddedMatches.push(enriched);

          if (itemsById[m.lostItemId]?.status === 'Reported') {
            itemsById[m.lostItemId].status = 'Potential Match';
            await store.updateItemStatus(m.lostItemId, 'Potential Match');
          }
          if (itemsById[m.foundItemId]?.status === 'Reported') {
            itemsById[m.foundItemId].status = 'Potential Match';
            await store.updateItemStatus(m.foundItemId, 'Potential Match');
          }
        }
      }
    }

    if (newlyAddedMatches.length > 0) {
      const { notifications } = dispatchMatchNotifications({
        matches: newlyAddedMatches,
        itemsById,
      });
      for (const n of notifications) await store.insertNotification(n);
    }

    await store.insertAgentLog({
      agent: 'Matchmaker & Spatio-Temporal Agent',
      action: 'Full Campus Match Scan Completed',
      status: newlyAddedMatches.length > 0 ? 'MATCHES_FOUND' : 'UP_TO_DATE',
      itemId: null,
      details: `Scanned ${items.length} reports; discovered ${newlyAddedMatches.length} new candidate match(es).`,
    });

    res.json({
      ok: true,
      addedCount: newlyAddedMatches.length,
      totalMatches: existingMatches.length + newlyAddedMatches.length,
    });
  } catch (e) {
    next(e);
  }
});

router.post('/matches/:matchId/verification/start', async (req, res, next) => {
  try {
    const match = await store.getMatchById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const lostItem = await store.getItemById(match.lostItemId);
    const foundItem = await store.getItemById(match.foundItemId);
    if (!lostItem || !foundItem) return res.status(404).json({ error: 'Linked items not found.' });

    if (match.status === 'Returned') {
      return res.status(400).json({ error: 'This item has already been returned.' });
    }

    if ((match.verificationAttempts || 0) >= MAX_VERIFICATION_ATTEMPTS && match.status !== 'Verified') {
      match.escalatedToHelpdesk = true;
      match.status = 'Escalated to Helpdesk';
      await store.updateMatch(match);
      return res.status(429).json({
        error:
          'Verification locked after 3 failed attempts. Please escalate to Campus Security Helpdesk with your University ID.',
        attemptsUsed: match.verificationAttempts,
        attemptsRemaining: 0,
        maxAttempts: MAX_VERIFICATION_ATTEMPTS,
        escalatedToHelpdesk: true,
      });
    }

    if (!match.verificationQuestions) {
      const { questions, agentLog } = await generateVerificationQuestions({ lostItem, foundItem });
      match.verificationQuestions = questions;
      await store.insertAgentLog({ ...agentLog, itemId: foundItem.id });
    }

    if (match.status === 'Potential Match') {
      match.status = 'Verification Pending';
      if (lostItem.status === 'Potential Match' || lostItem.status === 'Reported') {
        await store.updateItemStatus(lostItem.id, 'Verification Pending');
      }
      if (foundItem.status === 'Potential Match' || foundItem.status === 'Reported') {
        await store.updateItemStatus(foundItem.id, 'Verification Pending');
      }
    }

    await store.updateMatch(match);

    const attemptsUsed = match.verificationAttempts || 0;
    res.json({
      matchId: match.id,
      questions: match.verificationQuestions,
      attemptsUsed,
      attemptsRemaining: Math.max(0, MAX_VERIFICATION_ATTEMPTS - attemptsUsed),
      maxAttempts: MAX_VERIFICATION_ATTEMPTS,
      escalatedToHelpdesk: Boolean(match.escalatedToHelpdesk),
      status: match.status,
    });
  } catch (e) {
    next(e);
  }
});

router.post('/matches/:matchId/verification/submit', authLimiter, async (req, res, next) => {
  try {
    const match = await store.getMatchById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const lostItem = await store.getItemById(match.lostItemId);
    const foundItem = await store.getItemById(match.foundItemId);
    if (!lostItem || !foundItem) return res.status(404).json({ error: 'Linked items not found.' });

    if (match.status === 'Verified' || match.status === 'Returned') {
      return res.status(400).json({ error: 'Match is already verified.' });
    }

    if ((match.verificationAttempts || 0) >= MAX_VERIFICATION_ATTEMPTS) {
      match.escalatedToHelpdesk = true;
      match.status = 'Escalated to Helpdesk';
      await store.updateMatch(match);
      return res.status(429).json({
        error:
          'Anti-fraud lock active: all 3 verification attempts exhausted. Escalate to Campus Helpdesk with your University ID.',
        attemptsUsed: match.verificationAttempts,
        attemptsRemaining: 0,
        maxAttempts: MAX_VERIFICATION_ATTEMPTS,
        escalatedToHelpdesk: true,
      });
    }

    const { answers } = req.body || {};
    if (!Array.isArray(answers) || answers.length === 0) {
      return res.status(400).json({ error: 'Answers array is required.' });
    }

    const expectedQuestions = Array.isArray(match.verificationQuestions)
      ? match.verificationQuestions
      : [];
    const answersById = new Map(
      answers.slice(0, 5).map((a) => [
        stripHtmlUnsafe(String(a?.id || ''), 20),
        stripHtmlUnsafe(String(a?.answer || ''), 300),
      ])
    );

    const sanitizedAnswers =
      expectedQuestions.length > 0
        ? expectedQuestions.map((q) => ({
            id: q.id,
            answer: answersById.get(q.id) || '',
          }))
        : answers.slice(0, 5).map((a) => ({
            id: stripHtmlUnsafe(String(a?.id || ''), 20),
            answer: stripHtmlUnsafe(String(a?.answer || ''), 300),
          }));

    if (sanitizedAnswers.some((a) => a.answer.trim().length < 2)) {
      return res.status(400).json({
        error: 'Please provide a specific answer (at least 2 characters) for every question.',
      });
    }

    match.verificationAttempts = (match.verificationAttempts || 0) + 1;
    const attemptsRemaining = Math.max(0, MAX_VERIFICATION_ATTEMPTS - match.verificationAttempts);

    const result = await evaluateVerificationAttempt({
      match,
      lostItem,
      foundItem,
      claimantAnswers: sanitizedAnswers,
    });

    match.verificationConfidence = result.confidence;
    await store.insertAgentLog({ ...result.agentLog, itemId: foundItem.id });

    let claimToken = null;
    let handoffDesk = null;
    let handoffSlotIst = null;
    let handoffMethod = null;

    if (result.passed) {
      claimToken = crypto.randomBytes(24).toString('hex');
      match.claimToken = claimToken;
      match.pickupCode = result.pickupCode;
      match.escalatedToHelpdesk = false;
      match.status = 'Verified';
      await store.updateItemStatus(lostItem.id, 'Verified');
      await store.updateItemStatus(foundItem.id, 'Verified');

      const handoff = coordinateCampusHandoff({ foundItem, match, overrideUsed: false });
      match.handoffDesk = handoff.handoffDesk;
      match.handoffSlotIst = handoff.handoffSlotIst;
      handoffDesk = handoff.handoffDesk;
      handoffSlotIst = handoff.handoffSlotIst;
      handoffMethod = handoff.handoffMethod;

      const verifiedTime = formatIst(new Date());
      match.recoveryTimeline = [
        ...(match.recoveryTimeline || []),
        { key: 'clue_verified', label: `Clue Verified (${result.confidence}%)`, atIst: verifiedTime },
        { key: 'ready_for_pickup', label: 'Ready for Pickup', atIst: verifiedTime },
      ];

      await store.insertChatMessage(match.id, {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        senderRole: 'Helpdesk',
        senderLabel: 'Recovery Coordinator',
        text: `Ownership verified! Pickup code ${match.pickupCode} issued. Collection location: ${handoffDesk}.`,
        sentAt: nowIstIso(),
        sentAtIst: verifiedTime,
      });

      await store.insertNotification(handoff.notification);
      await store.insertAgentLog({ ...handoff.agentLog, itemId: foundItem.id });

      if (lostItem.reporterContactPrivate) {
        await sendRecoveryEmail({
          recipientContact: lostItem.reporterContactPrivate,
          subject: `[Lost & Found Detective] Ownership Verified — Pickup Code ${match.pickupCode}`,
          text: `Your ownership verification passed (${result.confidence}%). Pickup Code: ${match.pickupCode}. Collect at: ${handoffDesk} (${handoffSlotIst}).`,
        });
      }
    } else if (attemptsRemaining === 0) {
      match.escalatedToHelpdesk = true;
      match.status = 'Escalated to Helpdesk';
      await store.insertAgentLog({
        agent: 'Ownership Verification Agent',
        action: 'Claim Locked — Escalated to Campus Helpdesk',
        status: 'ESCALATED',
        itemId: foundItem.id,
        details:
          '3 consecutive verification attempts scored below 70%. Locked online claiming and escalated for physical University ID verification.',
      });
      await store.insertNotification(
        createNotification({
          type: 'ESCALATED_TO_HELPDESK',
          title: 'Claim Locked — Escalate to Campus Helpdesk',
          message: `3/3 verification attempts failed for "${foundItem.publicTitle}". Visit Campus Security Helpdesk with physical ID for manual review.`,
          matchId: match.id,
          itemId: foundItem.id,
          severity: 'warning',
        })
      );
    } else {
      await store.insertNotification(
        createNotification({
          type: 'VERIFICATION_FAILED',
          title: 'Verification Attempt Below Confidence Threshold',
          message: `Attempt ${match.verificationAttempts}/${MAX_VERIFICATION_ATTEMPTS} scored ${result.confidence}% (70% required). ${attemptsRemaining} attempt(s) remaining; pickup details remain locked.`,
          matchId: match.id,
          itemId: foundItem.id,
          severity: 'warning',
        })
      );
    }

    await store.updateMatch(match);

    res.json({
      passed: result.passed,
      confidence: result.confidence,
      perQuestion: result.perQuestion,
      evaluator: result.evaluator,
      attemptsUsed: match.verificationAttempts,
      attemptsRemaining,
      maxAttempts: MAX_VERIFICATION_ATTEMPTS,
      escalatedToHelpdesk: Boolean(match.escalatedToHelpdesk),
      claimToken,
      pickupCode: result.passed ? match.pickupCode : null,
      handoffDesk,
      handoffSlotIst,
      handoffMethod,
      finderVerifiedContactAvailable:
        result.passed && Boolean(foundItem.shareVerifiedContact && foundItem.reporterContactPrivate),
      recoveryTimeline: match.recoveryTimeline || [],
    });
  } catch (e) {
    next(e);
  }
});

router.post('/matches/:matchId/reveal-contact', async (req, res, next) => {
  try {
    const match = await store.getMatchById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    if (match.status !== 'Verified' && match.status !== 'Returned') {
      return res.status(403).json({
        error: 'Finder contact details remain locked until ownership verification passes.',
      });
    }

    const tokens = parseClaimTokensHeader(req);
    const staffAuthorized = isValidStaffToken(req.get('x-staff-token'));
    const claimAuthorized = Boolean(match.claimToken) && tokens.has(match.claimToken);

    if (!claimAuthorized && !staffAuthorized) {
      return res.status(403).json({ error: 'Verified claim session required to reveal contact.' });
    }

    const foundItem = await store.getItemById(match.foundItemId);
    if (!foundItem || !foundItem.shareVerifiedContact || !foundItem.reporterContactPrivate) {
      return res.status(404).json({
        error: 'Finder opted to coordinate via Safe Handover Chat / Campus Helpdesk only.',
      });
    }

    await store.insertAgentLog({
      agent: 'Notification & Recovery Coordinator Agent',
      action: 'Verified Owner Revealed Finder Contact',
      status: 'CONTACT_REVEALED',
      itemId: foundItem.id,
      details: `Verified owner (${match.id}) accessed opt-in finder contact for safe handover.`,
    });

    res.json({
      ok: true,
      finderName: foundItem.reporterName,
      finderContact: foundItem.reporterContactPrivate,
    });
  } catch (e) {
    next(e);
  }
});

router.post('/matches/:matchId/chat', async (req, res, next) => {
  try {
    const match = await store.getMatchById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    if (match.status !== 'Verified' && match.status !== 'Returned') {
      return res.status(403).json({
        error: 'Safe Handover Chat unlocks only after ownership verification passes.',
      });
    }

    const tokens = parseClaimTokensHeader(req);
    const staffAuthorized = isValidStaffToken(req.get('x-staff-token'));
    const claimAuthorized = Boolean(match.claimToken) && tokens.has(match.claimToken);

    if (!claimAuthorized && !staffAuthorized) {
      return res.status(403).json({ error: 'Verified claim session required for handover chat.' });
    }

    const { senderRole, text } = req.body || {};
    const cleanText = stripHtmlUnsafe(String(text || ''), 400);
    if (cleanText.length < 2) {
      return res.status(400).json({ error: 'Message must be at least 2 characters.' });
    }

    const allowedRoles = ['Owner', 'Finder', 'Helpdesk'];
    const role = allowedRoles.includes(senderRole) ? senderRole : 'Owner';

    const msg = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      senderRole: role,
      senderLabel:
        role === 'Owner'
          ? 'Verified Owner'
          : role === 'Finder'
            ? 'Campus Finder'
            : 'Campus Helpdesk',
      text: cleanText,
      sentAt: nowIstIso(),
      sentAtIst: formatIst(new Date()),
    };

    await store.insertChatMessage(match.id, msg);
    const updatedMatch = await store.getMatchById(match.id);
    res.status(201).json({ ok: true, message: msg, chatMessages: updatedMatch.chatMessages });
  } catch (e) {
    next(e);
  }
});

router.post('/staff/unlock', authLimiter, async (req, res, next) => {
  try {
    if (!CONFIG.staffOverridePin) {
      return res.status(503).json({
        error:
          'Staff / Helpdesk Mode is disabled because STAFF_OVERRIDE_PIN is not configured.',
      });
    }

    const { pin } = req.body || {};
    const trimmedPin = String(pin || '').trim();
    if (!timingSafeMatch(trimmedPin, CONFIG.staffOverridePin)) {
      await store.insertAgentLog({
        agent: 'Ownership Verification Agent',
        action: 'Rejected Invalid Staff / Helpdesk PIN',
        status: 'STAFF_AUTH_DENIED',
        itemId: null,
        details: 'Failed attempt to unlock Campus Staff / Helpdesk Mode.',
      });
      return res.status(403).json({ error: 'Invalid Staff / Helpdesk PIN.' });
    }

    const staffToken = crypto.randomBytes(24).toString('hex');
    staffSessions.set(staffToken, Date.now() + STAFF_SESSION_TTL_MS);

    await store.insertAgentLog({
      agent: 'Notification & Recovery Coordinator Agent',
      action: 'Staff / Helpdesk Mode Unlocked',
      status: 'STAFF_SESSION_ACTIVE',
      itemId: null,
      details: 'Authorized Campus Helpdesk session started for physical-ID overrides.',
    });

    res.json({ ok: true, staffToken, expiresInMinutes: 120 });
  } catch (e) {
    next(e);
  }
});

router.post('/staff/lock', (req, res) => {
  const token = req.get('x-staff-token');
  if (token) staffSessions.delete(token.trim());
  res.json({ ok: true });
});

router.get('/staff/overview', requireStaffAuth, async (_req, res, next) => {
  try {
    const [items, matches] = await Promise.all([store.listItems(), store.listMatches()]);
    const itemsById = Object.fromEntries(items.map((i) => [i.id, i]));
    const publicMatches = matches.map((m) => toPublicMatch(m, itemsById, new Set(), true));
    const publicItems = items.map(toPublicItem);

    res.json({
      escalatedClaims: publicMatches.filter((m) => m.escalatedToHelpdesk && !m.isVerified),
      awaitingPickup: publicMatches.filter((m) => m.isVerified && !m.isReturned),
      activeFoundItems: publicItems.filter(
        (i) => i.type === 'found' && i.status !== 'Returned' && !i.isArchived
      ),
      stats: {
        totalItems: publicItems.length,
        escalatedCount: publicMatches.filter((m) => m.escalatedToHelpdesk && !m.isVerified).length,
        awaitingPickupCount: publicMatches.filter((m) => m.isVerified && !m.isReturned).length,
        returnedCount: publicMatches.filter((m) => m.isReturned).length,
      },
    });
  } catch (e) {
    next(e);
  }
});

router.post('/staff/dropoff', requireStaffAuth, async (req, res, next) => {
  try {
    const { itemId, deskName } = req.body || {};
    const item = await store.getItemById(String(itemId || ''));
    if (!item || item.type !== 'found') {
      return res.status(404).json({ error: 'Found item not found.' });
    }

    const desk =
      CAMPUS_DROP_DESKS.find((d) => d.name === deskName) || CAMPUS_DROP_DESKS[0];
    await store.updateItemDepositDesk(item.id, 'desk', desk.name);

    const matches = await store.listMatches();
    for (const m of matches) {
      if (m.foundItemId === item.id && m.status === 'Verified') {
        m.handoffDesk = `${desk.name} — ${CONFIG.campusName}`;
        m.handoffSlotIst = desk.hours;
        await store.updateMatch(m);
      }
    }

    await store.insertAgentLog({
      agent: 'Notification & Recovery Coordinator Agent',
      action: 'Staff Logged Physical Desk Drop-off',
      status: 'DESK_CUSTODY',
      itemId: item.id,
      details: `Helpdesk officer logged "${item.publicTitle}" into custody at ${desk.name}.`,
    });

    res.json({ ok: true, desk: desk.name, hours: desk.hours });
  } catch (e) {
    next(e);
  }
});

router.get('/staff/export-csv', requireStaffAuth, async (_req, res, next) => {
  try {
    const [items, matches] = await Promise.all([store.listItems(), store.listMatches()]);
    const csv = buildSanitizedCustodyCsv({ items, matches });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="aurora-custody-report.csv"');
    res.send(csv);
  } catch (e) {
    next(e);
  }
});

router.post('/matches/:matchId/helpdesk-override', authLimiter, async (req, res, next) => {
  try {
    if (!CONFIG.staffOverridePin) {
      return res.status(503).json({
        error:
          'Helpdesk override is disabled because STAFF_OVERRIDE_PIN is not configured.',
      });
    }

    const staffToken = req.get('x-staff-token');
    const { overrideCode, officerNote } = req.body || {};
    const authorizedViaToken = isValidStaffToken(staffToken);
    const authorizedViaPin = timingSafeMatch(overrideCode, CONFIG.staffOverridePin);

    if (!authorizedViaToken && !authorizedViaPin) {
      await store.insertAgentLog({
        agent: 'Ownership Verification Agent',
        action: 'Rejected Unauthorized Helpdesk Override',
        status: 'OVERRIDE_DENIED',
        itemId: null,
        details: 'Helpdesk override requires an active Staff Mode session or valid STAFF_OVERRIDE_PIN.',
      });
      return res.status(403).json({ error: 'Unauthorized: unlock Staff / Helpdesk Mode first.' });
    }

    const match = await store.getMatchById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const lostItem = await store.getItemById(match.lostItemId);
    const foundItem = await store.getItemById(match.foundItemId);
    if (!lostItem || !foundItem) return res.status(404).json({ error: 'Linked items not found.' });

    const claimToken = crypto.randomBytes(24).toString('hex');
    match.claimToken = claimToken;
    match.pickupCode = `AUR-${crypto.randomInt(100000, 999999)}`;
    match.verificationConfidence = 100;
    match.escalatedToHelpdesk = false;
    match.status = 'Verified';
    await store.updateItemStatus(lostItem.id, 'Verified');
    await store.updateItemStatus(foundItem.id, 'Verified');

    const handoff = coordinateCampusHandoff({ foundItem, match, overrideUsed: true });
    match.handoffDesk = handoff.handoffDesk;
    match.handoffSlotIst = handoff.handoffSlotIst;

    const verifiedTime = formatIst(new Date());
    match.recoveryTimeline = [
      ...(match.recoveryTimeline || []),
      { key: 'clue_verified', label: 'Helpdesk ID Verified (100%)', atIst: verifiedTime },
      { key: 'ready_for_pickup', label: 'Ready for Pickup', atIst: verifiedTime },
    ];

    await store.updateMatch(match);

    await store.insertAgentLog({
      agent: 'Ownership Verification Agent',
      action: 'Campus Helpdesk Physical-ID Override Approved',
      status: 'VERIFIED',
      itemId: foundItem.id,
      details: `Helpdesk officer verified physical ID (${sanitizeText(
        String(officerNote || 'Manual campus desk check'),
        120
      )}).`,
    });
    await store.insertNotification(handoff.notification);
    await store.insertAgentLog({ ...handoff.agentLog, itemId: foundItem.id });

    res.json({
      ok: true,
      claimToken,
      pickupCode: match.pickupCode,
      handoffDesk: match.handoffDesk,
      handoffSlotIst: match.handoffSlotIst,
      handoffMethod: handoff.handoffMethod,
      finderVerifiedContactAvailable: Boolean(
        foundItem.shareVerifiedContact && foundItem.reporterContactPrivate
      ),
    });
  } catch (e) {
    next(e);
  }
});

router.post('/matches/:matchId/return', authLimiter, async (req, res, next) => {
  try {
    const match = await store.getMatchById(req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    if (match.status !== 'Verified') {
      return res.status(403).json({
        error:
          'Anti-fraud guardrail: Item must pass Ownership Verification before marking as Returned.',
      });
    }

    const { pickupCode, claimToken, confirmedBy } = req.body || {};
    const tokens = parseClaimTokensHeader(req);
    if (claimToken) tokens.add(String(claimToken).trim());

    const tokenAuthorized = Boolean(match.claimToken) && tokens.has(match.claimToken);
    const staffAuthorized = isValidStaffToken(req.get('x-staff-token'));
    const finderConfirmMode = confirmedBy === 'Finder';

    if (!tokenAuthorized && !staffAuthorized && !finderConfirmMode) {
      return res.status(403).json({
        error: 'Verified claim token, Staff Mode, or Finder Handover confirmation is required.',
      });
    }

    if ((match.returnCodeAttempts || 0) >= MAX_RETURN_CODE_ATTEMPTS) {
      return res.status(429).json({
        error: 'Too many invalid pickup code attempts. Visit Campus Security Helpdesk.',
      });
    }

    if (!normalizePickupCodeInput(pickupCode, match.pickupCode)) {
      match.returnCodeAttempts = (match.returnCodeAttempts || 0) + 1;
      await store.updateMatch(match);
      return res.status(400).json({ error: 'Pickup code does not match verified handoff record.' });
    }

    const lostItem = await store.getItemById(match.lostItemId);
    const foundItem = await store.getItemById(match.foundItemId);
    if (!lostItem || !foundItem) return res.status(404).json({ error: 'Linked items not found.' });

    match.status = 'Returned';
    await store.updateItemStatus(lostItem.id, 'Returned');
    await store.updateItemStatus(foundItem.id, 'Returned');

    const roleLabel = staffAuthorized
      ? 'Helpdesk Officer'
      : finderConfirmMode
        ? 'Finder'
        : 'Owner';

    const { returnedAtIst, notification, agentLog } = completeItemReturn({
      match,
      lostItem,
      foundItem,
      confirmedBy: roleLabel,
    });

    match.recoveryTimeline = [
      ...(match.recoveryTimeline || []),
      { key: 'returned', label: `Returned (${roleLabel} confirmed)`, atIst: returnedAtIst },
    ];

    await store.updateMatch(match);
    await store.insertNotification(notification);
    await store.insertAgentLog({ ...agentLog, itemId: foundItem.id });

    res.json({ ok: true, status: 'Returned', returnedAtIst, recoveryTimeline: match.recoveryTimeline });
  } catch (e) {
    next(e);
  }
});

router.post('/items/:itemId/deposit-desk', async (req, res, next) => {
  try {
    const item = await store.getItemById(req.params.itemId);
    if (!item || item.type !== 'found') {
      return res.status(404).json({ error: 'Found item not found.' });
    }

    const mainDesk = CAMPUS_DROP_DESKS[0];
    await store.updateItemDepositDesk(item.id, 'desk', mainDesk.name);

    const matches = await store.listMatches();
    for (const m of matches) {
      if (m.foundItemId === item.id && m.status === 'Verified') {
        m.handoffDesk = `${mainDesk.name} — ${CONFIG.campusName}`;
        m.handoffSlotIst = mainDesk.hours;
        await store.updateMatch(m);
      }
    }

    await store.insertAgentLog({
      agent: 'Notification & Recovery Coordinator Agent',
      action: 'Deposited Unclaimed Item at Main Security Desk',
      status: 'DEPOSITED_AT_DESK',
      itemId: item.id,
      details: `Finder deposited "${item.publicTitle}" at ${mainDesk.name} after 48h reminder.`,
    });
    await store.insertNotification(
      createNotification({
        type: 'DESK_DEPOSIT',
        title: 'Item Deposited at Main Security Desk',
        message: `"${item.publicTitle}" has been deposited at ${mainDesk.name} for safe campus custody.`,
        itemId: item.id,
        severity: 'info',
      })
    );

    res.json({ ok: true, handoverMethod: 'desk', desk: mainDesk.name });
  } catch (e) {
    next(e);
  }
});

router.post('/notifications/read-all', async (_req, res, next) => {
  try {
    await store.markAllNotificationsRead();
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

export default router;
