import React from 'react';
import {
  Activity,
  HelpCircle,
  Lock,
  SearchCode,
  Unlock,
} from 'lucide-react';

export default function Header({
  health,
  staffUnlocked,
  onOpenTutorial,
  onToggleDrawer,
  onOpenStaffModal,
}) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-icon" aria-hidden="true">
          <SearchCode size={22} />
        </div>
        <div>
          <h1>The Lost &amp; Found Detective</h1>
          <div className="brand-sub">
            {health?.campusName || 'Aurora Deemed To be University, Bhongir'}
          </div>
        </div>
      </div>

      <div className="header-actions">
        <button
          type="button"
          className="btn btn-soft-indigo btn-sm"
          onClick={onOpenTutorial}
        >
          <HelpCircle size={15} />
          How It Works
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onToggleDrawer}
          title="Inspect multi-agent audit log"
        >
          <Activity size={14} />
          View AI Detective Activity
        </button>

        <button
          type="button"
          className={`btn btn-sm ${staffUnlocked ? 'btn-teal' : ''}`}
          onClick={onOpenStaffModal}
          title="Staff / Helpdesk Mode"
        >
          {staffUnlocked ? <Unlock size={14} /> : <Lock size={14} />}
          {staffUnlocked ? 'Staff Mode On' : 'Staff Mode'}
        </button>
      </div>
    </header>
  );
}
