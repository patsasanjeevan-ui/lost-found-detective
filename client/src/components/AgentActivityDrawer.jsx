import React from 'react';
import { Bot, Clock, X } from 'lucide-react';

const AGENT_BADGE_MAP = {
  'Intake & Vision Intelligence Agent': 'indigo',
  'Matchmaker & Spatio-Temporal Agent': 'amber',
  'Ownership Verification Agent': 'indigo',
  'Notification & Recovery Coordinator Agent': 'teal',
};

export default function AgentActivityDrawer({ open, logs, onClose }) {
  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="AI Detective Activity Log"
      >
        <div className="section-header" style={{ marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bot size={20} color="#4f46e5" />
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>AI Detective Activity</h2>
          </div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          Behind-the-scenes multi-agent audit log (Intake &amp; Vision, Matchmaker &amp; Spatio-Temporal,
          Ownership Verification, and Recovery Coordinator).
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {logs.length === 0 ? (
            <div className="log-card" style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No agent activity recorded yet. Submit a lost or found report to view live agent
              execution logs.
            </div>
          ) : (
            logs.map((log) => {
              const color = AGENT_BADGE_MAP[log.agent] || 'indigo';
              return (
                <div key={log.id} className="log-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`pill-badge ${color}`}>{log.agent}</span>
                    <span className="pill-badge">{log.status}</span>
                  </div>
                  <strong style={{ fontSize: '0.88rem' }}>{log.action}</strong>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {log.details}
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                    <Clock size={11} />
                    <span>{log.timestampIst}</span>
                    {log.itemId && <span>• Ref: {log.itemId}</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
