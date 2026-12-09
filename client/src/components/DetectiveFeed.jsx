import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  EyeOff,
  FileWarning,
  Lock,
  MapPin,
  PackageCheck,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import {
  CATEGORY_PILLS,
  formatInr,
  getFriendlyMatchLabel,
  getFriendlyStatus,
  getShortCategoryLabel,
} from '../constants.js';
import CampusZoneMap from './CampusZoneMap.jsx';
import ShareAlertModal from './ShareAlertModal.jsx';

export default function DetectiveFeed({
  items,
  matches,
  campusZones = [],
  zoneCounts = {},
  searchQuery,
  selectedCategory,
  selectedZone,
  highlightedItemId,
  onSearchChange,
  onCategoryChange,
  onZoneChange,
  onClearHighlight,
  onStartVerification,
  onScanMatches,
  onReportCounterpart,
  scanning,
}) {
  const [typeFilter, setTypeFilter] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [shareItem, setShareItem] = useState(null);

  const archivedCount = useMemo(
    () => items.filter((i) => i.isArchived).length,
    [items]
  );

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      const cat = m.lostItem?.category || m.foundItem?.category;
      if (selectedCategory !== 'All' && cat !== selectedCategory) return false;
      if (
        selectedZone !== 'All' &&
        m.lostItem?.location !== selectedZone &&
        m.foundItem?.location !== selectedZone
      ) {
        return false;
      }
      if (!q) return true;
      const text = `${m.lostItem?.publicTitle || ''} ${m.foundItem?.publicTitle || ''} ${
        m.lostItem?.location || ''
      } ${m.foundItem?.location || ''} ${m.matchReasons.join(' ')}`.toLowerCase();
      return text.includes(q);
    });
  }, [matches, searchQuery, selectedCategory, selectedZone]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (highlightedItemId && item.id !== highlightedItemId) return false;
      if (!showArchived && item.isArchived) return false;
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (selectedZone !== 'All' && item.location !== selectedZone) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!q) return true;
      const text = `${item.publicTitle} ${item.publicDescription} ${item.location} ${item.category}`.toLowerCase();
      return text.includes(q);
    });
  }, [items, searchQuery, selectedCategory, selectedZone, typeFilter, showArchived, highlightedItemId]);

  const emptyMatchInsight = useMemo(() => {
    const pool =
      selectedCategory === 'All'
        ? items
        : items.filter((i) => i.category === selectedCategory);
    const lostInPool = pool.filter((i) => i.type === 'lost' && i.status !== 'Returned').length;
    const foundInPool = pool.filter((i) => i.type === 'found' && i.status !== 'Returned').length;
    const label = selectedCategory === 'All' ? 'this view' : getShortCategoryLabel(selectedCategory);

    if (searchQuery.trim()) {
      return {
        reason: `No matches matched "${searchQuery.trim()}"${
          selectedCategory !== 'All' ? ` in ${label}` : ''
        }.`,
        suggestedType: lostInPool > foundInPool ? 'found' : 'lost',
        ctaLabel: lostInPool > foundInPool ? 'Report Found Item' : 'Report Missing Item',
      };
    }

    if (lostInPool === 0 && foundInPool > 0) {
      return {
        reason: `There ${foundInPool === 1 ? 'is' : 'are'} ${foundInPool} found item(s) in ${label}, and no lost report yet to pair with.`,
        suggestedType: 'lost',
        ctaLabel: 'Report Missing Item',
      };
    }

    if (foundInPool === 0 && lostInPool > 0) {
      return {
        reason: `There ${lostInPool === 1 ? 'is' : 'are'} ${lostInPool} lost report(s) in ${label}, waiting for a matching found item.`,
        suggestedType: 'found',
        ctaLabel: 'Report Found Item',
      };
    }

    return {
      reason: `No matching pairs found in ${label} yet.`,
      suggestedType: 'lost',
      ctaLabel: 'Report Missing Item',
    };
  }, [items, selectedCategory, searchQuery]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Highlighted Shared Alert Notice */}
      {highlightedItemId && (
        <div className="alert info" style={{ marginBottom: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span>Showing shared campus alert item <code>{highlightedItemId}</code>.</span>
          <button type="button" className="btn btn-sm" onClick={onClearHighlight}>
            View All Campus Items
          </button>
        </div>
      )}

      {/* Interactive Campus Zone Map */}
      <CampusZoneMap
        campusZones={campusZones}
        zoneCounts={zoneCounts}
        selectedZone={selectedZone}
        onSelectZone={onZoneChange}
      />

      {/* Simple Search & Filter Bar */}
      <div className="search-panel">
        <div className="search-row">
          <div className="search-box">
            <Search size={17} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search found items by name, color, or campus location..."
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            style={{
              padding: '10px 12px',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              color: 'var(--text)',
              fontSize: '0.88rem',
            }}
            aria-label="Filter by lost or found"
          >
            <option value="all">All Items (Lost &amp; Found)</option>
            <option value="found">Found Items Only</option>
            <option value="lost">Lost Reports Only</option>
          </select>

          <button className="btn btn-soft-indigo" onClick={onScanMatches} disabled={scanning}>
            <RefreshCw size={15} />
            {scanning ? 'Checking Matches...' : 'Refresh Matches'}
          </button>
        </div>

        <div className="chip-row" role="group" aria-label="Category filter">
          {CATEGORY_PILLS.map((pill) => (
            <button
              key={pill.key}
              type="button"
              className={`chip ${selectedCategory === pill.key ? 'active' : ''}`}
              onClick={() => onCategoryChange(pill.key)}
            >
              {pill.label}
            </button>
          ))}

          {archivedCount > 0 && (
            <button
              type="button"
              className={`chip ${showArchived ? 'active' : ''}`}
              onClick={() => setShowArchived((s) => !s)}
            >
              <Archive size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
              {showArchived ? 'Hide Archived' : `Show Archived (${archivedCount})`}
            </button>
          )}
        </div>
      </div>

      {/* Matches Section */}
      <section>
        <div className="section-header">
          <h2 className="section-title">
            Suggested Matches ({filteredMatches.length})
          </h2>
        </div>

        {filteredMatches.length === 0 ? (
          <div className="empty-match-card">
            <strong style={{ fontSize: '0.96rem' }}>No Matches Shown Right Now</strong>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              {emptyMatchInsight.reason}
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <button
                className={`btn ${emptyMatchInsight.suggestedType === 'lost' ? 'btn-amber' : 'btn-teal'} btn-sm`}
                onClick={() =>
                  onReportCounterpart(
                    emptyMatchInsight.suggestedType,
                    selectedCategory === 'All' ? '' : selectedCategory
                  )
                }
              >
                {emptyMatchInsight.suggestedType === 'lost' ? (
                  <FileWarning size={14} />
                ) : (
                  <PackageCheck size={14} />
                )}
                {emptyMatchInsight.ctaLabel}
              </button>

              <button
                className="btn btn-soft-indigo btn-sm"
                onClick={onScanMatches}
                disabled={scanning}
              >
                <RefreshCw size={14} />
                {scanning ? 'Checking...' : 'Refresh Matches'}
              </button>

              {(searchQuery || selectedCategory !== 'All' || selectedZone !== 'All') && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    onSearchChange('');
                    onCategoryChange('All');
                    onZoneChange('All');
                  }}
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="matches-grid">
            {filteredMatches.map((m) => (
              <article key={m.id} className="match-card">
                <div className="match-top">
                  <span className="pill-badge indigo">
                    {getFriendlyMatchLabel(m.overallScore)}
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pill-badge">
                      {getShortCategoryLabel(m.lostItem?.category)}
                    </span>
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

                <div className="match-pair">
                  <div className="pair-box lost">
                    <span className="pill-badge amber">Lost Report</span>
                    <h4>{m.lostItem?.publicTitle}</h4>
                    <div className="pair-meta">
                      <span>
                        <MapPin size={12} /> {m.lostItem?.location}
                      </span>
                      <span>
                        <Clock size={12} /> {m.lostItem?.occurredAtIst}
                      </span>
                      {m.lostItem?.privacyMasked && (
                        <span style={{ color: 'var(--indigo)' }}>
                          <EyeOff size={12} /> Sensitive details hidden
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pair-box found">
                    <span className="pill-badge teal">Found Item</span>
                    <h4>{m.foundItem?.publicTitle}</h4>
                    <div className="pair-meta">
                      <span>
                        <MapPin size={12} /> {m.foundItem?.location}
                      </span>
                      <span>
                        <Clock size={12} /> {m.foundItem?.occurredAtIst}
                      </span>
                      {m.foundItem?.privacyMasked && (
                        <span style={{ color: 'var(--indigo)' }}>
                          <EyeOff size={12} /> Sensitive details hidden
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="reason-summary">
                  <strong>Why it matched:</strong> {m.matchReasons.slice(0, 3).join(' • ')}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {m.isReturned ? (
                    <span className="pill-badge teal">
                      <CheckCircle2 size={13} /> Returned to Owner
                    </span>
                  ) : m.isVerified ? (
                    <span className="pill-badge teal">
                      <ShieldCheck size={13} />
                      {m.handoffUnlocked
                        ? `Verified • Pickup Code: ${m.pickupCode}`
                        : 'Verified — Pickup details locked to owner'}
                    </span>
                  ) : m.escalatedToHelpdesk ? (
                    <span className="pill-badge rose">
                      <AlertTriangle size={13} /> Locked (3/3 tries) — Visit Campus Helpdesk
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Lock size={13} />
                      {m.attemptsRemaining ?? 3} of {m.maxAttempts ?? 3} verification tries left
                    </span>
                  )}

                  {!m.isReturned && !m.isVerified && (
                    <button
                      className={`btn btn-sm ${m.escalatedToHelpdesk ? '' : 'btn-primary'}`}
                      onClick={() => onStartVerification(m)}
                    >
                      <ShieldCheck size={14} />
                      {m.escalatedToHelpdesk ? 'Helpdesk Info' : 'Claim This Item'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Public Browse Items */}
      <section>
        <div className="section-header">
          <h2 className="section-title">All Campus Items ({filteredItems.length})</h2>
        </div>

        {filteredItems.length === 0 ? (
          <div className="empty-match-card" style={{ marginBottom: 0 }}>
            <strong style={{ fontSize: '0.96rem' }}>
              {items.length === 0
                ? 'No items reported yet'
                : 'No items match your current filter'}
            </strong>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              {items.length === 0
                ? 'Be the first to report a lost or found item on campus.'
                : 'Try clearing your search or choosing another category or zone.'}
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-amber btn-sm"
                onClick={() =>
                  onReportCounterpart('lost', selectedCategory === 'All' ? '' : selectedCategory)
                }
              >
                <FileWarning size={14} /> Report Lost Item
              </button>
              <button
                type="button"
                className="btn btn-teal btn-sm"
                onClick={() =>
                  onReportCounterpart('found', selectedCategory === 'All' ? '' : selectedCategory)
                }
              >
                <PackageCheck size={14} /> Report Found Item
              </button>
            </div>
          </div>
        ) : (
          <div className="items-grid">
            {filteredItems.map((item) => {
              const val = formatInr(item.estimatedValueInr);
              return (
                <article key={item.id} className="item-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`pill-badge ${item.type === 'lost' ? 'amber' : 'teal'}`}>
                      {item.type === 'lost' ? 'Lost Item' : 'Found Item'}
                    </span>
                    <span className="pill-badge">{item.lifecycleStatus || getFriendlyStatus(item.status)}</span>
                  </div>

                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt={item.publicTitle}
                      className="item-thumb"
                      loading="lazy"
                    />
                  )}

                  <div>
                    <span style={{ fontSize: '0.78rem', color: 'var(--indigo)', fontWeight: 600 }}>
                      {getShortCategoryLabel(item.category)}
                    </span>
                    <h3 className="item-title">{item.publicTitle}</h3>
                  </div>

                  <p className="item-desc">{item.publicDescription}</p>

                  {item.privacyMasked && (
                    <div className="pill-badge indigo" style={{ alignSelf: 'flex-start' }}>
                      <EyeOff size={12} />
                      Private ID details masked
                    </div>
                  )}

                  <div className="meta-row">
                    <span>
                      <MapPin size={12} /> {item.location}
                    </span>
                    <span>
                      <Clock size={12} /> {item.occurredAtIst}
                    </span>
                    {val && <span>Est. Value: {val}</span>}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                    <span style={{ fontSize: '0.77rem', color: 'var(--text-muted)' }}>
                      Reported by {item.reporterName} • Campus Helpdesk
                    </span>
                    {item.type === 'lost' && item.status !== 'Returned' && !item.isArchived && (
                      <button
                        type="button"
                        className="btn btn-sm btn-soft-indigo"
                        onClick={() => setShareItem(item)}
                      >
                        <Share2 size={13} /> Share Alert
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {shareItem && <ShareAlertModal item={shareItem} onClose={() => setShareItem(null)} />}
    </div>
  );
}
