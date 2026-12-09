import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Check,
  Clock,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { api, getClaimTokenMap, saveMatchClaimReceipt } from '../api.js';
import { getFriendlyMatchLabel, getFriendlyStatus } from '../constants.js';
import RecoveryPickupPass, { ClaimStatusStepper } from './RecoveryPickupPass.jsx';

export default function NotificationsRecovery({
  items,
  notifications,
  matches,
  staffUnlocked,
  onOpenStaffModal,
  onLockStaffMode,
  onRefresh,
  onStartVerification,
  onVerifyMatchById,
}) {
  const [officerNotes, setOfficerNotes] = useState({});
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [busyId, setBusyId] = useState('');

  const receiptMap = getClaimTokenMap();

  const sortedMatches = useMemo(() => {
    return [...matches].sort((a, b) => {
      if (a.isReturned !== b.isReturned) return a.isReturned ? 1 : -1;
      if (a.isStrongMatch !== b.isStrongMatch) return a.isStrongMatch ? -1 : 1;
      return b.overallScore - a.overallScore;
    });
  }, [matches]);

  const unclaimedOver48hItems = useMemo(
    () => items.filter((i) => i.unclaimedOver48h),
    [items]
  );

  async function handleMarkAllRead() {
    await api.markAllNotificationsRead();
    await onRefresh();
  }

  async function handleDepositAtDesk(item) {
    setBusyId(item.id);
    setFeedback({ type: '', text: '' });
    try {
      const res = await api.depositAtDesk(item.id);
      setFeedback({
        type: 'success',
        text: `"${item.publicTitle}" updated to Campus Safe Drop-off (${res.desk}).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not update deposit.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleStaffOverride(match) {
    setFeedback({ type: '', text: '' });
    setBusyId(match.id);
    try {
      const note = officerNotes[match.id] || 'Physical Aurora ID verified at Helpdesk';
      const res = await api.helpdeskOverride(match.id, note);
      saveMatchClaimReceipt(match.id, res);
      setFeedback({
        type: 'success',
        text: `Staff Override approved for ${match.foundItem?.publicTitle}. Pickup Code: ${res.pickupCode}`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Staff override failed.' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Real 48+ Hour Unclaimed Safekeeping Reminder Banner (computed from DB createdAt) */}
      {unclaimedOver48hItems.length > 0 && (
        <div className="reminder-banner" role="status">
          <div>
            <strong style={{ color: 'var(--amber)', fontSize: '0.92rem' }}>
              48+ Hour Safekeeping Reminder ({unclaimedOver48hItems.length} item
              {unclaimedOver48hItems.length > 1 ? 's' : ''})
            </strong>
            <div style={{ fontSize: '0.83rem', color: 'var(--text)' }}>
              An unclaimed found item has been held for over 48 hours. Please deposit it at the{' '}
              <strong>Main Gate Security Desk</strong> for safekeeping:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {unclaimedOver48hItems.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className="btn btn-amber btn-sm"
                  onClick={() => handleDepositAtDesk(it)}
                  disabled={busyId === it.id}
                >
                  Deposit &ldquo;{it.publicTitle.slice(0, 32)}&rdquo; at Security Desk
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="form-layout">
        {/* Left: My Claims, Status Tracker & Recovery Passes */}
        <section className="panel">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <h2 className="section-title">
              <ShieldCheck size={19} color="#0d9488" />
              My Claims &amp; Recovery Passes
            </h2>

            {staffUnlocked ? (
              <button className="btn btn-teal btn-sm" onClick={onLockStaffMode}>
                <Unlock size={13} /> Staff Mode On (Lock)
              </button>
            ) : (
              <button className="btn btn-sm" onClick={onOpenStaffModal}>
                <Lock size={13} /> Staff Mode
              </button>
            )}
          </div>

          {feedback.text && (
            <div className={`alert ${feedback.type === 'error' ? 'error' : 'success'}`}>
              {feedback.text}
            </div>
          )}

          {sortedMatches.length === 0 ? (
            <div className="empty-match-card" style={{ marginBottom: 0 }}>
              <strong style={{ fontSize: '0.94rem' }}>No active claims yet</strong>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                When a reported lost item matches a found item, your claim progress, private-clue
                verification, and pickup pass will appear here.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {sortedMatches.map((m) => {
                const receipt = receiptMap[m.id];
                const isUnlocked = m.handoffUnlocked || Boolean(receipt?.pickupCode);
                const hydratedMatch = {
                  ...m,
                  pickupCode: m.handoffUnlocked ? m.pickupCode : receipt?.pickupCode || m.pickupCode,
                  handoffDesk: m.handoffUnlocked
                    ? m.handoffDesk
                    : receipt?.handoffDesk || m.handoffDesk,
                  handoffSlotIst: m.handoffUnlocked
                    ? m.handoffSlotIst
                    : receipt?.handoffSlotIst || m.handoffSlotIst,
                  finderVerifiedContactAvailable:
                    m.finderVerifiedContactAvailable || receipt?.finderVerifiedContactAvailable,
                };

                return (
                  <div
                    key={m.id}
                    className="log-card"
                    style={{
                      background: 'var(--surface)',
                      borderColor:
                        m.isStrongMatch && !m.isReturned
                          ? 'var(--indigo-border)'
                          : 'var(--border)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.94rem' }}>{m.foundItem?.publicTitle}</strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {m.isStrongMatch && (
                          <span className="pill-badge indigo">
                            <Sparkles size={11} /> {getFriendlyMatchLabel(m.overallScore)}
                          </span>
                        )}
                        <span
                          className={`pill-badge ${
                            m.isReturned || m.isVerified
                              ? 'teal'
                              : m.escalatedToHelpdesk
                                ? 'rose'
                                : 'amber'
                          }`}
                        >
                          {getFriendlyStatus(m.status)}
                        </span>
                      </div>
                    </div>

                    <ClaimStatusStepper match={m} />

                    <div className="reason-summary">
                      <strong>Why it matched:</strong> {m.matchReasons.slice(0, 3).join(' • ')}
                    </div>

                    {m.isVerified && isUnlocked ? (
                      <RecoveryPickupPass
                        match={hydratedMatch}
                        claimToken={receipt?.claimToken}
                        onUpdated={onRefresh}
                      />
                    ) : m.isVerified ? (
                      <div style={{ fontSize: '0.81rem', color: 'var(--text-muted)' }}>
                        Verified by owner — pickup location &amp; code locked to the verified browser
                        session.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          Verification tries left: {m.attemptsRemaining ?? 3} of{' '}
                          {m.maxAttempts ?? 3}
                        </div>

                        <button
                          className="btn btn-primary btn-sm"
                          style={{ alignSelf: 'flex-start' }}
                          onClick={() => onStartVerification(m)}
                        >
                          {m.escalatedToHelpdesk ? 'View Helpdesk Escalation' : 'Verify & Claim'}
                        </button>

                        {staffUnlocked && (
                          <div
                            style={{
                              marginTop: 6,
                              padding: 10,
                              borderRadius: 10,
                              border: '1px dashed var(--amber-border)',
                              background: 'var(--amber-soft)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 6,
                            }}
                          >
                            <span style={{ fontSize: '0.77rem', color: '#b45309', fontWeight: 700 }}>
                              <KeyRound size={12} /> Staff Override (Physical ID Checked)
                            </span>
                            <input
                              value={officerNotes[m.id] || ''}
                              onChange={(e) =>
                                setOfficerNotes((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                              placeholder="Officer note (e.g., Checked Aurora Student ID)"
                              style={{
                                padding: '7px 10px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                                background: 'var(--surface)',
                                color: 'var(--text)',
                                fontSize: '0.81rem',
                              }}
                            />
                            <button
                              className="btn btn-soft-indigo btn-sm"
                              style={{ alignSelf: 'flex-start' }}
                              onClick={() => handleStaffOverride(m)}
                              disabled={busyId === m.id}
                            >
                              Approve Physical-ID Override
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Instant Match Alerts Feed */}
        <section className="panel">
          <div className="section-header" style={{ marginBottom: 14 }}>
            <h2 className="section-title">
              <BellRing size={19} color="#4f46e5" />
              Match Alerts ({notifications.length})
            </h2>
            {notifications.length > 0 && (
              <button className="btn btn-sm" onClick={handleMarkAllRead}>
                <Check size={14} /> Mark All Read
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <div className="empty-match-card" style={{ marginBottom: 0 }}>
              <strong style={{ fontSize: '0.94rem' }}>No alerts yet</strong>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                You&apos;ll receive real-time alerts here when a matching lost or found report is
                submitted.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="log-card"
                  style={{
                    borderColor:
                      n.type === 'HIGH_MATCH_ALERT'
                        ? 'var(--teal-border)'
                        : n.read
                          ? 'var(--border)'
                          : 'var(--indigo-border)',
                    background:
                      n.type === 'HIGH_MATCH_ALERT'
                        ? 'var(--teal-soft)'
                        : n.read
                          ? 'var(--bg)'
                          : 'var(--indigo-soft)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.89rem' }}>{n.title}</strong>
                    {!n.read && <span className="pill-badge indigo">New</span>}
                  </div>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    {n.message}
                  </p>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                      <Clock size={11} style={{ verticalAlign: 'text-bottom' }} /> {n.createdAtIst}
                    </span>

                    {n.matchId &&
                      (n.actionType === 'VERIFY_AND_CLAIM' ||
                        n.type === 'HIGH_MATCH_ALERT' ||
                        n.type === 'POTENTIAL_MATCH') && (() => {
                        const linked = matches.find((m) => m.id === n.matchId);
                        if (!linked) return null;
                        if (linked.isReturned) {
                          return <span className="pill-badge teal">Returned</span>;
                        }
                        if (linked.isVerified) {
                          return <span className="pill-badge teal">Verified</span>;
                        }
                        return (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onVerifyMatchById(n.matchId)}
                          >
                            Verify &amp; Claim
                          </button>
                        );
                      })()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
