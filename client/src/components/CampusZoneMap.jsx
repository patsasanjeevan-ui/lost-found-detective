import React from 'react';
import { MapPin } from 'lucide-react';

const SVG_POSITIONS = {
  'parking-lot': { x: 55, y: 58, labelY: 25 },
  'computer-lab': { x: 180, y: 52, labelY: -18 },
  'block-a': { x: 95, y: 125, labelY: 25 },
  'block-b': { x: 310, y: 105, labelY: 25 },
  'main-library': { x: 205, y: 168, labelY: 25 },
  'security-desk': { x: 75, y: 220, labelY: 25 },
  auditorium: { x: 345, y: 195, labelY: 25 },
  cafeteria: { x: 220, y: 255, labelY: 25 },
  'sports-complex': { x: 350, y: 315, labelY: 25 },
  'hostel-block': { x: 100, y: 335, labelY: 25 },
};

export default function CampusZoneMap({
  campusZones = [],
  zoneCounts = {},
  selectedZone,
  onSelectZone,
}) {
  if (!campusZones.length) return null;

  return (
    <section className="panel" style={{ padding: '16px 18px' }} aria-label="Interactive campus zone filter">
      <div className="section-header" style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MapPin size={17} color="#4f46e5" />
          <strong style={{ fontSize: '0.95rem' }}>
            Campus Zone Map — Unclaimed Found Items
          </strong>
        </div>

        {selectedZone !== 'All' && (
          <button
            type="button"
            className="btn btn-sm btn-soft-indigo"
            onClick={() => onSelectZone('All')}
          >
            Show All Zones
          </button>
        )}
      </div>

      {/* Lightweight Interactive SVG + Node Grid Map */}
      <div className="campus-map-wrap">
        <svg
          viewBox="0 0 430 390"
          className="campus-map-svg"
          role="img"
          aria-label="Aurora University Bhongir campus zone layout"
        >
          {/* Subtle campus pathways */}
          <rect x="10" y="10" width="410" height="370" rx="14" fill="#f8fafc" stroke="#e2e8f0" />
          <line x1="55" y1="58" x2="180" y2="52" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="4 4" />
          <line x1="180" y1="52" x2="310" y2="105" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="4 4" />
          <line x1="95" y1="125" x2="205" y2="168" stroke="#cbd5e1" strokeWidth="2" />
          <line x1="205" y1="168" x2="345" y2="195" stroke="#cbd5e1" strokeWidth="2" />
          <line x1="205" y1="168" x2="220" y2="255" stroke="#cbd5e1" strokeWidth="2" />
          <line x1="220" y1="255" x2="350" y2="315" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="4 4" />
          <line x1="75" y1="220" x2="100" y2="335" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="4 4" />

          {campusZones.map((zone) => {
            const count = zoneCounts[zone.name] || 0;
            const isSelected = selectedZone === zone.name;
            const pos = SVG_POSITIONS[zone.id] || { x: zone.x, y: zone.y, labelY: 25 };
            return (
              <g
                key={zone.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                onClick={() => onSelectZone(isSelected ? 'All' : zone.name)}
                style={{ cursor: 'pointer' }}
              >
                <circle
                  r={isSelected ? 15 : 12}
                  fill={isSelected ? '#4f46e5' : count > 0 ? '#0d9488' : '#ffffff'}
                  stroke={isSelected ? '#312e81' : count > 0 ? '#0f766e' : '#94a3b8'}
                  strokeWidth="2"
                />
                <text
                  y="4"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill={isSelected || count > 0 ? '#ffffff' : '#64748b'}
                >
                  {count}
                </text>
                <text
                  y={pos.labelY}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight={isSelected ? '700' : '600'}
                  fill={isSelected ? '#4f46e5' : '#334155'}
                >
                  {zone.shortName}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="campus-zone-pills">
          {campusZones.map((zone) => {
            const count = zoneCounts[zone.name] || 0;
            const isSelected = selectedZone === zone.name;
            return (
              <button
                key={zone.id}
                type="button"
                className={`zone-pill ${isSelected ? 'active' : ''}`}
                onClick={() => onSelectZone(isSelected ? 'All' : zone.name)}
              >
                <span>{zone.shortName}</span>
                <span className={`pill-badge ${count > 0 ? 'teal' : ''}`}>{count}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
