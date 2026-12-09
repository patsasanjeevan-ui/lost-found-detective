import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_SIGNATURES = [
  {
    mime: 'image/jpeg',
    ext: '.jpg',
    match: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  {
    mime: 'image/png',
    ext: '.png',
    match: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
  {
    mime: 'image/webp',
    ext: '.webp',
    match: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP',
  },
];

/**
 * Validates an uploaded image buffer strictly by magic bytes (not just filename/MIME header),
 * rejects polyglot/HTML/SVG payloads, and extracts lightweight metadata without native dependencies.
 */
export function validateImageBuffer(buffer, originalName = '', maxBytes = 5 * 1024 * 1024) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'Empty image file.' };
  }
  if (buffer.length > maxBytes) {
    return {
      valid: false,
      error: `Image exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }

  // Reject SVG or HTML disguises
  const headText = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').toLowerCase();
  if (headText.includes('<svg') || headText.includes('<html') || headText.includes('<script')) {
    return { valid: false, error: 'SVG/HTML payloads are blocked for security.' };
  }

  const matched = ALLOWED_SIGNATURES.find((sig) => sig.match(buffer));
  if (!matched) {
    return {
      valid: false,
      error: 'Invalid image format. Only JPEG, PNG, and WEBP images are permitted.',
    };
  }

  const dimensions = extractImageDimensions(buffer, matched.mime);
  const colorSignature = extractLightweightColorSignature(buffer);

  return {
    valid: true,
    mime: matched.mime,
    ext: matched.ext,
    sizeBytes: buffer.length,
    dimensions,
    colorSignature,
    originalName: path.basename(originalName || 'upload').slice(0, 80),
  };
}

function extractImageDimensions(buf, mime) {
  try {
    if (mime === 'image/png' && buf.length >= 24) {
      return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
      };
    }
    if (mime === 'image/jpeg') {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        // SOF0, SOF1, SOF2
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return {
            height: buf.readUInt16BE(offset + 5),
            width: buf.readUInt16BE(offset + 7),
          };
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // Ignore malformed dimension headers gracefully
  }
  return null;
}

/**
 * Computes a deterministic 16-bin byte/entropy signature for lightweight visual similarity
 * when operating without external vision APIs.
 */
function extractLightweightColorSignature(buf) {
  const bins = new Array(16).fill(0);
  const step = Math.max(1, Math.floor(buf.length / 1024));
  let count = 0;
  for (let i = 0; i < buf.length; i += step) {
    bins[buf[i] >> 4] += 1;
    count += 1;
  }
  return bins.map((v) => Number((v / Math.max(1, count)).toFixed(4)));
}

export async function saveValidatedUpload(buffer, ext, uploadsDir) {
  await fs.mkdir(uploadsDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(uploadsDir, filename);
  await fs.writeFile(fullPath, buffer);
  return `/uploads/${filename}`;
}
