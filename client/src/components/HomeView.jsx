import React from 'react';
import {
  ArrowRight,
  FileWarning,
  MapPin,
  PackageCheck,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  CATEGORY_PILLS,
  getFriendlyMatchLabel,
  getFriendlyStatus,
  getShortCategoryLabel,
} from '../constants.js';
import { CollapsibleHowItWorks } from './HowItWorksSection.jsx';

export default function HomeView({
  items,
  matches,
  searchQuery,
  selectedCategory,
  onSearchChange,
  onCategoryChange,
  onSearchSubmit,
  onSelectHeroAction,
  onStartVerification,
  onOpenFindItems,
}) {
  const readyMatches = matches.filter((m) => !m.isReturned).slice(0, 2);

  function handleFormSubmit(e) {
    e.preventDefault();
    onSearchSubmit();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Quick-Action Hero */}
      <section className="hero-section" aria-label="Quick actions">
        <div className="hero-intro">
          <h2>Lost or found something on campus?</h2>
          <p>
            Report an item in seconds or search items handed in across Aurora University, Bhongir.
          </p>
        </div>

        <div className="hero-cards">
          <button
            type="button"
            className="hero-action-card lost"
            onClick={() => onSelectHeroAction('lost')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="hero-card-icon lost">
                <FileWarning size={24} />
              </div>
              <div>
                <h3>I Lost Something</h3>
                <p>Report a missing item or check matches</p>
              </div>
            </div>
            <ArrowRight size={20} color="#b45309" />
          </button>

          <button
            type="button"
            className="hero-action-card found"
            onClick={() => onSelectHeroAction('found')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="hero-card-icon found">
                <PackageCheck size={24} />
              </div>
              <div>
                <h3>I Found Something</h3>
                <p>Log a found item to help return it</p>
              </div>
            </div>
            <ArrowRight size={20} color="#0d9488" />
          </button>
        </div>

        {/* Search & Find Bar directly below hero cards */}
        <form className="search-panel" onSubmit={handleFormSubmit}>
          <div className="search-row">
            <div className="search-box">
              <Search size={17} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search found items by name, color, or campus location..."
                aria-label="Search found items by name, color, or campus location"
              />
            </div>
            <button type="submit" className="btn btn-primary">
              Search Items
            </button>
          </div>

          <div className="chip-row" role="group" aria-label="Quick category filter">
            {CATEGORY_PILLS.map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`chip ${selectedCategory === pill.key ? 'active' : ''}`}
                onClick={() => {
                  onCategoryChange(pill.key);
                  onOpenFindItems();
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </form>
      </section>

      {/* Collapsible 3-step Tutorial */}
      <CollapsibleHowItWorks />

      {/* Ready-to-Verify Matches OR Fresh Deployment Empty State */}
      {items.length === 0 ? (
        <section className="empty-match-card" style={{ marginBottom: 0 }}>
          <strong style={{ fontSize: '0.98rem' }}>No items reported yet</strong>
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
            Be the first to report a lost or found item on campus. As soon as reports arrive, our
            matching system automatically checks for high-confidence pairs.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-amber btn-sm"
              onClick={() => onSelectHeroAction('lost')}
            >
              <FileWarning size={14} /> Report Lost Item
            </button>
            <button
              type="button"
              className="btn btn-teal btn-sm"
              onClick={() => onSelectHeroAction('found')}
            >
              <PackageCheck size={14} /> Report Found Item
            </button>
          </div>
        </section>
      ) : (
        readyMatches.length > 0 && (
          <section>
            <div className="section-header">
              <h3 className="section-title">Possible Matches Ready to Verify</h3>
              <button
                type="button"
                className="btn btn-sm btn-soft-indigo"
                onClick={onOpenFindItems}
              >
                View All Items <ArrowRight size={14} />
              </button>
            </div>

            <div className="matches-grid" style={{ marginBottom: 0 }}>
              {readyMatches.map((m) => (
                <article key={m.id} className="match-card">
                  <div className="match-top">
                    <span className="pill-badge indigo">
                      {getFriendlyMatchLabel(m.overallScore)}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <span className="pill-badge">
                        {getShortCategoryLabel(m.lostItem?.category)}
                      </span>
                      <span
                        className={`pill-badge ${
                          m.isVerified ? 'teal' : m.escalatedToHelpdesk ? 'rose' : 'amber'
                        }`}
                      >
                        {getFriendlyStatus(m.status)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <strong style={{ fontSize: '0.96rem' }}>
                      {m.foundItem?.publicTitle}
                    </strong>
                    <div style={{ fontSize: '0.83rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      <MapPin size={13} style={{ verticalAlign: 'text-bottom' }} />{' '}
                      Found at {m.foundItem?.location} • Lost near {m.lostItem?.location}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.79rem', color: 'var(--text-muted)' }}>
                      {m.isVerified
                        ? 'Verified — check My Claims & Alerts for pickup code'
                        : 'Private details protected until verified'}
                    </span>
                    {!m.isVerified && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onStartVerification(m)}
                      >
                        <ShieldCheck size={14} />
                        Claim This Item
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )
      )}
    </div>
  );
}
