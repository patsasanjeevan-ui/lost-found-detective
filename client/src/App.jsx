import React, { useCallback, useEffect, useState } from 'react';
import { Bell, FilePlus2, Home, KeyRound, Lock, Search, ShieldCheck, X } from 'lucide-react';
import { api, getStaffToken, setStaffToken } from './api.js';
import Header from './components/Header.jsx';
import HomeView from './components/HomeView.jsx';
import DetectiveFeed from './components/DetectiveFeed.jsx';
import ReportForm from './components/ReportForm.jsx';
import VerificationModal from './components/VerificationModal.jsx';
import NotificationsRecovery from './components/NotificationsRecovery.jsx';
import HelpdeskConsole from './components/HelpdeskConsole.jsx';
import AgentActivityDrawer from './components/AgentActivityDrawer.jsx';
import { HowItWorksModal } from './components/HowItWorksSection.jsx';

function readInitialItemParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('item') || '').trim();
  } catch {
    return '';
  }
}

export default function App() {
  const initialSharedItem = readInitialItemParam();

  const [health, setHealth] = useState(null);
  const [dashboard, setDashboard] = useState({
    items: [],
    matches: [],
    notifications: [],
    agentLogs: [],
    zoneCounts: {},
    stats: {},
  });
  const [activeTab, setActiveTab] = useState(initialSharedItem ? 'find' : 'home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedZone, setSelectedZone] = useState('All');
  const [highlightedItemId, setHighlightedItemId] = useState(initialSharedItem);

  const [reportIntent, setReportIntent] = useState({
    type: 'lost',
    category: '',
    version: 0,
  });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffUnlocked, setStaffUnlocked] = useState(() => Boolean(getStaffToken()));
  const [staffPin, setStaffPin] = useState('');
  const [staffError, setStaffError] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);

  const [activeMatchForVerification, setActiveMatchForVerification] = useState(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [h, d] = await Promise.all([api.getHealth(), api.getDashboard()]);
      setHealth(h);
      setDashboard(d);
      if (typeof d.staffSessionActive === 'boolean') {
        setStaffUnlocked(d.staffSessionActive);
        if (!d.staffSessionActive && getStaffToken()) {
          setStaffToken('');
        }
      }
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to connect to server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function openReportFlow(type, category = '') {
    setReportIntent((prev) => ({
      type,
      category,
      version: prev.version + 1,
    }));
    setActiveTab('report');
    setTutorialOpen(false);
  }

  async function handleScanMatches() {
    setScanning(true);
    try {
      await api.scanMatches();
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not refresh matches.');
    } finally {
      setScanning(false);
    }
  }

  async function handleItemSubmitted(data) {
    await loadAll();
    if ((data?.matchesCreated || []).some((m) => m.overallScore >= 80)) {
      setActiveTab('claims');
    }
  }

  function handleVerifyMatchById(matchId) {
    const found = dashboard.matches.find((m) => m.id === matchId);
    if (found) {
      setActiveMatchForVerification(found);
    } else {
      setActiveTab('claims');
    }
  }

  async function handleUnlockStaff(e) {
    e.preventDefault();
    setStaffError('');
    setStaffBusy(true);
    try {
      await api.unlockStaffMode(staffPin);
      setStaffUnlocked(true);
      setStaffPin('');
      setStaffModalOpen(false);
      await loadAll();
    } catch (err) {
      setStaffError(err.message || 'Could not unlock Staff Mode.');
    } finally {
      setStaffBusy(false);
    }
  }

  async function handleLockStaff() {
    await api.lockStaffMode();
    setStaffUnlocked(false);
    setStaffModalOpen(false);
    if (activeTab === 'helpdesk') setActiveTab('home');
  }

  const unreadCount = dashboard.notifications.filter((n) => !n.read).length;

  return (
    <div className="app-shell">
      <Header
        health={health}
        staffUnlocked={staffUnlocked}
        onOpenTutorial={() => setTutorialOpen(true)}
        onToggleDrawer={() => setDrawerOpen((o) => !o)}
        onOpenStaffModal={() => {
          setStaffError('');
          loadAll();
          setStaffModalOpen(true);
        }}
      />

      {/* Minimal Plain-English Navigation (+ Helpdesk Console when Staff Mode active) */}
      <nav className="nav-tabs" aria-label="Primary navigation">
        <button
          className={`nav-tab ${activeTab === 'home' ? 'active' : ''}`}
          onClick={() => setActiveTab('home')}
        >
          <Home size={16} />
          Home
        </button>

        <button
          className={`nav-tab ${activeTab === 'find' ? 'active' : ''}`}
          onClick={() => setActiveTab('find')}
        >
          <Search size={16} />
          Find Items ({dashboard.items.filter((i) => !i.isArchived).length})
        </button>

        <button
          className={`nav-tab ${activeTab === 'report' ? 'active' : ''}`}
          onClick={() => setActiveTab('report')}
        >
          <FilePlus2 size={16} />
          Report Item
        </button>

        <button
          className={`nav-tab ${activeTab === 'claims' ? 'active' : ''}`}
          onClick={() => setActiveTab('claims')}
        >
          <Bell size={16} />
          My Claims &amp; Alerts
          {unreadCount > 0 && <span className="pill-badge indigo">{unreadCount}</span>}
        </button>

        {staffUnlocked && (
          <button
            className={`nav-tab ${activeTab === 'helpdesk' ? 'active' : ''}`}
            onClick={() => setActiveTab('helpdesk')}
          >
            <ShieldCheck size={16} />
            Helpdesk Console
          </button>
        )}
      </nav>

      {error && <div className="alert error">{error}</div>}

      {loading ? (
        <div className="panel">Loading Aurora Campus Lost &amp; Found...</div>
      ) : activeTab === 'home' ? (
        <HomeView
          items={dashboard.items}
          matches={dashboard.matches}
          searchQuery={searchQuery}
          selectedCategory={selectedCategory}
          onSearchChange={setSearchQuery}
          onCategoryChange={setSelectedCategory}
          onSearchSubmit={() => setActiveTab('find')}
          onSelectHeroAction={(t) => openReportFlow(t)}
          onStartVerification={(m) => setActiveMatchForVerification(m)}
          onOpenFindItems={() => setActiveTab('find')}
        />
      ) : activeTab === 'find' ? (
        <DetectiveFeed
          items={dashboard.items}
          matches={dashboard.matches}
          campusZones={health?.campusZones || []}
          zoneCounts={dashboard.zoneCounts || {}}
          searchQuery={searchQuery}
          selectedCategory={selectedCategory}
          selectedZone={selectedZone}
          highlightedItemId={highlightedItemId}
          onSearchChange={setSearchQuery}
          onCategoryChange={setSelectedCategory}
          onZoneChange={setSelectedZone}
          onClearHighlight={() => {
            setHighlightedItemId('');
            window.history.replaceState({}, '', '/');
          }}
          onStartVerification={(m) => setActiveMatchForVerification(m)}
          onScanMatches={handleScanMatches}
          onReportCounterpart={(type, cat) => openReportFlow(type, cat)}
          scanning={scanning}
        />
      ) : activeTab === 'report' ? (
        <ReportForm
          categories={health?.categories || []}
          campusZones={health?.campusZones || []}
          dropDesks={health?.dropDesks || []}
          meetupSpots={health?.meetupSpots || []}
          initialType={reportIntent.type}
          initialCategory={reportIntent.category}
          intentVersion={reportIntent.version}
          onOpenGuide={() => setTutorialOpen(true)}
          onOpenFindItems={(query) => {
            setSearchQuery(query || '');
            setActiveTab('find');
          }}
          onSubmitted={handleItemSubmitted}
        />
      ) : activeTab === 'helpdesk' && staffUnlocked ? (
        <HelpdeskConsole
          dropDesks={health?.dropDesks || []}
          onRefreshDashboard={loadAll}
        />
      ) : (
        <NotificationsRecovery
          items={dashboard.items}
          notifications={dashboard.notifications}
          matches={dashboard.matches}
          staffUnlocked={staffUnlocked}
          onOpenStaffModal={() => {
            setStaffError('');
            loadAll();
            setStaffModalOpen(true);
          }}
          onLockStaffMode={handleLockStaff}
          onRefresh={loadAll}
          onStartVerification={(m) => setActiveMatchForVerification(m)}
          onVerifyMatchById={handleVerifyMatchById}
        />
      )}

      {activeMatchForVerification && (
        <VerificationModal
          match={activeMatchForVerification}
          latestMatch={dashboard.matches.find((m) => m.id === activeMatchForVerification.id)}
          onClose={() => setActiveMatchForVerification(null)}
          onVerifiedOrUpdated={loadAll}
        />
      )}

      <HowItWorksModal
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
        onStartReport={(type) => openReportFlow(type)}
      />

      {staffModalOpen && (
        <div className="backdrop" onClick={() => setStaffModalOpen(false)}>
          <div className="modal" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="section-header" style={{ marginBottom: 10 }}>
              <h2 className="section-title">
                <KeyRound size={19} color="#4f46e5" />
                Staff / Helpdesk Mode
              </h2>
              <button className="btn btn-sm" onClick={() => setStaffModalOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {staffUnlocked ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="alert success" style={{ marginBottom: 0 }}>
                  Staff Mode is active in this session. Use the{' '}
                  <strong>Helpdesk Console</strong> tab or <strong>My Claims &amp; Alerts</strong>{' '}
                  to manage physical drop-offs, overrides, and CSV custody exports.
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      setStaffModalOpen(false);
                      setActiveTab('helpdesk');
                    }}
                  >
                    Open Helpdesk Console
                  </button>
                  <button className="btn btn-amber" onClick={handleLockStaff}>
                    <Lock size={15} /> Lock Staff Mode
                  </button>
                </div>
              </div>
            ) : !health?.staffOverrideConfigured ? (
              <div className="alert info" style={{ marginBottom: 0 }}>
                Staff Mode is disabled because <code>STAFF_OVERRIDE_PIN</code> is not configured in
                the server environment.
              </div>
            ) : (
              <form onSubmit={handleUnlockStaff}>
                <p style={{ margin: '0 0 12px', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  Restricted to Campus Security &amp; Helpdesk staff. Enter the configured{' '}
                  <code>STAFF_OVERRIDE_PIN</code> to unlock the Helpdesk Console.
                </p>
                {staffError && <div className="alert error">{staffError}</div>}
                <div className="field">
                  <label htmlFor="staff-pin-input">Staff PIN</label>
                  <input
                    id="staff-pin-input"
                    type="password"
                    required
                    value={staffPin}
                    onChange={(e) => setStaffPin(e.target.value)}
                    placeholder="Enter Helpdesk staff PIN"
                  />
                </div>
                <button className="btn btn-primary" type="submit" disabled={staffBusy} style={{ width: '100%' }}>
                  {staffBusy ? 'Verifying PIN...' : 'Unlock Staff Mode'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <AgentActivityDrawer
        open={drawerOpen}
        logs={dashboard.agentLogs}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
