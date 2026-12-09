import { ZONE_MAP } from '../config.js';
import { evaluateTemporalPlausibility } from '../utils/timeIst.js';

const SYNONYMS = {
  earbuds: ['airpods', 'tws', 'earphones', 'pods', 'buds'],
  airpods: ['earbuds', 'tws', 'earphones', 'pods'],
  laptop: ['macbook', 'notebook', 'ultrabook', 'pc'],
  macbook: ['laptop', 'apple'],
  phone: ['smartphone', 'mobile', 'iphone', 'android'],
  smartphone: ['phone', 'mobile', 'iphone'],
  wallet: ['purse', 'cardholder', 'pouch'],
  spectacles: ['glasses', 'specs', 'eyewear', 'frames'],
  glasses: ['spectacles', 'specs', 'eyewear'],
  bottle: ['flask', 'thermos', 'sipper'],
  id: ['card', 'identity', 'aadhaar', 'student', 'roll'],
  book: ['textbook', 'notebook', 'manual', 'register'],
};

function expandTokens(tokens) {
  const expanded = new Set(tokens);
  for (const t of tokens) {
    if (SYNONYMS[t]) {
      for (const s of SYNONYMS[t]) expanded.add(s);
    }
  }
  return expanded;
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== vecB.length || vecA.length === 0) {
    return null;
  }
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
    magA += vecA[i] * vecA[i];
    magB += vecB[i] * vecB[i];
  }
  if (magA === 0 || magB === 0) return null;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function computeVisualAttributeScore(itemA, itemB) {
  let score = 0;
  const reasons = [];

  if (itemA.category === itemB.category) {
    score += 0.45;
    reasons.push(`Exact category match (${itemA.category})`);
  } else {
    return { score: 0.05, reasons: ['Different item categories'] };
  }

  const attrA = itemA.attributes || {};
  const attrB = itemB.attributes || {};

  // Brand overlap
  if (
    attrA.brand &&
    attrB.brand &&
    attrA.brand !== 'Unbranded / Not Specified' &&
    attrB.brand !== 'Unbranded / Not Specified'
  ) {
    if (attrA.brand.toLowerCase() === attrB.brand.toLowerCase()) {
      score += 0.22;
      reasons.push(`Matching brand (${attrA.brand})`);
    }
  } else {
    score += 0.08;
  }

  // Color overlap
  if (
    attrA.primaryColor &&
    attrB.primaryColor &&
    attrA.primaryColor !== 'Unspecified' &&
    attrB.primaryColor !== 'Unspecified'
  ) {
    if (attrA.primaryColor.toLowerCase() === attrB.primaryColor.toLowerCase()) {
      score += 0.2;
      reasons.push(`Matching primary color (${attrA.primaryColor})`);
    } else if (
      attrA.primaryColor.toLowerCase().includes(attrB.primaryColor.toLowerCase()) ||
      attrB.primaryColor.toLowerCase().includes(attrA.primaryColor.toLowerCase())
    ) {
      score += 0.14;
      reasons.push(`Similar color tone (${attrA.primaryColor} / ${attrB.primaryColor})`);
    }
  } else {
    score += 0.07;
  }

  // Material overlap
  if (attrA.material && attrB.material && attrA.material.toLowerCase() === attrB.material.toLowerCase()) {
    score += 0.08;
  }

  // Image byte-signature similarity if both have uploaded images
  const imgSim = cosineSimilarity(itemA.imageColorSignature, itemB.imageColorSignature);
  if (imgSim !== null) {
    if (imgSim >= 0.85) {
      score += 0.12;
      reasons.push(`High visual signature correlation (${Math.round(imgSim * 100)}%)`);
    } else if (imgSim >= 0.65) {
      score += 0.06;
    }
  }

  return { score: Math.min(1, score), reasons };
}

function computeTextSemanticScore(itemA, itemB) {
  const tokensA = expandTokens([
    ...tokenize(itemA.publicTitle),
    ...tokenize(itemA.publicDescription),
    ...(itemA.attributes?.keywords || []),
  ]);
  const tokensB = expandTokens([
    ...tokenize(itemB.publicTitle),
    ...tokenize(itemB.publicDescription),
    ...(itemB.attributes?.keywords || []),
  ]);

  if (tokensA.size === 0 || tokensB.size === 0) {
    return { score: 0.1, sharedTerms: [] };
  }

  const shared = [];
  for (const t of tokensA) {
    if (tokensB.has(t)) shared.push(t);
  }

  const unionSize = new Set([...tokensA, ...tokensB]).size;
  const jaccard = shared.length / Math.max(1, unionSize);
  // Boost gently because short campus reports have limited words
  const score = Math.min(1, jaccard * 2.4 + (shared.length >= 3 ? 0.2 : 0));

  return { score, sharedTerms: shared.slice(0, 6) };
}

function computeSpatialProximity(locA, locB) {
  if (locA === locB) {
    return {
      score: 1.0,
      distanceMeters: 0,
      note: `Same campus zone (${locA})`,
    };
  }

  const zoneA = ZONE_MAP[locA];
  const zoneB = ZONE_MAP[locB];
  if (!zoneA || !zoneB) {
    return { score: 0.45, distanceMeters: null, note: 'Cross-campus locations' };
  }

  const dist = Math.round(Math.hypot(zoneA.x - zoneB.x, zoneA.y - zoneB.y));
  // Campus spans ~450m max; closer zones get higher score
  const score = Math.max(0.15, Math.min(0.95, 1 - dist / 420));
  const walkMins = Math.max(1, Math.round(dist / 70));

  return {
    score,
    distanceMeters: dist,
    note: `${zoneA.shortName} ↔ ${zoneB.shortName} (~${dist}m, ~${walkMins} min walk)`,
  };
}

/**
 * Evaluates all Lost <-> Found candidate pairs and returns ranked matches >= minScore.
 */
export function runMatchmakerAgent({ targetItem, allItems, existingMatches = [], minScore = 45 }) {
  const oppositeType = targetItem.type === 'lost' ? 'found' : 'lost';
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const candidates = allItems.filter(
    (item) =>
      item.id !== targetItem.id &&
      item.type === oppositeType &&
      item.status !== 'Returned' &&
      nowMs - new Date(item.createdAt).getTime() < thirtyDaysMs
  );

  const generatedMatches = [];

  for (const candidate of candidates) {
    const lostItem = targetItem.type === 'lost' ? targetItem : candidate;
    const foundItem = targetItem.type === 'found' ? targetItem : candidate;

    // Skip cross-category matches to avoid noise
    if (lostItem.category !== foundItem.category) continue;

    const visual = computeVisualAttributeScore(lostItem, foundItem);
    const semantic = computeTextSemanticScore(lostItem, foundItem);
    const spatial = computeSpatialProximity(lostItem.location, foundItem.location);
    const temporal = evaluateTemporalPlausibility(lostItem.occurredAt, foundItem.occurredAt);

    const weightedScore =
      visual.score * 0.35 +
      semantic.score * 0.3 +
      spatial.score * 0.2 +
      temporal.score * 0.15;

    const overallScore = Math.round(weightedScore * 100);
    if (overallScore < minScore) continue;

    const matchReasons = [
      ...visual.reasons,
      semantic.sharedTerms.length > 0
        ? `Keyword overlap: ${semantic.sharedTerms.join(', ')}`
        : 'Category & contextual alignment',
      spatial.note,
      temporal.note,
    ];

    const existing = existingMatches.find(
      (m) => m.lostItemId === lostItem.id && m.foundItemId === foundItem.id
    );

    generatedMatches.push({
      id: existing?.id || `match-${lostItem.id}-${foundItem.id}`,
      lostItemId: lostItem.id,
      foundItemId: foundItem.id,
      overallScore,
      scoreBreakdown: {
        visualAttribute: Math.round(visual.score * 100),
        textSemantic: Math.round(semantic.score * 100),
        spatialProximity: Math.round(spatial.score * 100),
        temporalPlausibility: Math.round(temporal.score * 100),
      },
      matchReasons,
      status: existing?.status || 'Potential Match',
      verificationQuestions: existing?.verificationQuestions || null,
      verificationAttempts: existing?.verificationAttempts || 0,
      verificationConfidence: existing?.verificationConfidence ?? null,
      pickupCode: existing?.pickupCode || null,
      handoffDesk: existing?.handoffDesk || null,
      handoffSlotIst: existing?.handoffSlotIst || null,
    });
  }

  generatedMatches.sort((a, b) => b.overallScore - a.overallScore);

  const top = generatedMatches[0];
  const agentLog = {
    agent: 'Matchmaker & Spatio-Temporal Agent',
    action: `Evaluated ${candidates.length} ${oppositeType.toUpperCase()} candidate(s)`,
    status: generatedMatches.length > 0 ? 'MATCHES_FOUND' : 'NO_STRONG_MATCH',
    details: top
      ? `Found ${generatedMatches.length} candidate match(es). Top match score: ${top.overallScore}% (${top.scoreBreakdown.spatialProximity}% spatial, ${top.scoreBreakdown.temporalPlausibility}% temporal).`
      : `Scanned ${candidates.length} items across Aurora campus zones; no match exceeded ${minScore}% threshold yet.`,
  };

  return { matches: generatedMatches, agentLog };
}
