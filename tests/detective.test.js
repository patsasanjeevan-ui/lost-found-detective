import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../server/index.js';
import { CONFIG } from '../server/config.js';
import { store } from '../server/store.js';
import { validateImageBuffer } from '../server/utils/imageCheck.js';
import { checkTextSafety, maskSensitivePii, sanitizeText } from '../server/utils/sanitize.js';

// Minimal valid 1x1 PNG buffer
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

const TEST_DB_REL = './server/data/test-detective.db';
const TEST_DB_ABS = path.resolve(CONFIG.rootDir, TEST_DB_REL);

describe('Security & Sanitization Utilities', () => {
  test('masks Aadhaar, PAN, Student Roll, Phone, and Email PII', () => {
    const raw =
      'Lost ID 24AU1A0512 with Aadhaar 4512 8899 3310, PAN ABCDE1234F, phone +919876543210, email student@aurora.edu.in';
    const { maskedText, detectedTypes, hasSensitivePii } = maskSensitivePii(raw);

    assert.equal(hasSensitivePii, true);
    assert.ok(detectedTypes.includes('Aadhaar Number'));
    assert.ok(detectedTypes.includes('PAN Card Number'));
    assert.ok(detectedTypes.includes('Student ID / Roll No'));
    assert.ok(!maskedText.includes('4512 8899 3310'));
    assert.ok(!maskedText.includes('ABCDE1234F'));
    assert.ok(!maskedText.includes('9876543210'));
    assert.ok(!maskedText.includes('24AU1A0512'));
  });

  test('escapes XSS HTML payloads', () => {
    const clean = sanitizeText('<script>alert(1)</script>Wallet');
    assert.equal(clean.includes('<script>'), false);
    assert.ok(clean.includes('&lt;script&gt;'));
  });

  test('blocks unsafe/NSFW text terms', () => {
    const res = checkTextSafety('This contains nsfw content');
    assert.equal(res.safe, false);
  });

  test('validates PNG magic bytes and blocks disguised SVG payloads', () => {
    const ok = validateImageBuffer(VALID_PNG, 'photo.png');
    assert.equal(ok.valid, true);
    assert.equal(ok.mime, 'image/png');
    assert.deepEqual(ok.dimensions, { width: 1, height: 1 });

    const svgFake = Buffer.from('<svg onload="alert(1)"></svg>', 'utf8');
    const bad = validateImageBuffer(svgFake, 'fake.png');
    assert.equal(bad.valid, false);
  });
});

describe('Production Lost & Found API (Fresh SQL Database)', () => {
  let server;
  let baseUrl;
  const uploadedFiles = [];

  before(async () => {
    await fs.rm(TEST_DB_ABS, { force: true });
    const app = await createApp({ databaseUrl: `sqlite:${TEST_DB_REL}` });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await store.close();
    await fs.rm(TEST_DB_ABS, { force: true });
    for (const filename of uploadedFiles) {
      await fs.rm(path.join(CONFIG.uploadsDir, filename), { force: true });
    }
  });

  test('starts with empty database, healthy probes, and honest AI unavailable state when API_KEY unset', async () => {
    const rootHealth = await fetch(`${baseUrl}/health`);
    assert.equal(rootHealth.status, 200);

    const apiHealth = await fetch(`${baseUrl}/api/health`);
    assert.equal(apiHealth.status, 200);
    const healthJson = await apiHealth.json();
    assert.equal(healthJson.categories.length, 6);
    assert.equal(healthJson.aiConfigured, Boolean(CONFIG.apiKey));
    assert.equal(healthJson.staffOverrideConfigured, Boolean(CONFIG.staffOverridePin));

    const dashRes = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.deepEqual(dash.items, []);
    assert.deepEqual(dash.matches, []);
    assert.deepEqual(dash.notifications, []);
    assert.deepEqual(dash.agentLogs, []);

    const aiPreview = await fetch(`${baseUrl}/api/ai/analyze`, { method: 'POST' });
    assert.equal(aiPreview.status, 503);
    const aiJson = await aiPreview.json();
    assert.ok(aiJson.error.includes('API_KEY'));
  });

  test('full end-to-end flow on fresh DB: found -> lost -> 80%+ match -> clue verification -> pickup pass -> return', async () => {
    // 1. Report Found Item with PNG image, Private Clue, Direct Meetup, Opt-in Contact
    const foundForm = new FormData();
    foundForm.append('type', 'found');
    foundForm.append('title', 'Found Black Dell Laptop Sleeve near Block A');
    foundForm.append('category', 'Electronic Devices');
    foundForm.append('location', 'Academic Block A (CSE & AI)');
    foundForm.append('occurredAt', new Date().toISOString());
    foundForm.append('description', 'Found black Dell laptop sleeve outside Block A classroom');
    foundForm.append('secretClues', 'Has a faded Spider-Man sticker on the back and a library slip inside');
    foundForm.append('reporterName', 'Kavya');
    foundForm.append('reporterContact', 'kavya.m@aurora.edu.in');
    foundForm.append('handoverMethod', 'meetup');
    foundForm.append('pickupSpot', 'Academic Block A Lobby');
    foundForm.append('shareVerifiedContact', 'true');
    foundForm.append('image', new Blob([VALID_PNG], { type: 'image/png' }), 'sleeve.png');

    const foundRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: foundForm });
    assert.equal(foundRes.status, 201);
    const foundJson = await foundRes.json();
    assert.ok(foundJson.item.imageUrl);
    uploadedFiles.push(path.basename(foundJson.item.imageUrl));
    assert.equal(foundJson.intakeSummary.aiAnalysisStatus, 'UNAVAILABLE');
    assert.equal(foundJson.item.attributes.aiSummary, null);

    // 2. Report matching Lost Item with PII that gets masked
    const lostForm = new FormData();
    lostForm.append('type', 'lost');
    lostForm.append('title', 'Black Dell Laptop Sleeve (Roll 24AU1A0512)');
    lostForm.append('category', 'Electronic Devices');
    lostForm.append('location', 'Academic Block A (CSE & AI)');
    lostForm.append('occurredAt', new Date(Date.now() - 1800_000).toISOString());
    lostForm.append(
      'description',
      'Lost black Dell laptop sleeve near Block A, contact nikhil@aurora.edu.in'
    );
    lostForm.append('secretClues', 'Spider-Man sticker on back and library slip inside');
    lostForm.append('reporterName', 'Nikhil');

    const lostRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: lostForm });
    assert.equal(lostRes.status, 201);
    const lostJson = await lostRes.json();
    assert.equal(lostJson.item.publicTitle.includes('24AU1A0512'), false);
    assert.equal(lostJson.item.publicDescription.includes('nikhil@aurora.edu.in'), false);
    assert.equal(lostJson.matchesCreated.length, 1);

    const match = lostJson.matchesCreated[0];
    assert.equal(match.isStrongMatch, true);
    assert.ok(match.overallScore >= 80);

    // Verify public dashboard strips privateClue & raw contact
    const dash = await (await fetch(`${baseUrl}/api/dashboard`)).json();
    for (const item of dash.items) {
      assert.equal(item.secretCluesPrivate, undefined);
      assert.equal(item.reporterContactPrivate, undefined);
      assert.equal(item.reporterContactMasked, 'Contact via Campus Helpdesk / Verified Claim');
    }
    assert.ok(dash.notifications.some((n) => n.type === 'HIGH_MATCH_ALERT'));

    // Pre-verification: chat, contact reveal, and return MUST be blocked (403)
    const chatLocked = await fetch(`${baseUrl}/api/matches/${match.id}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senderRole: 'Owner', text: 'Hello' }),
    });
    assert.equal(chatLocked.status, 403);

    const contactLocked = await fetch(`${baseUrl}/api/matches/${match.id}/reveal-contact`, {
      method: 'POST',
    });
    assert.equal(contactLocked.status, 403);

    // 3. Start verification: questions come from finder's clue without leaking "Spider-Man"
    const startRes = await fetch(`${baseUrl}/api/matches/${match.id}/verification/start`, {
      method: 'POST',
    });
    assert.equal(startRes.status, 200);
    const startJson = await startRes.json();
    assert.equal(startJson.questions.length, 3);
    const prompts = startJson.questions.map((q) => q.prompt).join(' ').toLowerCase();
    assert.equal(prompts.includes('spider'), false);

    // 4. Submit matching semantic answers
    const submitRes = await fetch(`${baseUrl}/api/matches/${match.id}/verification/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers: [
          { id: 'q1', answer: 'faded spiderman sticker on back' },
          { id: 'q2', answer: 'library slip tucked inside' },
          { id: 'q3', answer: 'black dell sleeve' },
        ],
      }),
    });
    assert.equal(submitRes.status, 200);
    const submitJson = await submitRes.json();
    assert.equal(submitJson.passed, true);
    assert.match(submitJson.pickupCode, /^AUR-\d{6}$/);
    assert.ok(submitJson.handoffDesk.includes('Academic Block A Lobby'));
    assert.equal(submitJson.finderVerifiedContactAvailable, true);

    // 5. Post-verification: Safe Handover Chat & Reveal Verified Contact succeed
    const chatRes = await fetch(`${baseUrl}/api/matches/${match.id}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-claim-tokens': submitJson.claimToken,
      },
      body: JSON.stringify({ senderRole: 'Owner', text: 'Meeting at Block A lobby in 10 mins.' }),
    });
    assert.equal(chatRes.status, 201);

    const revealRes = await fetch(`${baseUrl}/api/matches/${match.id}/reveal-contact`, {
      method: 'POST',
      headers: { 'x-claim-tokens': submitJson.claimToken },
    });
    assert.equal(revealRes.status, 200);
    const revealJson = await revealRes.json();
    assert.equal(revealJson.finderContact, 'kavya.m@aurora.edu.in');

    // 6. Finder confirms handover using 6-digit pickup code
    const sixDigits = submitJson.pickupCode.replace('AUR-', '');
    const returnRes = await fetch(`${baseUrl}/api/matches/${match.id}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pickupCode: sixDigits, confirmedBy: 'Finder' }),
    });
    assert.equal(returnRes.status, 200);
    const returnJson = await returnRes.json();
    assert.equal(returnJson.status, 'Returned');
    assert.ok(returnJson.recoveryTimeline.some((e) => e.key === 'returned'));
  });

  test('enforces 3-attempt lockout, fail-closed Staff Override, and real 48h DB reminder', async () => {
    // Create an unclaimed meetup found item + lost item pair
    const fForm = new FormData();
    fForm.append('type', 'found');
    fForm.append('title', 'Brown Leather Wallet');
    fForm.append('category', 'Wallets');
    fForm.append('location', 'Cafeteria / Food Court');
    fForm.append('occurredAt', new Date().toISOString());
    fForm.append('description', 'Brown leather bi-fold wallet found near counter');
    fForm.append('secretClues', 'HDFC card and ₹700 cash inside');
    fForm.append('handoverMethod', 'meetup');
    fForm.append('pickupSpot', 'Cafeteria / Food Court Entrance');
    const fRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: fForm });
    const fJson = await fRes.json();

    const lForm = new FormData();
    lForm.append('type', 'lost');
    lForm.append('title', 'Lost Brown Leather Wallet');
    lForm.append('category', 'Wallets');
    lForm.append('location', 'Cafeteria / Food Court');
    lForm.append('occurredAt', new Date(Date.now() - 1200_000).toISOString());
    lForm.append('description', 'Lost my brown leather wallet at cafeteria');
    const lRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: lForm });
    const lJson = await lRes.json();
    const match = lJson.matchesCreated[0];
    assert.ok(match);

    // Verify 48h reminder triggers from real DB created_at timestamp
    const over50hIso = new Date(Date.now() - 50 * 3600_000).toISOString();
    await store.db.execute('UPDATE items SET created_at = $1 WHERE id = $2', [
      over50hIso,
      fJson.item.id,
    ]);
    const dashOver48 = await (await fetch(`${baseUrl}/api/dashboard`)).json();
    const agedItem = dashOver48.items.find((i) => i.id === fJson.item.id);
    assert.equal(agedItem.unclaimedOver48h, true);

    const depositRes = await fetch(`${baseUrl}/api/items/${fJson.item.id}/deposit-desk`, {
      method: 'POST',
    });
    assert.equal(depositRes.status, 200);

    // Exhaust 3 verification attempts
    await fetch(`${baseUrl}/api/matches/${match.id}/verification/start`, { method: 'POST' });
    const wrongPayload = JSON.stringify({
      answers: [
        { id: 'q1', answer: 'zzz unrelated guess' },
        { id: 'q2', answer: 'zzz wrong amount' },
        { id: 'q3', answer: 'zzz unknown lining' },
      ],
    });

    for (let i = 1; i <= 3; i += 1) {
      const att = await fetch(`${baseUrl}/api/matches/${match.id}/verification/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: wrongPayload,
      });
      assert.equal(att.status, 200);
      const attJson = await att.json();
      assert.equal(attJson.attemptsRemaining, 3 - i);
      assert.equal(attJson.escalatedToHelpdesk, i === 3);
    }

    const fourth = await fetch(`${baseUrl}/api/matches/${match.id}/verification/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: wrongPayload,
    });
    assert.equal(fourth.status, 429);

    // Fail-closed Staff Mode when STAFF_OVERRIDE_PIN is unset
    const savedPin = CONFIG.staffOverridePin;
    CONFIG.staffOverridePin = '';
    const disabledStaff = await fetch(`${baseUrl}/api/staff/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: 'anything' }),
    });
    assert.equal(disabledStaff.status, 503);

    // Enable STAFF_OVERRIDE_PIN in test config -> verify wrong PIN rejected, right PIN succeeds
    CONFIG.staffOverridePin = 'prod-staff-secret-99';
    const wrongPin = await fetch(`${baseUrl}/api/staff/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: 'wrong-pin' }),
    });
    assert.equal(wrongPin.status, 403);

    const goodPin = await fetch(`${baseUrl}/api/staff/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: 'prod-staff-secret-99' }),
    });
    assert.equal(goodPin.status, 200);
    const { staffToken } = await goodPin.json();

    const overrideRes = await fetch(`${baseUrl}/api/matches/${match.id}/helpdesk-override`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': staffToken,
      },
      body: JSON.stringify({ officerNote: 'Checked student ID card' }),
    });
    assert.equal(overrideRes.status, 200);
    const overrideJson = await overrideRes.json();
    assert.match(overrideJson.pickupCode, /^AUR-\d{6}$/);

    // Helpdesk Console routes reject missing/invalid staff token (401/403)
    const noAuthOverview = await fetch(`${baseUrl}/api/staff/overview`);
    assert.equal(noAuthOverview.status, 401);

    const badAuthCsv = await fetch(`${baseUrl}/api/staff/export-csv`, {
      headers: { 'x-staff-token': 'invalid-token-123' },
    });
    assert.equal(badAuthCsv.status, 403);

    // Authorized Helpdesk Console overview, desk dropoff, CSV export & QR handover
    const overviewRes = await fetch(`${baseUrl}/api/staff/overview`, {
      headers: { 'x-staff-token': staffToken },
    });
    assert.equal(overviewRes.status, 200);
    const overviewJson = await overviewRes.json();
    assert.ok(overviewJson.awaitingPickup.some((m) => m.id === match.id));

    const dropoffRes = await fetch(`${baseUrl}/api/staff/dropoff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': staffToken,
      },
      body: JSON.stringify({
        itemId: fJson.item.id,
        deskName: 'Main Gate Security Desk (24x7 Campus Control Room)',
      }),
    });
    assert.equal(dropoffRes.status, 200);

    const csvRes = await fetch(`${baseUrl}/api/staff/export-csv`, {
      headers: { 'x-staff-token': staffToken },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Item ID'));
    assert.equal(csvText.includes('HDFC card'), false);

    // Confirm handover via scanned QR payload format
    const qrPayload = `LFD-CLAIM:${match.id}|${overrideJson.pickupCode}`;
    const qrReturnRes = await fetch(`${baseUrl}/api/matches/${match.id}/return`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-token': staffToken,
      },
      body: JSON.stringify({ pickupCode: qrPayload }),
    });
    assert.equal(qrReturnRes.status, 200);

    CONFIG.staffOverridePin = savedPin;
  });

  test('pre-submit duplicate/match precheck, invalid upload rejection, zone counts, and 30-day auto-archive', async () => {
    // Reject disguised SVG upload with 400
    const badUpload = new FormData();
    badUpload.append('type', 'found');
    badUpload.append('title', 'Found Blue Notebook');
    badUpload.append('category', 'Books');
    badUpload.append('location', 'Main Library (Central Block)');
    badUpload.append('description', 'Found blue spiral notebook on library table');
    badUpload.append(
      'image',
      new Blob([Buffer.from('<svg onload="alert(1)"></svg>')], { type: 'image/png' }),
      'bad.png'
    );
    const badRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: badUpload });
    assert.equal(badRes.status, 400);

    // Add valid found item -> verify zoneCounts & precheck
    const bookForm = new FormData();
    bookForm.append('type', 'found');
    bookForm.append('title', 'Found Algorithms Pearson Textbook');
    bookForm.append('category', 'Books');
    bookForm.append('location', 'Main Library (Central Block)');
    bookForm.append('description', 'Found blue Pearson Algorithms textbook at Main Library');
    const bookRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: bookForm });
    assert.equal(bookRes.status, 201);
    const bookJson = await bookRes.json();

    const dash = await (await fetch(`${baseUrl}/api/dashboard`)).json();
    assert.ok(dash.zoneCounts['Main Library (Central Block)'] >= 1);

    // Pre-submit check detects opposite-side match & same-side duplicate
    const preLost = await fetch(`${baseUrl}/api/items/precheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'lost',
        title: 'Algorithms Pearson Textbook',
        category: 'Books',
        location: 'Main Library (Central Block)',
        description: 'Lost blue Pearson Algorithms textbook near Main Library',
      }),
    });
    assert.equal(preLost.status, 200);
    const preLostJson = await preLost.json();
    assert.ok(preLostJson.possibleMatches.length >= 1);

    const preDup = await fetch(`${baseUrl}/api/items/precheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'found',
        title: 'Found Algorithms Pearson Textbook',
        category: 'Books',
        location: 'Main Library (Central Block)',
        description: 'Found blue Pearson Algorithms textbook',
      }),
    });
    const preDupJson = await preDup.json();
    assert.ok(preDupJson.nearDuplicates.length >= 1);

    // 30-day auto-archive computed from DB created_at
    const old35dIso = new Date(Date.now() - 35 * 24 * 3600_000).toISOString();
    await store.db.execute('UPDATE items SET created_at = $1 WHERE id = $2', [
      old35dIso,
      bookJson.item.id,
    ]);
    const dashArchived = await (await fetch(`${baseUrl}/api/dashboard`)).json();
    const archivedItem = dashArchived.items.find((i) => i.id === bookJson.item.id);
    assert.equal(archivedItem.isArchived, true);
    assert.equal(archivedItem.lifecycleStatus, 'Archived');
  });

  test('penetration audit: partial-answer bypass blocked, public-text cheat fails, XSS/SQLi sanitized, oversized/fake files & CORS blocked, all 6 categories work', async () => {
    // 1. CORS blocks unlisted external Origin
    const corsBad = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(corsBad.status, 403);

    // 2. Oversized upload (> 5 MB) rejected cleanly with 400
    const tooBigBuf = Buffer.alloc(6 * 1024 * 1024, 0xff);
    const bigForm = new FormData();
    bigForm.append('type', 'found');
    bigForm.append('title', 'Oversized Upload Item');
    bigForm.append('category', 'Other / Miscellaneous');
    bigForm.append('location', 'Main Auditorium');
    bigForm.append('description', 'Testing oversized image upload rejection');
    bigForm.append('image', new Blob([tooBigBuf], { type: 'image/jpeg' }), 'huge.jpg');
    const bigRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: bigForm });
    assert.equal(bigRes.status, 400);

    // 3. Renamed .exe / MZ binary disguised as .jpg rejected with 400
    const exeForm = new FormData();
    exeForm.append('type', 'found');
    exeForm.append('title', 'Disguised Binary Item');
    exeForm.append('category', 'Other / Miscellaneous');
    exeForm.append('location', 'Main Auditorium');
    exeForm.append('description', 'Testing disguised executable upload rejection');
    exeForm.append(
      'image',
      new Blob([Buffer.from('MZ\x90\x00\x03\x00\x00\x00')], { type: 'image/jpeg' }),
      'payload.jpg'
    );
    const exeRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: exeForm });
    assert.equal(exeRes.status, 400);

    // 4. XSS & SQLi payloads in title, description & private clue safely stripped/parameterized
    const xssForm = new FormData();
    xssForm.append('type', 'found');
    xssForm.append('title', `<script>alert(1)</script>Student ID ' OR 1=1 --`);
    xssForm.append('category', 'Identification Cards');
    xssForm.append('location', 'Computer Lab Complex');
    xssForm.append('description', `Found <b>ID card</b> ' OR 1=1 -- near Lab 2`);
    xssForm.append('secretClues', 'Roll 24AU1A0999, B.Tech CSE 2025, green lanyard');
    const xssFoundRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: xssForm });
    assert.equal(xssFoundRes.status, 201);
    const xssFoundJson = await xssFoundRes.json();
    assert.equal(xssFoundJson.item.publicTitle.includes('<script>'), false);
    assert.equal(xssFoundJson.item.publicTitle.includes('alert(1)'), false);
    assert.equal(xssFoundJson.item.publicDescription.includes('<b>'), false);

    // Matching lost ID card
    const lostIdForm = new FormData();
    lostIdForm.append('type', 'lost');
    lostIdForm.append('title', 'Lost Student ID Card near Lab 2');
    lostIdForm.append('category', 'Identification Cards');
    lostIdForm.append('location', 'Computer Lab Complex');
    lostIdForm.append('description', 'Lost my student ID card near Lab 2');
    const lostIdRes = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: lostIdForm });
    assert.equal(lostIdRes.status, 201);
    const lostIdJson = await lostIdRes.json();
    const idMatch = lostIdJson.matchesCreated[0];
    assert.ok(idMatch);

    await fetch(`${baseUrl}/api/matches/${idMatch.id}/verification/start`, { method: 'POST' });

    // 5. Partial-answer bypass attempt (only 1 answer sent for 3 questions) -> 400
    const partialRes = await fetch(`${baseUrl}/api/matches/${idMatch.id}/verification/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers: [{ id: 'q1', answer: '0999' }],
      }),
    });
    assert.equal(partialRes.status, 400);

    // 6. Public-text cheat attempt (repeating public title words instead of private clue) -> fails
    const cheatRes = await fetch(`${baseUrl}/api/matches/${idMatch.id}/verification/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers: [
          { id: 'q1', answer: 'Student ID' },
          { id: 'q2', answer: 'Lab 2' },
          { id: 'q3', answer: 'Computer Lab' },
        ],
      }),
    });
    assert.equal(cheatRes.status, 200);
    const cheatJson = await cheatRes.json();
    assert.equal(cheatJson.passed, false);

    // 7. Submit remaining 2 categories (Personal Accessories & Other / Miscellaneous) to ensure all 6 work
    for (const cat of ['Personal Accessories', 'Other / Miscellaneous']) {
      const f = new FormData();
      f.append('type', 'lost');
      f.append('title', `Test ${cat} Item`);
      f.append('category', cat);
      f.append('location', 'Sports Complex & Ground');
      f.append('description', `Lost item in ${cat} category near Sports Complex`);
      const r = await fetch(`${baseUrl}/api/items`, { method: 'POST', body: f });
      assert.equal(r.status, 201);
    }
  });
});
