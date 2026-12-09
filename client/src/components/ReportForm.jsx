import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  FileWarning,
  HelpCircle,
  Lock,
  MapPin,
  PackageCheck,
  Search,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { api } from '../api.js';
import { getNowIstDatetimeLocal } from '../constants.js';
import { compressImageFile } from '../utils/imageCompress.js';
import CameraCaptureModal from './CameraCaptureModal.jsx';
import { InlineReportChecklist } from './WhatToReportGuide.jsx';

const DRAFT_STORAGE_KEY = 'lfd_report_draft_v1';

function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function ReportForm({
  categories,
  campusZones,
  dropDesks = [],
  meetupSpots = [],
  initialType = 'lost',
  initialCategory = '',
  intentVersion = 0,
  onOpenGuide,
  onOpenFindItems,
  onSubmitted,
}) {
  const savedDraft = readDraft();

  const [type, setType] = useState(intentVersion > 0 ? initialType : savedDraft?.type || initialType);
  const [title, setTitle] = useState(savedDraft?.title || '');
  const [category, setCategory] = useState(
    initialCategory || savedDraft?.category || categories[0] || 'Identification Cards'
  );
  const [location, setLocation] = useState(
    savedDraft?.location || campusZones[0]?.name || 'Main Library (Central Block)'
  );
  const [occurredAt, setOccurredAt] = useState(
    savedDraft?.occurredAt || getNowIstDatetimeLocal()
  );
  const [estimatedValueInr, setEstimatedValueInr] = useState(
    savedDraft?.estimatedValueInr || ''
  );
  const [description, setDescription] = useState(savedDraft?.description || '');
  const [secretClues, setSecretClues] = useState('');
  const [reporterName, setReporterName] = useState(savedDraft?.reporterName || '');
  const [reporterContact, setReporterContact] = useState(savedDraft?.reporterContact || '');
  const [handoverMethod, setHandoverMethod] = useState(savedDraft?.handoverMethod || 'desk');
  const [pickupSpot, setPickupSpot] = useState(savedDraft?.pickupSpot || '');
  const [shareVerifiedContact, setShareVerifiedContact] = useState(
    savedDraft?.shareVerifiedContact ?? true
  );

  const fileInputRef = useRef(null);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [imageInfo, setImageInfo] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [precheck, setPrecheck] = useState({ possibleMatches: [], nearDuplicates: [] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [resultBanner, setResultBanner] = useState(null);

  useEffect(() => {
    if (intentVersion > 0) {
      setType(initialType || 'lost');
      if (initialCategory && categories.includes(initialCategory)) {
        setCategory(initialCategory);
      }
      setError('');
    }
  }, [initialType, initialCategory, intentVersion, categories]);

  useEffect(() => {
    if (handoverMethod === 'desk') {
      const valid = dropDesks.some((d) => d.name === pickupSpot);
      if (!valid) {
        setPickupSpot(dropDesks[0]?.name || 'Main Gate Security Desk (24x7 Campus Control Room)');
      }
    } else {
      const valid = meetupSpots.includes(pickupSpot);
      if (!valid) {
        setPickupSpot(meetupSpots[0] || 'Cafeteria / Food Court Entrance');
      }
    }
  }, [handoverMethod, dropDesks, meetupSpots, pickupSpot]);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  // Auto-save non-sensitive form fields to localStorage (never persisting secretClues)
  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          type,
          title,
          category,
          location,
          occurredAt,
          estimatedValueInr,
          description,
          reporterName,
          reporterContact,
          handoverMethod,
          pickupSpot,
          shareVerifiedContact,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    type,
    title,
    category,
    location,
    occurredAt,
    estimatedValueInr,
    description,
    reporterName,
    reporterContact,
    handoverMethod,
    pickupSpot,
    shareVerifiedContact,
  ]);

  // Debounced Pre-Submit Duplicate & Instant Match Check
  useEffect(() => {
    if (title.trim().length < 4) {
      setPrecheck({ possibleMatches: [], nearDuplicates: [] });
      return undefined;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await api.precheckItem({
          type,
          title: title.trim(),
          category,
          description: description.trim(),
          location,
          occurredAt,
        });
        setPrecheck({
          possibleMatches: res.possibleMatches || [],
          nearDuplicates: res.nearDuplicates || [],
        });
      } catch {
        // Non-blocking check
      }
    }, 550);

    return () => clearTimeout(timer);
  }, [type, title, category, description, location, occurredAt]);

  async function processSelectedFile(file) {
    setError('');
    setImageInfo('');
    if (!file) {
      setImageFile(null);
      setImagePreview('');
      return;
    }

    try {
      const res = await compressImageFile(file);
      if (res.file.size > 5 * 1024 * 1024) {
        setError('Compressed image still exceeds the 5 MB limit.');
        return;
      }
      setImageFile(res.file);
      setImagePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(res.file);
      });
      setImageInfo(
        res.compressed
          ? `Optimized ${res.originalKb} KB → ${res.finalKb} KB`
          : `${res.file.name} (${res.finalKb} KB)`
      );
    } catch (err) {
      setError(err.message || 'Invalid image file.');
    }
  }

  function handleFileChange(e) {
    processSelectedFile(e.target.files?.[0] || null);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) processSelectedFile(dropped);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setResultBanner(null);

    if (title.trim().length < 3) {
      setError('Item name must be at least 3 characters.');
      return;
    }
    if (description.trim().length < 8) {
      setError('Public description must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('type', type);
      fd.append('title', title.trim());
      fd.append('category', category);
      fd.append('location', location);
      fd.append('occurredAt', occurredAt);
      fd.append('estimatedValueInr', estimatedValueInr);
      fd.append('description', description.trim());
      fd.append('secretClues', secretClues.trim());
      fd.append('reporterName', reporterName.trim());
      fd.append('reporterContact', reporterContact.trim());
      if (type === 'found') {
        fd.append('handoverMethod', handoverMethod);
        fd.append('pickupSpot', pickupSpot);
        fd.append('shareVerifiedContact', String(shareVerifiedContact));
      }
      if (imageFile) {
        fd.append('image', imageFile);
      }

      const data = await api.submitItem(fd);
      setResultBanner({
        item: data.item,
        matchesCount: data.matchesCreated?.length || 0,
        strongMatchCount: (data.matchesCreated || []).filter((m) => m.overallScore >= 80).length,
        privacyMasked: data.intakeSummary?.privacyMasked,
        aiAnalysisStatus: data.intakeSummary?.aiAnalysisStatus,
        aiError: data.intakeSummary?.aiError,
      });

      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setTitle('');
      setDescription('');
      setSecretClues('');
      setEstimatedValueInr('');
      setImageFile(null);
      setImagePreview('');
      setImageInfo('');
      setPrecheck({ possibleMatches: [], nearDuplicates: [] });

      await onSubmitted(data);
    } catch (err) {
      setError(err.message || 'Could not submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="form-layout">
      <form className="panel" onSubmit={handleSubmit}>
        <div className="section-header" style={{ marginBottom: 14 }}>
          <h2 className="section-title">
            {type === 'lost' ? 'Report a Missing Item' : 'Report a Found Item'}
          </h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="pill-badge">Draft auto-saved</span>
            <button type="button" className="btn btn-sm btn-soft-indigo" onClick={onOpenGuide}>
              <HelpCircle size={14} /> How It Works
            </button>
          </div>
        </div>

        <div className="type-toggle">
          <button
            type="button"
            className={`type-btn lost ${type === 'lost' ? 'active' : ''}`}
            onClick={() => setType('lost')}
          >
            <FileWarning size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            I Lost Something
          </button>
          <button
            type="button"
            className={`type-btn found ${type === 'found' ? 'active' : ''}`}
            onClick={() => setType('found')}
          >
            <PackageCheck size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            I Found Something
          </button>
        </div>

        {error && <div className="alert error">{error}</div>}

        {/* Pre-Submit Instant Match / Duplicate Banner */}
        {(precheck.possibleMatches.length > 0 || precheck.nearDuplicates.length > 0) && (
          <div className="alert info">
            {precheck.possibleMatches.length > 0 && (
              <div style={{ marginBottom: precheck.nearDuplicates.length ? 8 : 0 }}>
                <strong>
                  Wait — someone already reported a similar{' '}
                  {type === 'lost' ? 'found' : 'lost'} item ({precheck.possibleMatches[0].score}%
                  match):
                </strong>{' '}
                &ldquo;{precheck.possibleMatches[0].publicTitle}&rdquo; near{' '}
                {precheck.possibleMatches[0].location}. Is this it?
              </div>
            )}
            {precheck.nearDuplicates.length > 0 && (
              <div>
                <strong>Possible duplicate:</strong> &ldquo;
                {precheck.nearDuplicates[0].publicTitle}&rdquo; was already listed near{' '}
                {precheck.nearDuplicates[0].location}.
              </div>
            )}
            {onOpenFindItems && (
              <button
                type="button"
                className="btn btn-sm btn-soft-indigo"
                style={{ marginTop: 8 }}
                onClick={() => onOpenFindItems(title.trim())}
              >
                <Search size={13} /> View Existing Items
              </button>
            )}
          </div>
        )}

        {resultBanner && (
          <div className="alert success">
            <strong>Report saved!</strong>{' '}
            {resultBanner.privacyMasked && 'Sensitive details were automatically masked. '}
            {resultBanner.strongMatchCount > 0
              ? `Strong Match (80%+) found! Check My Claims & Alerts or Find Items to verify ownership and unlock pickup.`
              : resultBanner.matchesCount > 0
                ? `Found ${resultBanner.matchesCount} possible match(es) — check Find Items to verify!`
                : 'We will alert you in My Claims & Alerts as soon as a match appears.'}
            {resultBanner.aiAnalysisStatus !== 'COMPLETED' && resultBanner.aiError && (
              <div style={{ marginTop: 4, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Note: {resultBanner.aiError} Saved and indexed using your submitted fields.
              </div>
            )}
          </div>
        )}

        <div className="field-grid">
          <div className="field">
            <label htmlFor="item-category">Category *</label>
            <select
              id="item-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span className="field-hint">Helps match your item with the right reports.</span>
          </div>

          <div className="field">
            <label htmlFor="item-location">Campus Location *</label>
            <select
              id="item-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            >
              {campusZones.map((z) => (
                <option key={z.id} value={z.name}>
                  {z.name}
                </option>
              ))}
            </select>
            <span className="field-hint">Where the item was last seen or found.</span>
          </div>
        </div>

        <div className="field">
          <label htmlFor="item-title">Item Name *</label>
          <input
            id="item-title"
            required
            minLength={3}
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              type === 'lost'
                ? 'e.g., Black OnePlus Earbuds Case or Blue Aurora Student ID'
                : 'e.g., Found Brown Leather Wallet near Cafeteria'
            }
          />
          <span className="field-hint">
            Short public title anyone on campus can recognize.
          </span>
        </div>

        <div className="field-grid">
          <div className="field">
            <label htmlFor="item-time">Date &amp; Time (IST) *</label>
            <input
              id="item-time"
              type="datetime-local"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
            />
            <span className="field-hint">Approximate time is completely fine.</span>
          </div>

          <div className="field">
            <label htmlFor="item-value">Approximate Value (₹ INR, optional)</label>
            <input
              id="item-value"
              type="number"
              min="0"
              max="10000000"
              value={estimatedValueInr}
              onChange={(e) => setEstimatedValueInr(e.target.value)}
              placeholder="e.g., 1500"
            />
            <span className="field-hint">Leave blank if unsure or low monetary value.</span>
          </div>
        </div>

        <div className="field">
          <label htmlFor="item-desc">Public Description *</label>
          <textarea
            id="item-desc"
            required
            minLength={8}
            maxLength={1200}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe color, brand, size, and general surroundings."
          />
          <span className="field-hint">
            Public description: what anyone can see (never type full ID numbers, emails, or phone numbers).
          </span>
        </div>

        <div className="secret-box">
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="item-secret">
              <Lock size={14} color="#4f46e5" />
              Private Clue (Vaulted — Used to Verify the Owner)
            </label>
            <textarea
              id="item-secret"
              rows={2}
              maxLength={600}
              value={secretClues}
              onChange={(e) => setSecretClues(e.target.value)}
              placeholder="e.g., Has a faded Spider-Man sticker on the back and a library slip inside"
            />
            <span className="field-hint" style={{ color: '#4338ca' }}>
              Private clue: something only the owner knows, never full ID numbers or passwords. Never shown publicly or saved in drafts.
            </span>
          </div>
        </div>

        {type === 'found' && (
          <div className="guide-box" style={{ background: '#f0fdfa', borderColor: '#99f6e4' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <MapPin size={15} color="#0d9488" />
              <strong style={{ fontSize: '0.88rem', color: '#0d9488' }}>
                Where Can the Verified Owner Collect This? (Locked Until Verified)
              </strong>
            </div>

            <div className="type-toggle" style={{ marginBottom: 10 }}>
              <button
                type="button"
                className={`type-btn found ${handoverMethod === 'desk' ? 'active' : ''}`}
                onClick={() => setHandoverMethod('desk')}
                style={{ fontSize: '0.82rem', padding: 9 }}
              >
                I dropped it at a Campus Helpdesk
              </button>
              <button
                type="button"
                className={`type-btn found ${handoverMethod === 'meetup' ? 'active' : ''}`}
                onClick={() => setHandoverMethod('meetup')}
                style={{ fontSize: '0.82rem', padding: 9 }}
              >
                I have it with me (Direct Campus Meetup)
              </button>
            </div>

            <div className="field" style={{ marginBottom: 8 }}>
              <label htmlFor="pickup-spot">
                {handoverMethod === 'desk'
                  ? 'Select Campus Drop-off Desk *'
                  : 'Select Public Campus Meetup Spot *'}
              </label>
              <select
                id="pickup-spot"
                value={pickupSpot}
                onChange={(e) => setPickupSpot(e.target.value)}
              >
                {handoverMethod === 'desk'
                  ? dropDesks.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name} ({d.hours})
                      </option>
                    ))
                  : meetupSpots.map((spot) => (
                      <option key={spot} value={spot}>
                        {spot}
                      </option>
                    ))}
              </select>
              <span className="field-hint">
                Exact pickup location stays hidden until the owner verifies your private clue.
              </span>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.81rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={shareVerifiedContact}
                onChange={(e) => setShareVerifiedContact(e.target.checked)}
              />
              Allow verified owner to reveal my campus email/phone after passing verification
            </label>
          </div>
        )}

        <div className="field-grid">
          <div className="field">
            <label htmlFor="reporter-name">Your Name</label>
            <input
              id="reporter-name"
              maxLength={60}
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
              placeholder="e.g., Priya Nair"
            />
            <span className="field-hint">First name or campus nickname is fine.</span>
          </div>

          <div className="field">
            <label htmlFor="reporter-contact">Campus Contact (Locked Until Verified)</label>
            <input
              id="reporter-contact"
              maxLength={100}
              value={reporterContact}
              onChange={(e) => setReporterContact(e.target.value)}
              placeholder="e.g., priya@aurora.edu.in"
            />
            <span className="field-hint">
              Never shown publicly — only used for private match alerts or verified handover.
            </span>
          </div>
        </div>

        {/* One-Tap Mobile Camera + Drag-and-Drop Image Upload with Client Compression */}
        <div className="field">
          <label htmlFor="item-image">
            <Upload size={14} /> Photo of Item (Optional — JPEG, PNG, or WEBP, auto-compressed)
          </label>
          <div
            className={`upload-zone ${dragActive ? 'drag-active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              id="item-image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
              <label htmlFor="item-image" className="btn btn-sm btn-soft-indigo" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Choose or Drop Photo
              </label>
              <button
                type="button"
                className="btn btn-sm btn-teal"
                onClick={() => setCameraOpen(true)}
              >
                <Camera size={14} /> Take Photo (Camera)
              </button>
            </div>

            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {imageInfo || 'Drag & drop an image here, or open Camera to snap a live photo'}
            </div>

            {imagePreview && (
              <img src={imagePreview} alt="Upload preview" className="upload-preview" />
            )}
          </div>
        </div>

        <button
          className="btn btn-primary"
          type="submit"
          disabled={submitting}
          style={{ width: '100%', padding: '12px 16px', fontSize: '0.95rem' }}
        >
          <Send size={15} />
          {submitting
            ? 'Checking for Matches...'
            : type === 'lost'
              ? 'Submit Lost Item Report'
              : 'Submit Found Item Report'}
        </button>
      </form>

      <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <InlineReportChecklist category={category} />

        <div className="panel" style={{ padding: 18 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 7 }}>
            <ShieldCheck size={17} color="#0d9488" />
            Safe Handover &amp; Privacy
          </h3>
          <ul className="guide-list">
            <li>Your Private Clue is vaulted server-side and generates targeted owner questions.</li>
            <li>Email addresses, phone numbers, and ID digits are never shown on public cards.</li>
            <li>Pickup location, QR pass, and Safe Handover Chat unlock only after verification.</li>
          </ul>
        </div>
      </aside>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptureFile={(capturedFile) => processSelectedFile(capturedFile)}
        onFallbackToFiles={() => fileInputRef.current?.click()}
      />
    </div>
  );
}
