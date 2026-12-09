import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  KeyRound,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api.js';
import QrCodeSvg from './QrCodeSvg.jsx';

export function ClaimStatusStepper({ match }) {
  const isStrong = match.isStrongMatch || match.overallScore >= 80;
  const step1Done = true;
  const step2Done = match.isVerified || match.isReturned;
  const step3Done = match.isVerified || match.isReturned;
  const step4Done = match.isReturned;

  return (
    <div className="claim-stepper" aria-label="Claim progress">
      <div className={`claim-step ${step1Done ? 'done' : ''}`}>
        <CheckCircle2 size={13} />
        <span>{isStrong ? `Match Found (${match.overallScore}%)` : `Match (${match.overallScore}%)`}</span>
      </div>
      <div className={`claim-step ${step2Done ? 'done' : 'active'}`}>
        <ShieldCheck size={13} />
        <span>Clue Verified</span>
      </div>
      <div className={`claim-step ${step3Done ? 'done' : ''}`}>
        <MapPin size={13} />
        <span>Ready for Pickup</span>
      </div>
      <div className={`claim-step ${step4Done ? 'done' : ''}`}>
        <CheckCircle2 size={13} />
        <span>Returned</span>
      </div>
    </div>
  );
}

export default function RecoveryPickupPass({
  match,
  claimToken,
  onUpdated,
}) {
  const [revealedContact, setRevealedContact] = useState(null);
  const [revealErr, setRevealErr] = useState('');
  const [chatText, setChatText] = useState('');
  const [chatRole, setChatRole] = useState('Owner');
  const [chatBusy, setChatBusy] = useState(false);

  const [confirmRole, setConfirmRole] = useState('Finder');
  const [codeInput, setCodeInput] = useState(match.pickupCode || '');
  const [returnErr, setReturnErr] = useState('');
  const [returnSuccess, setReturnSuccess] = useState('');
  const [returnBusy, setReturnBusy] = useState(false);

  async function handleRevealContact() {
    setRevealErr('');
    try {
      const res = await api.revealFinderContact(match.id);
      setRevealedContact(res);
    } catch (err) {
      setRevealErr(err.message || 'Could not reveal verified contact.');
    }
  }

  async function handleSendChat(e) {
    e.preventDefault();
    if (chatText.trim().length < 2) return;
    setChatBusy(true);
    try {
      await api.sendHandoverChat(match.id, chatRole, chatText.trim());
      setChatText('');
      if (onUpdated) await onUpdated();
    } catch {
      // Handled gracefully
    } finally {
      setChatBusy(false);
    }
  }

  async function handleConfirmHandover(e) {
    e.preventDefault();
    setReturnErr('');
    setReturnSuccess('');
    setReturnBusy(true);
    try {
      const res = await api.completeReturn(match.id, codeInput.trim(), claimToken, confirmRole);
      setReturnSuccess(`Handover confirmed at ${res.returnedAtIst}. Item marked as Returned!`);
      if (onUpdated) await onUpdated();
    } catch (err) {
      setReturnErr(err.message || 'Pickup code did not match.');
    } finally {
      setReturnBusy(false);
    }
  }

  return (
    <div className="pickup-pass">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <strong style={{ fontSize: '0.95rem', color: '#0d9488', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={17} />
          Recovery &amp; Pickup Pass
        </strong>
        <span className="pill-badge teal">
          {match.isReturned ? 'Returned' : 'Ready for Pickup'}
        </span>
      </div>

      {/* 1. 6-Digit Pickup Code & QR Pass */}
      <div className="pickup-code-box">
        <div>
          <div style={{ fontSize: '0.73rem', color: 'var(--teal)', fontWeight: 700 }}>
            6-DIGIT PICKUP CODE
          </div>
          <div className="pickup-code-val">{match.pickupCode}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', maxWidth: 250, marginTop: 4 }}>
            Show this code or QR pass to the finder or Campus Helpdesk officer at handover.
          </div>
        </div>
        {match.pickupCode && !String(match.pickupCode).includes('*') && (
          <QrCodeSvg value={`LFD-CLAIM:${match.id}|${match.pickupCode}`} size={108} />
        )}
      </div>

      {/* 2. Exact Campus Pickup Spot */}
      <div style={{ fontSize: '0.84rem' }}>
        <div>
          <strong>Where to Collect:</strong> {match.handoffDesk}
        </div>
        {match.handoffSlotIst && (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: 2 }}>
            <strong>Pickup Hours / Instructions:</strong> {match.handoffSlotIst}
          </div>
        )}
      </div>

      {/* 3. Optional Reveal Verified Contact */}
      {match.finderVerifiedContactAvailable && (
        <div>
          {revealedContact ? (
            <div className="alert info" style={{ marginBottom: 0 }}>
              <strong>Verified Finder Contact:</strong> {revealedContact.finderName} —{' '}
              <code>{revealedContact.finderContact}</code>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-soft-indigo"
              onClick={handleRevealContact}
            >
              <Eye size={14} /> Reveal Verified Contact (Opt-in by Finder)
            </button>
          )}
          {revealErr && <div className="alert error" style={{ marginTop: 6, marginBottom: 0 }}>{revealErr}</div>}
        </div>
      )}

      {/* 4. Built-in Safe Handover Chat */}
      <div className="chat-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: '0.83rem', display: 'flex', alignItems: 'center', gap: 6 }}>
            <MessageSquare size={14} color="#4f46e5" />
            Safe Handover Chat
          </strong>
          <select
            value={chatRole}
            onChange={(e) => setChatRole(e.target.value)}
            style={{
              fontSize: '0.76rem',
              padding: '3px 8px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--text)',
            }}
            aria-label="Send message as"
          >
            <option value="Owner">Send as Owner</option>
            <option value="Finder">Send as Finder</option>
          </select>
        </div>

        <div className="chat-messages">
          {(match.chatMessages || []).map((msg) => (
            <div
              key={msg.id}
              className={`chat-msg ${msg.senderRole === 'Owner' ? 'owner' : msg.senderRole === 'Finder' ? 'finder' : ''}`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                <strong>{msg.senderLabel}</strong>
                <span>{msg.sentAtIst}</span>
              </div>
              <div>{msg.text}</div>
            </div>
          ))}
        </div>

        {!match.isReturned && (
          <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 6 }}>
            <input
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Message safely (e.g., 'I will be at the desk at 4:30 PM IST')..."
              style={{
                flex: 1,
                padding: '7px 10px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                fontSize: '0.82rem',
              }}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={chatBusy}>
              <Send size={13} /> Send
            </button>
          </form>
        )}
      </div>

      {/* 5. Handover Confirmation Loop (Finder / Helpdesk / Owner enters 6-digit code) */}
      {!match.isReturned && (
        <form onSubmit={handleConfirmHandover} className="chat-box" style={{ background: 'var(--bg)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <strong style={{ fontSize: '0.83rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <KeyRound size={14} color="#0d9488" />
              Confirm Handover with 6-Digit Code
            </strong>
            <select
              value={confirmRole}
              onChange={(e) => setConfirmRole(e.target.value)}
              style={{
                fontSize: '0.76rem',
                padding: '3px 8px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                color: 'var(--text)',
              }}
              aria-label="Confirming party"
            >
              <option value="Finder">Finder Confirming</option>
              <option value="Owner">Owner Confirming</option>
            </select>
          </div>

          {returnErr && <div className="alert error" style={{ marginBottom: 0 }}>{returnErr}</div>}
          {returnSuccess && <div className="alert success" style={{ marginBottom: 0 }}>{returnSuccess}</div>}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Enter AUR-XXXXXX or 6 digits"
              style={{
                flex: '1 1 160px',
                padding: '8px 10px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                fontSize: '0.84rem',
              }}
            />
            <button type="submit" className="btn btn-teal btn-sm" disabled={returnBusy}>
              {returnBusy ? 'Confirming...' : 'Mark as Returned'}
            </button>
          </div>
        </form>
      )}

      {/* Recovery Timeline */}
      {Array.isArray(match.recoveryTimeline) && match.recoveryTimeline.length > 0 && (
        <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', borderTop: '1px solid var(--teal-border)', paddingTop: 8 }}>
          <strong>Recovery Timeline:</strong>{' '}
          {match.recoveryTimeline.map((ev) => `${ev.label} (${ev.atIst})`).join(' → ')}
        </div>
      )}
    </div>
  );
}
