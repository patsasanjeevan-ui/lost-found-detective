import React from 'react';
import { CheckCircle2, HelpCircle, Lock, ShieldAlert } from 'lucide-react';

export const CATEGORY_REPORT_GUIDES = {
  'Identification Cards': {
    publicChecklist: [
      'Card type (Student ID, Aadhaar, PAN, Driving Licence — never type the full ID number publicly)',
      'Holder sleeve or lanyard color (e.g., "blue Aurora lanyard in clear pouch")',
      'Campus zone & approximate IST time',
    ],
    privateChecklist: [
      'Last 4 digits of ID / Roll number only (never full government ID or passwords)',
      'Department, batch year, or birth month printed on the card',
      'Hidden sticker, punch mark, or reverse-side detail',
    ],
    examplePublic: 'Blue Aurora Student ID card in transparent sleeve near Academic Block A',
    exampleSecret: 'Last 4 digits 0512, B.Tech CSE 2024, small NASA sticker on back of sleeve',
  },
  'Electronic Devices': {
    publicChecklist: [
      'Device type, brand & primary color (e.g., "Matte black OnePlus earbuds case")',
      'General campus block & approximate IST time',
      'Visible case color or cable type',
    ],
    privateChecklist: [
      'Lock-screen wallpaper hint or Bluetooth pairing name',
      'Specific scratch, dent corner, or sticker placement',
      'Adapter wattage, dongle, or inner ear-tip color',
    ],
    examplePublic: 'Space grey Dell laptop charger or matte black OnePlus earbuds near Main Library',
    exampleSecret: 'Bluetooth name Karthik-Buds-24, diagonal scratch near USB-C port',
  },
  Wallets: {
    publicChecklist: [
      'Material & color (e.g., "Brown bi-fold leather wallet")',
      'Where and when (IST) it was lost or found',
      'Outer branding or closure style (zip/button)',
    ],
    privateChecklist: [
      'Specific cards, metro pass, or receipts inside (no card PINs/CVVs)',
      'Approximate cash total in ₹ and note denominations',
      'Inner lining color, tear, or hidden coin-pocket item',
    ],
    examplePublic: 'Brown bi-fold leather wallet misplaced near Cafeteria seating',
    exampleSecret: 'HDFC debit card, Hyderabad Metro green card, ₹700 (500 + two 100 notes)',
  },
  Books: {
    publicChecklist: [
      'Book title/subject, edition/publisher & cover color',
      'Spiral notebook vs. hardcover textbook',
      'Classroom, lab, or library floor & IST time',
    ],
    privateChecklist: [
      'Name, roll number, or pen color written on inside cover',
      'Bookmark page number or chapter name',
      'Highlighter color, sticky notes, or tucked loose sheets',
    ],
    examplePublic: 'Blue hardcover Data Structures (Pearson) textbook in Block B Room 204',
    exampleSecret: 'Name Sneha K in green ink inside cover, yellow bookmark on Chapter 7',
  },
  'Personal Accessories': {
    publicChecklist: [
      'Item type, brand & color (e.g., "Silver Milton 1L steel bottle")',
      'Campus zone (Sports Complex, Hostel, Auditorium) & IST time',
      'Visible pouch, frame shape, or strap color',
    ],
    privateChecklist: [
      'Specific dent, sticker, or keychain charm attached',
      'Items kept inside bag pockets or spectacles case',
      'Engraving, lens tint, or custom strap modification',
    ],
    examplePublic: 'Silver Milton water bottle and black spectacles case at Sports Complex',
    exampleSecret: 'Aurora Hackfest sticker on bottle side, blue-cut frames + microfibre cloth inside',
  },
  'Other / Miscellaneous': {
    publicChecklist: [
      'Clear object name, size, color & brand (e.g., "White lab coat + Yonex cover")',
      'Campus location & IST timestamp',
      'Outer bag or packaging description',
    ],
    privateChecklist: [
      'Initials, name tag, or embroidered mark',
      'Extra items tucked inside pockets or cover',
      'Unique scuff, ink stain, or custom modification',
    ],
    examplePublic: 'White cotton Chemistry lab coat & black Yonex racket cover in Auditorium',
    exampleSecret: 'Initials A.M. near collar, two Mavis 350 shuttlecocks inside cover',
  },
};

export function InlineReportChecklist({ category }) {
  const guide =
    CATEGORY_REPORT_GUIDES[category] || CATEGORY_REPORT_GUIDES['Other / Miscellaneous'];

  return (
    <div className="panel" style={{ padding: 18 }} aria-label="What to report checklist">
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
        <HelpCircle size={17} color="#4f46e5" />
        <strong style={{ fontSize: '0.94rem' }}>Tips for {category}</strong>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0d9488', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
            <CheckCircle2 size={14} /> What to Share Publicly
          </div>
          <ul className="guide-list">
            {guide.publicChecklist.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <div className="guide-ex">
            <strong>Example:</strong> {guide.examplePublic}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#4f46e5', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
            <Lock size={14} /> Private Clue (For Owner Check)
          </div>
          <ul className="guide-list">
            {guide.privateChecklist.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <div className="guide-ex">
            <strong>Example:</strong> {guide.exampleSecret}
          </div>
        </div>
      </div>

      <div style={{ fontSize: '0.77rem', color: '#b45309', marginTop: 10, display: 'flex', alignItems: 'center', gap: 5 }}>
        <ShieldAlert size={14} />
        Never enter passwords, PINs, CVVs, or full government ID numbers.
      </div>
    </div>
  );
}
