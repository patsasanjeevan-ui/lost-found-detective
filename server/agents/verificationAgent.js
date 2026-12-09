import crypto from 'node:crypto';
import { callGeminiJson, isLlmConfigured } from '../services/llmClient.js';
import { sanitizeText } from '../utils/sanitize.js';

const CLUE_FACET_TEMPLATES = [
  {
    id: 'marking',
    regex: /\b(sticker|spider|logo|scratch|dent|crack|engraving|initial|initials|stamp|mark|scuff|emblem|badge)\b/i,
    prompt: 'Describe any sticker, engraving, initials, scratch, or visible marking on the item (and where it is placed).',
    hint: 'Be specific about the design, text, or side/corner.',
  },
  {
    id: 'contents',
    regex: /\b(inside|slip|card|metro|hdfc|sbi|icici|cash|rupee|₹|note|notes|coin|bookmark|page|chapter|pocket|cloth|shuttle|mavis|dongle|pen|receipt|photo|sheet)\b/i,
    prompt: 'What specific paper, card, cash denomination, bookmark, or extra object is tucked inside or attached to it?',
    hint: 'Mention exact contents, bank/card name, note type, or page/chapter.',
  },
  {
    id: 'device',
    regex: /\b(wallpaper|lock|bluetooth|pairing|device name|serial|led|port|usb|tip|silicone|screen|theme)\b/i,
    prompt: 'What lock-screen wallpaper, Bluetooth device name, or port/accessory detail uniquely identifies this device?',
    hint: 'Mention the screen image, Bluetooth name, or connector/tip detail.',
  },
  {
    id: 'id_details',
    regex: /\b(roll|last 4|digits|aadhaar|pan|b\.tech|cse|ece|dob|birth|month|batch|lanyard|sleeve|holder|collar)\b/i,
    prompt: 'What specific ID digits (last 4), department/batch, or lanyard/sleeve/collar detail identifies this item?',
    hint: 'Do not share passwords—only the last 4 digits, department, or holder detail.',
  },
  {
    id: 'material_color_detail',
    regex: /\b(ink|lining|zip|zipper|ribbon|tag|frame|lens|blue-cut|green|blue|red|yellow|orange|black)\b/i,
    prompt: 'Mention one hidden color or interior detail (e.g., ink color, inner lining, zip/tag color, or lens/frame type).',
    hint: 'An interior or subtle detail not obvious from a quick glance.',
  },
];

function getCategoryBaselineQuestions(category) {
  switch (category) {
    case 'Identification Cards':
      return [
        {
          id: 'base_1',
          prompt: 'What are the exact last 4 digits of the ID or Roll number on the card?',
          hint: 'Used strictly for private ownership check.',
        },
        {
          id: 'base_2',
          prompt: 'Which department, batch year, or birth month appears on the card?',
          hint: 'Example: B.Tech CSE 2024 or August',
        },
        {
          id: 'base_3',
          prompt: 'Describe the lanyard, sleeve, or any mark on the back of the cardholder.',
          hint: 'Color, text, or sticker detail.',
        },
      ];
    case 'Electronic Devices':
      return [
        {
          id: 'base_1',
          prompt: 'Describe the lock-screen wallpaper or Bluetooth pairing name of the device.',
          hint: 'For earbuds/accessories, provide the Bluetooth name or paired device detail.',
        },
        {
          id: 'base_2',
          prompt: 'What sticker, scratch, dent, or port defect uniquely marks this item?',
          hint: 'Mention exact placement if applicable.',
        },
        {
          id: 'base_3',
          prompt: 'Describe any attached cable, ear tip, dongle, or protective case detail.',
          hint: 'Color, wattage, or custom mark.',
        },
      ];
    case 'Wallets':
      return [
        {
          id: 'base_1',
          prompt: 'Name at least two specific cards, passes, or slips kept inside the wallet.',
          hint: 'Example: bank name, metro pass, or library slip.',
        },
        {
          id: 'base_2',
          prompt: 'Approximately how much cash (₹) and which note denominations were inside?',
          hint: 'Example: ₹700 (one 500 + two 100 notes).',
        },
        {
          id: 'base_3',
          prompt: 'Describe an inner pocket, lining color, or zipper detail.',
          hint: 'Detail visible only when opened.',
        },
      ];
    case 'Books':
      return [
        {
          id: 'base_1',
          prompt: 'What name, initials, or ink color appears on the inside cover or first page?',
          hint: 'Exact handwritten inscription.',
        },
        {
          id: 'base_2',
          prompt: 'Which chapter, page, or bookmark/sticky note is tucked inside?',
          hint: 'Bookmark color or topic name.',
        },
        {
          id: 'base_3',
          prompt: 'Describe any highlighter color or loose notes placed between pages.',
          hint: 'Annotation clue.',
        },
      ];
    default:
      return [
        {
          id: 'base_1',
          prompt: 'Describe any sticker, initials, dent, or hidden mark on the item.',
          hint: 'Placement and text/design.',
        },
        {
          id: 'base_2',
          prompt: 'What specific object, pouch, or extra item was inside or attached with it?',
          hint: 'Secondary item or container detail.',
        },
        {
          id: 'base_3',
          prompt: 'Mention a non-public interior or wear detail only the owner would know.',
          hint: 'Color, stain, scuff, or modification.',
        },
      ];
  }
}

/**
 * Generates 2-3 targeted, non-leaking verification questions anchored directly to the finder's
 * Private Clue (and hidden item details).
 */
export async function generateVerificationQuestions({ lostItem, foundItem }) {
  const category = foundItem.category || lostItem.category;
  const finderClue = (foundItem.secretCluesPrivate || '').trim();
  const ownerClue = (lostItem.secretCluesPrivate || '').trim();
  const hiddenMarks = (foundItem.attributes?.distinguishingMarks || []).join(', ');

  // 1. Optional Gemini dynamic question crafting directly from finder's private clue
  if (isLlmConfigured() && finderClue) {
    const prompt = `You are the Ownership Verification Agent for a university Lost & Found system.
Generate 3 concise, targeted verification questions based DIRECTLY on the Finder's Private Clue below so only the real owner can answer them.
CRITICAL SECURITY RULE: NEVER leak, quote, or hint at any answer words, numbers, brands, or characters from the Private Clue inside the questions or hints.
Return ONLY valid JSON:
{
  "questions": [
    {"id": "q1", "prompt": "...", "hint": "..."},
    {"id": "q2", "prompt": "...", "hint": "..."},
    {"id": "q3", "prompt": "...", "hint": "..."}
  ]
}
Item Category: ${category}
Public Title: ${foundItem.publicTitle}
Finder's Private Clue (KEEP SECRET): ${finderClue}
Hidden Marks: ${hiddenMarks}`;

    const llmRes = await callGeminiJson({ prompt });
    if (llmRes.ok && Array.isArray(llmRes.data?.questions) && llmRes.data.questions.length >= 2) {
      const cleanedQuestions = llmRes.data.questions.slice(0, 3).map((q, idx) => ({
        id: `q${idx + 1}`,
        prompt: sanitizeText(String(q.prompt || ''), 220),
        hint: sanitizeText(String(q.hint || 'Answer based on your personal knowledge of the item.'), 140),
      }));
      return {
        questions: cleanedQuestions,
        derivedFromFinderClue: true,
        agentLog: {
          agent: 'Ownership Verification Agent',
          action: `Generated ${cleanedQuestions.length} Clue-Anchored Questions (${category})`,
          status: 'QUESTIONS_READY',
          details:
            'External AI Verification Agent derived targeted non-leaking questions from the finder’s vaulted Private Clue.',
        },
      };
    }
  }

  // 2. Deterministic Private-Clue Facet Extractor
  const questions = [];
  const clueCorpus = `${finderClue} ${hiddenMarks}`.trim();

  for (const facet of CLUE_FACET_TEMPLATES) {
    if (facet.regex.test(clueCorpus)) {
      questions.push({
        id: `q${questions.length + 1}`,
        prompt: facet.prompt,
        hint: facet.hint,
      });
    }
    if (questions.length >= 3) break;
  }

  // Top up to 3 questions using category baselines if fewer facets matched
  if (questions.length < 3) {
    const baselines = getCategoryBaselineQuestions(category);
    for (const b of baselines) {
      if (questions.length >= 3) break;
      const alreadySimilar = questions.some(
        (q) => q.prompt.slice(0, 22).toLowerCase() === b.prompt.slice(0, 22).toLowerCase()
      );
      if (!alreadySimilar) {
        questions.push({
          id: `q${questions.length + 1}`,
          prompt: b.prompt,
          hint: b.hint,
        });
      }
    }
  }

  const agentLog = {
    agent: 'Ownership Verification Agent',
    action: `Generated ${questions.length} Clue-Anchored Questions (${category})`,
    status: 'QUESTIONS_READY',
    details: `Crafted ${questions.length} non-leaking questions derived from ${
      finderClue ? "the finder's vaulted Private Clue" : ownerClue ? 'owner clue baseline' : 'category baseline'
    }.`,
  };

  return { questions, derivedFromFinderClue: Boolean(finderClue), agentLog };
}

const ANSWER_SYNONYMS = {
  spiderman: ['spider', 'spidey'],
  'spider-man': ['spider', 'spiderman'],
  library: ['lib'],
  chapter: ['ch', 'chap'],
  page: ['pg'],
  rupees: ['rs', 'inr', '₹'],
  rs: ['rupees', 'inr', '₹'],
  notebook: ['notes', 'register'],
  earbuds: ['airpods', 'buds', 'pods'],
  lanyard: ['strap', 'ribbon', 'tag'],
  usb: ['usbc', 'typec', 'type-c', 'charging'],
};

function normalizeWord(w) {
  return w.replace(/[-_]/g, '').toLowerCase();
}

function tokenizeAnswer(str) {
  const raw = String(str || '')
    .toLowerCase()
    .replace(/₹/g, ' rupees ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const expanded = [];
  for (const token of raw) {
    const clean = normalizeWord(token);
    if (clean.length >= 2) expanded.push(clean);
    if (ANSWER_SYNONYMS[token]) {
      for (const s of ANSWER_SYNONYMS[token]) expanded.push(normalizeWord(s));
    }
    if (ANSWER_SYNONYMS[clean]) {
      for (const s of ANSWER_SYNONYMS[clean]) expanded.push(normalizeWord(s));
    }
  }
  return Array.from(new Set(expanded));
}

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function evaluateDeterministicAnswers(claimantAnswers, finderCorpus, combinedCorpus) {
  const finderTokens = tokenizeAnswer(finderCorpus);
  const allTokens = tokenizeAnswer(combinedCorpus);
  const refSet = new Set(allTokens);
  const finderSet = new Set(finderTokens);
  const refNumbers = new Set((combinedCorpus.match(/\d{2,}/g) || []).map((n) => n.trim()));

  const stopWords = new Set(['the', 'and', 'with', 'inside', 'there', 'near', 'back', 'side', 'have', 'was', 'has']);
  let totalScore = 0;
  const perQuestion = [];

  for (const ans of claimantAnswers) {
    const cleanAns = sanitizeText(ans.answer || '', 300);
    const ansTokens = tokenizeAnswer(cleanAns).filter((t) => !stopWords.has(t));
    const ansNumbers = cleanAns.match(/\d{2,}/g) || [];

    if (ansTokens.length === 0 && ansNumbers.length === 0) {
      perQuestion.push({ id: ans.id, score: 0, verdict: 'No specific clue provided' });
      continue;
    }

    let tokenHits = 0;
    for (const t of ansTokens) {
      if (finderSet.has(t)) {
        tokenHits += 1.15; // Strong boost when matching finder's private clue directly
      } else if (refSet.has(t)) {
        tokenHits += 0.9;
      } else if (
        t.length >= 4 &&
        allTokens.some((rt) => rt.includes(t) || t.includes(rt) || (t.length >= 5 && levenshtein(t, rt) <= 2))
      ) {
        tokenHits += 0.75; // Tolerate minor spelling or phrasing variation
      }
    }

    let numBonus = 0;
    for (const n of ansNumbers) {
      if (refNumbers.has(n)) numBonus += 0.45;
    }

    const denom = Math.max(1, Math.min(ansTokens.length || 1, 3));
    const ratio = tokenHits / denom;
    const qScore = Math.min(100, Math.round((ratio * 0.78 + numBonus) * 100));

    perQuestion.push({
      id: ans.id,
      score: qScore,
      verdict:
        qScore >= 70
          ? 'Matches finder private clue'
          : qScore >= 40
            ? 'Partial match'
            : 'Does not match vaulted private clue',
    });

    totalScore += qScore;
  }

  const confidence = Math.round(totalScore / Math.max(1, claimantAnswers.length));
  return { confidence, perQuestion, evaluator: 'Rule-Based Clue Matcher' };
}

/**
 * Evaluates claimant answers against the finder's vaulted Private Clue + item metadata.
 */
export async function evaluateVerificationAttempt({
  match,
  lostItem,
  foundItem,
  claimantAnswers,
}) {
  const finderCorpus = [
    foundItem.secretCluesPrivate,
    ...(foundItem.attributes?.distinguishingMarks || []),
  ]
    .filter(Boolean)
    .join(' | ');

  // Use vaulted private clues primarily; only fall back to public metadata if no private clues exist
  const hasPrivateClues = Boolean(
    (foundItem.secretCluesPrivate || '').trim() || (lostItem.secretCluesPrivate || '').trim()
  );

  const combinedCorpus = hasPrivateClues
    ? [finderCorpus, lostItem.secretCluesPrivate].filter(Boolean).join(' | ')
    : [
        foundItem.publicTitle,
        foundItem.publicDescription,
        foundItem.attributes?.brand,
        foundItem.attributes?.primaryColor,
      ]
        .filter(Boolean)
        .join(' | ');

  let evaluation = evaluateDeterministicAnswers(claimantAnswers, finderCorpus || combinedCorpus, combinedCorpus);

  if (isLlmConfigured()) {
    const prompt = `You are the Ownership Verification Agent for a campus Lost & Found system.
Compare the claimant's answers against the Finder's Private Clue and item reference below.
Accept minor phrasing or spelling differences if the core factual clue matches.
Do NOT reveal ground-truth answers in your feedback.
Return ONLY valid JSON:
{
  "confidence": 0-100 integer,
  "perQuestion": [{"id": "q1", "score": 0-100, "verdict": "short non-leaking verdict"}],
  "summary": "1-sentence non-leaking verification reasoning"
}
Finder's Private Clue & Reference: ${combinedCorpus}
Questions & Claimant Answers: ${JSON.stringify(
      claimantAnswers.map((a) => ({
        id: a.id,
        question: (match.verificationQuestions || []).find((q) => q.id === a.id)?.prompt || a.id,
        answer: a.answer,
      }))
    )}`;

    const llmRes = await callGeminiJson({ prompt });
    if (llmRes.ok && typeof llmRes.data?.confidence === 'number') {
      evaluation = {
        confidence: Math.max(0, Math.min(100, Math.round(llmRes.data.confidence))),
        perQuestion: Array.isArray(llmRes.data.perQuestion)
          ? llmRes.data.perQuestion.map((pq) => ({
              id: sanitizeText(String(pq.id || ''), 20),
              score: Math.max(0, Math.min(100, Math.round(Number(pq.score) || 0))),
              verdict: sanitizeText(String(pq.verdict || ''), 140),
            }))
          : evaluation.perQuestion,
        evaluator: 'AI Semantic Ownership Verifier',
      };
    }
  }

  const passed = evaluation.confidence >= 70;
  // Clean 6-digit handover / pickup code (e.g., AUR-482917)
  const pickupCode = passed ? `AUR-${crypto.randomInt(100000, 999999)}` : null;

  const agentLog = {
    agent: 'Ownership Verification Agent',
    action: passed ? 'Private Clue Verified — Pickup Unlocked' : 'Verification Below 70% Threshold',
    status: passed ? 'VERIFIED' : 'VERIFICATION_FAILED',
    details: `Score: ${evaluation.confidence}% (${evaluation.evaluator}). ${
      passed
        ? `Issued 6-digit pickup code ${pickupCode} and unlocked recovery pass.`
        : 'Did not meet 70% threshold; pickup location & finder contact remain locked.'
    }`,
  };

  return {
    passed,
    confidence: evaluation.confidence,
    perQuestion: evaluation.perQuestion,
    evaluator: evaluation.evaluator,
    pickupCode,
    agentLog,
  };
}
