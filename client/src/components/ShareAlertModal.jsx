import React, { useState } from 'react';
import { Check, Clock, Copy, MapPin, Share2, ShieldCheck, X } from 'lucide-react';
import { getShortCategoryLabel } from '../constants.js';

export default function ShareAlertModal({ item, onClose }) {
  const [copied, setCopied] = useState(false);

  if (!item) return null;

  const shareUrl = `${window.location.origin}/?item=${encodeURIComponent(item.id)}`;
  const shareText = [
    `LOST ON CAMPUS (${getShortCategoryLabel(item.category)})`,
    `Item: ${item.publicTitle}`,
    `Last Seen: ${item.location}`,
    `Time: ${item.occurredAtIst}`,
    `If found, submit a report safely via Campus Helpdesk: ${shareUrl}`,
  ].join('\n');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 480 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="section-header" style={{ marginBottom: 12 }}>
          <h2 className="section-title">
            <Share2 size={18} color="#4f46e5" />
            Shareable Lost Alert Card
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {/* Privacy-safe Shareable Card */}
        <div className="share-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="pill-badge amber">Lost Item Alert</span>
            <span className="pill-badge indigo">{getShortCategoryLabel(item.category)}</span>
          </div>

          {item.imageUrl && (
            <img
              src={item.imageUrl}
              alt={item.publicTitle}
              className="item-thumb"
              style={{ marginTop: 8 }}
            />
          )}

          <h3 style={{ margin: '10px 0 6px', fontSize: '1.05rem' }}>{item.publicTitle}</h3>
          <p style={{ margin: '0 0 10px', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {item.publicDescription}
          </p>

          <div className="meta-row">
            <span>
              <MapPin size={12} /> {item.location}
            </span>
            <span>
              <Clock size={12} /> {item.occurredAtIst}
            </span>
          </div>

          <div
            style={{
              marginTop: 10,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
              fontSize: '0.78rem',
              color: 'var(--teal)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ShieldCheck size={14} />
            Privacy Protected: No personal email, phone, or private clues included.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={handleCopy} style={{ flex: 1 }}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Copied Alert & Link!' : 'Copy Shareable Alert Text & Link'}
          </button>
        </div>
      </div>
    </div>
  );
}
