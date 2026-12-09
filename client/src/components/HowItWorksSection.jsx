import React, { useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle, X } from 'lucide-react';

const LOST_STEPS = [
  {
    title: 'Search or Report',
    desc: 'Check found items using search/category pills, or submit a quick lost report.',
  },
  {
    title: 'Verify Ownership',
    desc: 'Answer 2–3 quick private questions that only the true owner knows.',
  },
  {
    title: 'Safe Pickup',
    desc: 'Receive your pickup code and collect your item at the Campus Helpdesk.',
  },
];

const FOUND_STEPS = [
  {
    title: 'Upload & Locate',
    desc: 'Add a photo, choose the category, and select the campus spot where you found it.',
  },
  {
    title: 'Add a Private Clue',
    desc: 'Note one hidden detail (used privately to verify the real owner later).',
  },
  {
    title: 'Auto-Match',
    desc: 'Our AI matches your report, notifies the owner, and coordinates safe handoff.',
  },
];

export function TutorialStepsContent() {
  const [mode, setMode] = useState('lost');
  const steps = mode === 'lost' ? LOST_STEPS : FOUND_STEPS;

  return (
    <div>
      <div className="tutorial-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'lost'}
          className={`tutorial-tab ${mode === 'lost' ? 'active' : ''}`}
          onClick={() => setMode('lost')}
        >
          How to Find &amp; Claim a Lost Item
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'found'}
          className={`tutorial-tab ${mode === 'found' ? 'active' : ''}`}
          onClick={() => setMode('found')}
        >
          How to Report a Found Item
        </button>
      </div>

      <div className="steps-grid">
        {steps.map((step, idx) => (
          <div key={step.title} className="step-box">
            <span className="step-num">{idx + 1}</span>
            <h4>{step.title}</h4>
            <p>{step.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CollapsibleHowItWorks() {
  const [expanded, setExpanded] = useState(true);

  return (
    <section className="tutorial-card" aria-label="How It Works guide">
      <div className="tutorial-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HelpCircle size={18} color="#4f46e5" />
          <strong style={{ fontSize: '0.98rem' }}>How It Works — 3 Simple Steps</strong>
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? (
            <>
              Hide Guide <ChevronUp size={15} />
            </>
          ) : (
            <>
              Show Guide <ChevronDown size={15} />
            </>
          )}
        </button>
      </div>

      {expanded && <TutorialStepsContent />}
    </section>
  );
}

export function HowItWorksModal({ open, onClose, onStartReport }) {
  if (!open) return null;

  return (
    <div className="backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 740 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header" style={{ marginBottom: 12 }}>
          <h2 className="section-title" style={{ fontSize: '1.02rem' }}>
            <HelpCircle size={20} color="#4f46e5" style={{ flexShrink: 0 }} />
            <span>How The Lost &amp; Found Detective Works</span>
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close" style={{ flexShrink: 0 }}>
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: '0 0 8px', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
          Simple, private campus recovery — personal emails, phone numbers, and ID digits are never shown publicly.
        </p>

        <TutorialStepsContent />

        <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-amber"
            onClick={() => {
              onClose();
              onStartReport('lost');
            }}
          >
            I Lost Something
          </button>
          <button
            type="button"
            className="btn btn-teal"
            onClick={() => {
              onClose();
              onStartReport('found');
            }}
          >
            I Found Something
          </button>
        </div>
      </div>
    </div>
  );
}
