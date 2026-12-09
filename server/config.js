import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENV_PATH = path.resolve(__dirname, '..', '.env');

dotenv.config({ path: ENV_PATH });

const PLACEHOLDER_VALUES = new Set([
  'your_gemini_api_key_here',
  'your_api_key_here',
  'replace_with_campus_helpdesk_pin',
  'your_staff_override_pin_here',
]);

function cleanEnv(name, fallback = '') {
  const val = (process.env[name] || '').trim();
  if (!val || PLACEHOLDER_VALUES.has(val)) {
    return fallback;
  }
  return val;
}

const rawCors = cleanEnv('CORS_ORIGIN', 'http://localhost:5173');
const corsOrigins = rawCors
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export const CONFIG = {
  port: Number.parseInt(process.env.PORT || '4000', 10) || 4000,
  nodeEnv: cleanEnv('NODE_ENV', 'development'),
  campusName: cleanEnv('CAMPUS_NAME', 'Aurora Deemed To be University, Bhongir'),
  databaseUrl: cleanEnv('DATABASE_URL', 'sqlite:./server/data/detective.db'),
  corsOrigins,
  uploadMaxBytes: (Number.parseInt(process.env.UPLOAD_MAX_MB || '5', 10) || 5) * 1024 * 1024,
  apiKey: cleanEnv('API_KEY', '') || cleanEnv('GEMINI_API_KEY', ''),
  geminiModel: cleanEnv('GEMINI_MODEL', 'gemini-2.5-flash'),
  staffOverridePin: cleanEnv('STAFF_OVERRIDE_PIN', '') || cleanEnv('HELPDESK_OVERRIDE_CODE', ''),
  smtp: {
    host: cleanEnv('SMTP_HOST', ''),
    port: Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587,
    user: cleanEnv('SMTP_USER', ''),
    pass: cleanEnv('SMTP_PASS', ''),
    from: cleanEnv('SMTP_FROM', ''),
  },
  rootDir: path.resolve(__dirname, '..'),
  uploadsDir: path.join(__dirname, 'uploads'),
  dataDir: path.join(__dirname, 'data'),
};

export const CATEGORIES = [
  'Identification Cards',
  'Electronic Devices',
  'Wallets',
  'Books',
  'Personal Accessories',
  'Other / Miscellaneous',
];

export const CUSTODY_STAGES = [
  'Reported',
  'Potential Match',
  'Verification Pending',
  'Verified',
  'Returned',
];

export const CAMPUS_ZONES = [
  {
    id: 'main-library',
    name: 'Main Library (Central Block)',
    shortName: 'Main Library',
    x: 180,
    y: 160,
    desk: 'Central Library Helpdesk (Ground Floor Issue Counter)',
  },
  {
    id: 'block-a',
    name: 'Academic Block A (CSE & AI)',
    shortName: 'Academic Block A',
    x: 120,
    y: 120,
    desk: 'Student Affairs Office (Academic Block A Ground Floor)',
  },
  {
    id: 'block-b',
    name: 'Academic Block B (ECE & Core)',
    shortName: 'Academic Block B',
    x: 250,
    y: 120,
    desk: 'Block B Reception & Faculty Desk',
  },
  {
    id: 'computer-lab',
    name: 'Computer Lab Complex',
    shortName: 'Computer Lab',
    x: 145,
    y: 95,
    desk: 'Lab Supervisor Cabin (Block A Annex)',
  },
  {
    id: 'cafeteria',
    name: 'Cafeteria / Food Court',
    shortName: 'Cafeteria',
    x: 210,
    y: 230,
    desk: 'Student Center Lost & Found Kiosk',
  },
  {
    id: 'auditorium',
    name: 'Main Auditorium',
    shortName: 'Auditorium',
    x: 290,
    y: 195,
    desk: 'Auditorium Lobby Security Desk',
  },
  {
    id: 'sports-complex',
    name: 'Sports Complex & Ground',
    shortName: 'Sports Complex',
    x: 370,
    y: 290,
    desk: 'Sports Room Equipment Counter',
  },
  {
    id: 'hostel-block',
    name: 'Hostel Block (Boys & Girls)',
    shortName: 'Hostel Block',
    x: 90,
    y: 340,
    desk: 'Hostel Chief Warden Desk (Hostel Block Entrance)',
  },
  {
    id: 'parking-lot',
    name: 'Campus Parking Lot & Main Gate',
    shortName: 'Parking Lot',
    x: 40,
    y: 70,
    desk: 'Main Gate Security Desk (24x7 Campus Control Room)',
  },
  {
    id: 'security-desk',
    name: 'Campus Security & Lost-Found Helpdesk',
    shortName: 'Security Helpdesk',
    x: 110,
    y: 170,
    desk: 'Main Gate Security Desk (24x7 Campus Control Room)',
  },
];

export const ZONE_MAP = Object.fromEntries(CAMPUS_ZONES.map((z) => [z.name, z]));

export const CAMPUS_DROP_DESKS = [
  {
    id: 'main-gate-security',
    name: 'Main Gate Security Desk (24x7 Campus Control Room)',
    hours: 'Open 24 Hours (IST)',
  },
  {
    id: 'central-library-desk',
    name: 'Central Library Helpdesk (Ground Floor Issue Counter)',
    hours: '8:30 AM – 8:00 PM IST',
  },
  {
    id: 'student-affairs-desk',
    name: 'Student Affairs Office (Academic Block A Ground Floor)',
    hours: '9:00 AM – 5:30 PM IST',
  },
  {
    id: 'hostel-warden-desk',
    name: 'Hostel Chief Warden Desk (Hostel Block Entrance)',
    hours: '7:00 AM – 10:00 PM IST',
  },
];

export const CAMPUS_MEETUP_SPOTS = [
  'Cafeteria / Food Court Entrance',
  'Academic Block A Lobby',
  'Academic Block B Reception',
  'Main Library Porch',
  'Sports Complex Entrance',
  'Main Auditorium Foyer',
];
