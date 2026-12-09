import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, ShieldCheck, X } from 'lucide-react';
import { api, saveMatchClaimReceipt } from '../api.js';
import RecoveryPickupPass, { ClaimStatusStepper } from './RecoveryPickupPass.jsx';

export default function VerificationModal({
  match,
  latestMatch,
  onClose,
  onVerifiedOrUpdated,
}) {
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [attemptsInfo, setAttemptsInfo] = useState({
    used: match.verificationAttempts || 0,
    remaining: match.attemptsRemaining ?? 3,
    max: match.maxAttempts || 3,
    escalated: Boolean(match.escalatedToHelpdesk),
  });

  const activeMatch = latestMatch || match;

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      setError('');
      try {
        const data = await api.startVerification(match.id);
        if (!active) return;
        setQuestions(data.questions || []);
        setAttemptsInfo({
          used: data.attemptsUsed || 0,
          remaining: data.attemptsRemaining ?? 3,
          max: data.maxAttempts || 3,
          escalated: Boolean(data.escalatedToHelpdesk),
        });
        onVerifiedOrUpdated();
      } catch (err) {
        if (!active) return;
        if (err.data?.escalatedToHelpdesk) {
          setAttemptsInfo({
            used: err.data.attemptsUsed ?? 3,
            remaining: 0,
            max: err.data.maxAttempts ?? 3,
            escalated: true,
          });
        }
        setError(err.message || 'Could not load verification questions.');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [match.id]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const payload = questions.map((q) => ({
      id: q.id,
      answer: (answers[q.id] || '').trim(),
    }));

    if (payload.some((p) => p.answer.length < 2)) {
      setError('Please answer every question with at least 2 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitVerification(match.id, payload);
      setResult(res);
      setAttemptsInfo({
        used: res.attemptsUsed,
        remaining: res.attemptsRemaining,
        max: res.maxAttempts,
        escalated: Boolean(res.escalatedToHelpdesk),
      });
      if (res.passed && res.claimToken) {
        saveMatchClaimReceipt(match.id, res);
      }
      await onVerifiedOrUpdated();
    } catch (err) {
      if (err.data?.escalatedToHelpdesk) {
        setAttemptsInfo({
          used: err.data.attemptsUsed ?? 3,
          remaining: 0,
          max: err.data.maxAttempts ?? 3,
          escalated: true,
        });
      }
      setError(err.message || 'Verification could not be completed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 660 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="section-header" style={{ marginBottom: 10 }}>
          <h2 className="section-title">
            <ShieldCheck size={20} color="#4f46e5" />
            Verify Ownership — Private Clue Check
          </h2>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            Item: <strong>{activeMatch.foundItem?.publicTitle}</strong>
          </span>
          <span className={`pill-badge ${attemptsInfo.remaining === 0 ? 'rose' : 'indigo'}`}>
            Tries left: {attemptsInfo.remaining} of {attemptsInfo.max}
          </span>
        </div>

        <ClaimStatusStepper match={activeMatch} />

        {error && <div className="alert error" style={{ marginTop: 10 }}>{error}</div>}

        {loading ? (
          <div style={{ padding: 20, color: 'var(--text-muted)' }}>
            Ownership Verification Agent is generating questions from the finder&apos;s private clue...
          </div>
        ) : result?.passed || activeMatch.isVerified ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 10 }}>
            <div className="alert success" style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <CheckCircle2 size={18} />
                <strong>
                  Ownership Verified! ({result?.confidence ?? activeMatch.verificationConfidence ?? 100}% clue match)
                </strong>
              </div>
              <div style={{ fontSize: '0.83rem' }}>
                Your Recovery &amp; Pickup Pass is unlocked below.
              </div>
            </div>

            <RecoveryPickupPass
              match={{
                ...activeMatch,
                pickupCode: activeMatch.handoffUnlocked ? activeMatch.pickupCode : result?.pickupCode,
                handoffDesk: activeMatch.handoffUnlocked ? activeMatch.handoffDesk : result?.handoffDesk,
                handoffSlotIst: activeMatch.handoffUnlocked
                  ? activeMatch.handoffSlotIst
                  : result?.handoffSlotIst,
                finderVerifiedContactAvailable:
                  activeMatch.finderVerifiedContactAvailable || result?.finderVerifiedContactAvailable,
              }}
              claimToken={result?.claimToken}
              onUpdated={onVerifiedOrUpdated}
            />

            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        ) : attemptsInfo.escalated || attemptsInfo.remaining === 0 ? (
          <div className="alert error" style={{ marginTop: 10, marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <AlertTriangle size={18} />
              <strong>Claim Locked — Escalate to Campus Helpdesk</strong>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '0.85rem' }}>
              All {attemptsInfo.max} automated verification tries were used without reaching the 70%
              threshold, so the finder&apos;s contact and pickup spot remain protected.
            </p>
            <p style={{ margin: 0, fontSize: '0.83rem' }}>
              <strong>Next Step:</strong> Visit the{' '}
              <strong>Campus Security &amp; Lost-Found Helpdesk (Admin Wing)</strong> with your
              Aurora University ID card for an in-person staff check.
            </p>
          </div>
        ) : (
          <div style={{ marginTop: 10 }}>
            {result && !result.passed && (
              <div className="alert error">
                <strong>Clue match score: {result.confidence}% (70% needed)</strong>
                <div style={{ fontSize: '0.82rem', marginTop: 4 }}>
                  You have <strong>{attemptsInfo.remaining}</strong> try/tries left. Try adding
                  exact colors, numbers, or inside details.
                </div>
              </div>
            )}

            <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              These questions were generated privately from the finder&apos;s hidden clue.
            </p>

            <form onSubmit={handleSubmit}>
              {questions.map((q, idx) => (
                <div key={q.id} className="field">
                  <label htmlFor={`ver-${q.id}`}>
                    {idx + 1}. {q.prompt}
                  </label>
                  <input
                    id={`ver-${q.id}`}
                    required
                    minLength={2}
                    maxLength={300}
                    value={answers[q.id] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder={q.hint || 'Type your answer...'}
                  />
                </div>
              ))}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Minor phrasing or spelling differences are accepted.
                </span>

                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={submitting || attemptsInfo.remaining === 0}
                >
                  <Lock size={15} />
                  {submitting ? 'Checking Private Clue...' : 'Submit Answers'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
