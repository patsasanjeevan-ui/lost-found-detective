import { CATEGORIES } from '../config.js';
import { callGeminiJson } from '../services/llmClient.js';
import { checkTextSafety, maskSensitivePii, stripHtmlUnsafe } from '../utils/sanitize.js';

const KNOWN_BRANDS = [
  'apple', 'macbook', 'iphone', 'airpods', 'dell', 'hp', 'lenovo', 'asus', 'acer',
  'samsung', 'oneplus', 'realme', 'xiaomi', 'redmi', 'boat', 'noise', 'jbl', 'sony',
  'casio', 'titan', 'fastrack', 'fossil', 'wildcraft', 'skybags', 'american tourister',
  'milton', 'cello', 'borosil', 'yonex', 'cosco', 'classmate', 'pearson', 'oreilly',
  'rayban', 'lenskart', 'aurora', 'aadhaar', 'uidai', 'sbi', 'hdfc', 'icici',
];

const KNOWN_COLORS = [
  'black', 'matte black', 'white', 'silver', 'grey', 'gray', 'space grey', 'blue',
  'navy', 'navy blue', 'red', 'maroon', 'green', 'olive', 'yellow', 'gold', 'brown',
  'tan', 'leather brown', 'pink', 'purple', 'orange', 'transparent', 'beige',
];

const KNOWN_MATERIALS = [
  'leather', 'fabric', 'canvas', 'metal', 'aluminum', 'stainless steel', 'plastic',
  'silicone', 'glass', 'paper', 'hardcover', 'laminated pvc', 'denim',
];

function extractSubmittedTextMetadata({ title, description, category }) {
  const combined = `${title} ${description}`.toLowerCase();

  const brand =
    KNOWN_BRANDS.find((b) => new RegExp(`\\b${b}\\b`, 'i').test(combined)) ||
    'Not Specified';

  const colors = KNOWN_COLORS.filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(combined));
  const primaryColor = colors[0] ? toTitleCase(colors[0]) : 'Unspecified';
  const secondaryColor = colors[1] ? toTitleCase(colors[1]) : null;

  const material =
    KNOWN_MATERIALS.find((m) => new RegExp(`\\b${m}\\b`, 'i').test(combined)) ||
    'Not Specified';

  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'near', 'from', 'that', 'this', 'have', 'lost', 'found',
    'item', 'aurora', 'university', 'campus', 'block', 'inside', 'around', 'please', 'help',
  ]);
  const tokens = Array.from(
    new Set(
      combined
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !stopWords.has(w))
    )
  ).slice(0, 18);

  return {
    suggestedCategory: CATEGORIES.includes(category) ? category : 'Other / Miscellaneous',
    brand: toTitleCase(brand),
    primaryColor,
    secondaryColor,
    material: toTitleCase(material),
    condition: 'User Reported',
    distinguishingMarks: [],
    keywords: tokens,
    aiSummary: null,
  };
}

function toTitleCase(str) {
  return String(str)
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

/**
 * Runs Intake & Vision Intelligence Agent.
 * Performs deterministic safety checks and PII redaction, and calls external AI Vision if API_KEY is configured.
 * Never fabricates mock AI output when AI Vision is unavailable.
 */
export async function runIntakeVisionAgent({
  type,
  title,
  category,
  description,
  location,
  occurredAtIst,
  secretClues,
  imageMeta = null,
  imageBuffer = null,
}) {
  const cleanTitle = stripHtmlUnsafe(title, 140);
  const cleanDescription = stripHtmlUnsafe(description, 1200);
  const cleanSecret = stripHtmlUnsafe(secretClues || '', 600);

  // 1. Safety & conduct screening
  const safetyTitle = checkTextSafety(cleanTitle);
  const safetyDesc = checkTextSafety(cleanDescription);
  if (!safetyTitle.safe || !safetyDesc.safe) {
    return {
      blocked: true,
      reason: safetyTitle.safe ? safetyDesc.reason : safetyTitle.reason,
      agentLog: {
        agent: 'Intake & Vision Intelligence Agent',
        action: 'Safety Screening Blocked Submission',
        status: 'BLOCKED',
        details: safetyTitle.safe ? safetyDesc.reason : safetyTitle.reason,
      },
    };
  }

  // 2. PII & Sensitive ID Detection + Public Masking
  const piiTitle = maskSensitivePii(cleanTitle);
  const piiDesc = maskSensitivePii(cleanDescription);
  const detectedPiiTypes = Array.from(new Set([...piiTitle.detectedTypes, ...piiDesc.detectedTypes]));

  const publicTitle = stripHtmlUnsafe(piiTitle.maskedText, 140);
  const publicDescription = stripHtmlUnsafe(piiDesc.maskedText, 1200);

  // 3. Base structured indexing from user-submitted fields
  let attributes = extractSubmittedTextMetadata({
    title: cleanTitle,
    description: cleanDescription,
    category,
  });

  // 4. External AI Vision & Attribute Extraction (no mock fallback)
  let aiAnalysisStatus = 'UNAVAILABLE';
  let aiError = null;

  const llmPrompt = `You are the Intake & Vision Intelligence Agent for an Indian university campus Lost & Found system.
Analyze this ${type} report (and attached image if provided).
Return ONLY valid JSON with fields:
{
  "safe": true/false,
  "unsafeReason": "",
  "brand": "string",
  "primaryColor": "string",
  "secondaryColor": "string or null",
  "material": "string",
  "condition": "string",
  "distinguishingMarks": ["string"],
  "keywords": ["lowercase keyword"],
  "aiSummary": "concise 1-line summary without exposing any Aadhaar/PAN/ID/phone numbers"
}
Category: ${category}
Title: ${piiTitle.maskedText}
Description: ${piiDesc.maskedText}
Location: ${location}
Timestamp: ${occurredAtIst}`;

  const aiResponse = await callGeminiJson({
    prompt: llmPrompt,
    imageBuffer,
    imageMime: imageMeta?.mime || null,
  });

  if (aiResponse.ok && aiResponse.data) {
    const llmResult = aiResponse.data;
    if (llmResult.safe === false) {
      return {
        blocked: true,
        reason: llmResult.unsafeReason || 'Image or text flagged by AI safety filter.',
        agentLog: {
          agent: 'Intake & Vision Intelligence Agent',
          action: 'AI Safety Check Blocked Submission',
          status: 'BLOCKED',
          details: llmResult.unsafeReason || 'Flagged by external AI Vision safety screening.',
        },
      };
    }

    aiAnalysisStatus = 'COMPLETED';
    attributes = {
      ...attributes,
      brand: stripHtmlUnsafe(llmResult.brand || attributes.brand, 60),
      primaryColor: stripHtmlUnsafe(llmResult.primaryColor || attributes.primaryColor, 40),
      secondaryColor: llmResult.secondaryColor
        ? stripHtmlUnsafe(llmResult.secondaryColor, 40)
        : attributes.secondaryColor,
      material: stripHtmlUnsafe(llmResult.material || attributes.material, 60),
      condition: stripHtmlUnsafe(llmResult.condition || attributes.condition, 60),
      distinguishingMarks: Array.isArray(llmResult.distinguishingMarks)
        ? llmResult.distinguishingMarks.slice(0, 5).map((m) => stripHtmlUnsafe(String(m), 80))
        : attributes.distinguishingMarks,
      keywords: Array.isArray(llmResult.keywords)
        ? Array.from(
            new Set([...attributes.keywords, ...llmResult.keywords.map((k) => String(k).toLowerCase())])
          ).slice(0, 20)
        : attributes.keywords,
      aiSummary: llmResult.aiSummary
        ? stripHtmlUnsafe(maskSensitivePii(String(llmResult.aiSummary)).maskedText, 180)
        : null,
    };
  } else {
    aiAnalysisStatus = aiResponse.code === 'API_KEY_MISSING' ? 'UNAVAILABLE' : 'ERROR';
    aiError = aiResponse.error;
  }

  const isSensitiveIdCategory = category === 'Identification Cards';
  const privacyMasked = detectedPiiTypes.length > 0 || isSensitiveIdCategory;

  const logDetails = [
    aiAnalysisStatus === 'COMPLETED'
      ? `AI Vision: Completed (${attributes.primaryColor} ${attributes.brand})`
      : `AI Vision: ${aiAnalysisStatus} (${aiError}) — indexed user-submitted text directly`,
    imageMeta
      ? `Image validated (${imageMeta.mime}, ${Math.round(imageMeta.sizeBytes / 1024)} KB)`
      : 'No image attached',
    privacyMasked
      ? `Privacy Shield: Masked ${
          detectedPiiTypes.length ? detectedPiiTypes.join(', ') : 'ID fields'
        }`
      : 'Privacy Shield: Clean public view, private clue vaulted',
  ].join(' | ');

  return {
    blocked: false,
    publicTitle,
    publicDescription,
    secretCluesPrivate: cleanSecret,
    privacyMasked,
    detectedPiiTypes,
    attributes,
    aiAnalysisStatus,
    aiError,
    agentLog: {
      agent: 'Intake & Vision Intelligence Agent',
      action: `Processed ${type.toUpperCase()} Report (${category})`,
      status: aiAnalysisStatus === 'COMPLETED' ? 'AI_INDEXED' : 'INDEXED_NO_AI',
      details: logDetails,
    },
  };
}
