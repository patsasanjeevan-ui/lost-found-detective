import { CONFIG } from '../config.js';

/**
 * External AI Vision / LLM Client.
 * Strictly reads API_KEY from environment variables.
 * Never fabricates mock AI output when unconfigured or on upstream failure.
 */
export function isLlmConfigured() {
  return Boolean(CONFIG.apiKey);
}

export async function callGeminiJson({ prompt, imageBuffer = null, imageMime = null, timeoutMs = 12000 }) {
  if (!CONFIG.apiKey) {
    return {
      ok: false,
      code: 'API_KEY_MISSING',
      error: 'External AI service unavailable: API_KEY is not configured in environment.',
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    CONFIG.geminiModel
  )}:generateContent?key=${encodeURIComponent(CONFIG.apiKey)}`;

  const parts = [{ text: prompt }];
  if (imageBuffer && imageMime) {
    parts.push({
      inlineData: {
        mimeType: imageMime,
        data: imageBuffer.toString('base64'),
      },
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      const msg = `External AI API returned HTTP ${response.status}.`;
      console.error('[AI Client Error]', msg);
      return { ok: false, code: 'UPSTREAM_ERROR', error: msg };
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      const msg = 'External AI API returned an empty payload.';
      console.error('[AI Client Error]', msg);
      return { ok: false, code: 'INVALID_RESPONSE', error: msg };
    }

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    return { ok: true, data: JSON.parse(cleaned) };
  } catch (err) {
    const msg =
      err?.name === 'AbortError'
        ? 'External AI API request timed out.'
        : 'External AI API call failed.';
    console.error('[AI Client Error]', err?.message || err);
    return { ok: false, code: 'NETWORK_ERROR', error: msg };
  } finally {
    clearTimeout(timer);
  }
}
