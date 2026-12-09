import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  KeyRound,
  Package,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api.js';

export default function HelpdeskConsole({ dropDesks = [], onRefreshDashboard }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [officerNotes, setOfficerNotes] = useState({});
  const [pickupCodes, setPickupCodes] = useState({});
  const [selectedDesks, setSelectedDesks] = useState({});
  const [busyId, setBusyId] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getStaffOverview();
      setOverview(data);
    } catch (err) {
      setError(err.message || 'Unable to load Helpdesk Console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handleApproveOverride(matchId) {
    setBusyId(matchId);
    setError('');
    setFeedback('');
    try {
      const res = await api.helpdeskOverride(
        matchId,
        officerNotes[matchId] || 'Physical ID verified at Helpdesk Console'
      );
      setFeedback(`Approved claim ${matchId}. Issued Pickup Code: ${res.pickupCode}`);
      await loadOverview();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setError(err.message || 'Override failed.');
    } finally {
      setBusyId('');
    }
  }

  async function handleConfirmHandover(matchId) {
    setBusyId(matchId);
    setError('');
    setFeedback('');
    try {
      const res = await api.completeReturn(matchId, pickupCodes[matchId] || '', null, 'Helpdesk');
      setFeedback(`Handover confirmed (${res.returnedAtIst}). Marked as Returned!`);
      await loadOverview();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setError(err.message || 'Invalid pickup code or QR payload.');
    } finally {
      setBusyId('');
    }
  }

  async function handleLogDropoff(itemId) {
    setBusyId(itemId);
    setError('');
    setFeedback('');
    try {
      const deskName =
        selectedDesks[itemId] ||
        dropDesks[0]?.name ||
        'Main Gate Security Desk (24x7 Campus Control Room)';
      const res = await api.logStaffDropoff(itemId, deskName);
      setFeedback(`Logged item ${itemId} into custody at ${res.desk}.`);
      await loadOverview();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setError(err.message || 'Could not log drop-off.');
    } finally {
      setBusyId('');
    }
  }

  async function handleExportCsv() {
    setError('');
    try {
      const blob = await api.downloadCustodyCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aurora-custody-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'CSV export failed.');
    }
  }

  if (loading) {
    return <div className="panel">Loading Campus Helpdesk Console...</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel" style={{ padding: '18px 20px' }}>
        <div className="section-header" style={{ marginBottom: 10 }}>
          <h2 className="section-title">
            <ShieldCheck size={20} color="#0d9488" />
            Campus Helpdesk &amp; Security Desk Console
          </h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={loadOverview}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleExportCsv}>
              <Download size={14} /> Export Sanitized CSV Report
            </button>
          </div>
        </div>

        <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          Authorized staff tools for locked claims, physical drop-off logging, 6-digit/QR handover
          confirmation, and privacy-safe custody reporting.
        </p>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <span className="pill-badge rose">
            Locked / Escalated: {overview?.stats?.escalatedCount ?? 0}
          </span>
          <span className="pill-badge indigo">
            Awaiting Pickup: {overview?.stats?.awaitingPickupCount ?? 0}
          </span>
          <span className="pill-badge teal">
            Returned: {overview?.stats?.returnedCount ?? 0}
          </span>
          <span className="pill-badge">
            Total Items: {overview?.stats?.totalItems ?? 0}
          </span>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}
      {feedback && <div className="alert success">{feedback}</div>}

      <div className="form-layout">
        {/* Locked Claims & Awaiting Pickup */}
        <section className="panel">
          <h3 className="section-title" style={{ marginBottom: 12 }}>
            <AlertTriangle size={18} color="#9f1239" />
            Escalated Claims (3/3 Attempts Locked)
          </h3>

          {(overview?.escalatedClaims || []).length === 0 ? (
            <div className="empty-match-card" style={{ marginBottom: 18 }}>
              No claims are currently locked for manual review.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
              {overview.escalatedClaims.map((m) => (
                <div key={m.id} className="log-card">
                  <strong>{m.foundItem?.publicTitle}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Zone: {m.foundItem?.location} • Match: {m.overallScore}% • Failed 3/3 online tries
                  </div>
                  <input
                    value={officerNotes[m.id] || ''}
                    onChange={(e) =>
                      setOfficerNotes((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                    placeholder="Physical ID verification note (e.g., Verified Roll Card)"
                    style={{
                      padding: '7px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      fontSize: '0.82rem',
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => handleApproveOverride(m.id)}
                    disabled={busyId === m.id}
                  >
                    <KeyRound size={13} /> Approve Physical-ID Override
                  </button>
                </div>
              ))}
            </div>
          )}

          <h3 className="section-title" style={{ marginBottom: 12 }}>
            <CheckCircle2 size={18} color="#0d9488" />
            Verified Claims Awaiting Pickup
          </h3>

          {(overview?.awaitingPickup || []).length === 0 ? (
            <div className="empty-match-card" style={{ marginBottom: 0 }}>
              No verified items currently waiting for handover.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {overview.awaitingPickup.map((m) => (
                <div key={m.id} className="log-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{m.foundItem?.publicTitle}</strong>
                    <span className="pill-badge teal">{m.pickupCode}</span>
                  </div>
                  <div style={{ fontSize: '0.79rem', color: 'var(--text-muted)' }}>
                    Desk/Spot: {m.handoffDesk}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      value={pickupCodes[m.id] || ''}
                      onChange={(e) =>
                        setPickupCodes((prev) => ({ ...prev, [m.id]: e.target.value }))
                      }
                      placeholder="Enter 6-digit code or scanned QR payload"
                      style={{
                        flex: '1 1 180px',
                        padding: '7px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: 'var(--surface)',
                        fontSize: '0.82rem',
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-teal btn-sm"
                      onClick={() => handleConfirmHandover(m.id)}
                      disabled={busyId === m.id}
                    >
                      Confirm Handover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Physical Drop-Off Custody Logger */}
        <section className="panel">
          <h3 className="section-title" style={{ marginBottom: 12 }}>
            <Package size={18} color="#4f46e5" />
            Log Physical Desk Drop-Offs
          </h3>

          {(overview?.activeFoundItems || []).length === 0 ? (
            <div className="empty-match-card" style={{ marginBottom: 0 }}>
              No active found items to assign to a custody desk.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {overview.activeFoundItems.map((item) => (
                <div key={item.id} className="log-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.88rem' }}>{item.publicTitle}</strong>
                    <span className="pill-badge">{item.lifecycleStatus}</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Found at {item.location} • Current mode: {item.handoverMethod || 'desk'}
                  </div>
                  <select
                    value={selectedDesks[item.id] || dropDesks[0]?.name || ''}
                    onChange={(e) =>
                      setSelectedDesks((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    style={{
                      padding: '7px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      fontSize: '0.81rem',
                    }}
                  >
                    {dropDesks.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-soft-indigo btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => handleLogDropoff(item.id)}
                    disabled={busyId === item.id}
                  >
                    Log Desk Custody
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
