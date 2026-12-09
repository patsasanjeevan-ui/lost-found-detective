import fs from 'node:fs/promises';
import path from 'node:path';
import initSqlJs from 'sql.js';
import pg from 'pg';
import { CONFIG } from './config.js';

const { Pool } = pg;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    category TEXT NOT NULL,
    public_title TEXT NOT NULL,
    public_description TEXT NOT NULL,
    location TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    occurred_at_ist TEXT NOT NULL,
    estimated_value_inr INTEGER,
    reporter_name TEXT NOT NULL,
    reporter_contact_private TEXT,
    share_verified_contact INTEGER NOT NULL DEFAULT 0,
    handover_method TEXT,
    pickup_spot_private TEXT,
    privacy_masked INTEGER NOT NULL DEFAULT 0,
    detected_pii_types TEXT NOT NULL DEFAULT '[]',
    image_url TEXT,
    image_color_signature TEXT,
    status TEXT NOT NULL,
    attributes TEXT,
    secret_clues_private TEXT,
    ai_analysis_status TEXT NOT NULL DEFAULT 'UNAVAILABLE',
    created_at TEXT NOT NULL,
    created_at_ist TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    lost_item_id TEXT NOT NULL,
    found_item_id TEXT NOT NULL,
    overall_score INTEGER NOT NULL,
    is_strong_match INTEGER NOT NULL DEFAULT 0,
    score_breakdown TEXT NOT NULL,
    match_reasons TEXT NOT NULL,
    status TEXT NOT NULL,
    verification_questions TEXT,
    verification_attempts INTEGER NOT NULL DEFAULT 0,
    verification_confidence INTEGER,
    escalated_to_helpdesk INTEGER NOT NULL DEFAULT 0,
    claim_token TEXT,
    pickup_code TEXT,
    handoff_desk TEXT,
    handoff_slot_ist TEXT,
    return_code_attempts INTEGER NOT NULL DEFAULT 0,
    recovery_timeline TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS handover_messages (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    sender_label TEXT NOT NULL,
    text TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    sent_at_ist TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    match_id TEXT,
    item_id TEXT,
    severity TEXT NOT NULL,
    action_type TEXT,
    overall_score INTEGER,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_at_ist TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agent_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    timestamp_ist TEXT NOT NULL,
    agent TEXT NOT NULL,
    action TEXT NOT NULL,
    status TEXT NOT NULL,
    item_id TEXT,
    details TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_items_type_status ON items(type, status)`,
  `CREATE INDEX IF NOT EXISTS idx_matches_score ON matches(overall_score DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_match ON handover_messages(match_id)`,
];

function resolveSqlitePath(url) {
  let target = url.replace(/^sqlite:/i, '').replace(/^file:/i, '');
  if (!target) target = './server/data/detective.db';
  return path.isAbsolute(target) ? target : path.resolve(CONFIG.rootDir, target);
}

class SqliteAdapter {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
    this.flushQueue = Promise.resolve();
  }

  async init() {
    const SQL = await initSqlJs();
    await fs.mkdir(path.dirname(this.dbPath), { recursive: true });
    try {
      const buf = await fs.readFile(this.dbPath);
      this.db = new SQL.Database(buf);
    } catch {
      this.db = new SQL.Database();
    }
    for (const stmt of SCHEMA_STATEMENTS) {
      this.db.run(stmt);
    }
    await this.flush();
  }

  flush() {
    this.flushQueue = this.flushQueue.then(async () => {
      if (!this.db) return;
      const data = Buffer.from(this.db.export());
      const tmp = `${this.dbPath}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
      await fs.writeFile(tmp, data);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await fs.rename(tmp, this.dbPath);
          return;
        } catch (err) {
          if ((err?.code === 'EPERM' || err?.code === 'EBUSY') && attempt < 3) {
            await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
            continue;
          }
          // Fallback direct overwrite on persistent Windows AV file lock
          await fs.writeFile(this.dbPath, data);
          await fs.rm(tmp, { force: true });
          return;
        }
      }
    });
    return this.flushQueue;
  }

  async query(sql, params = []) {
    // Convert $1, $2... placeholders to ? for SQLite
    const sqliteSql = sql.replace(/\$(\d+)/g, '?');
    const stmt = this.db.prepare(sqliteSql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  async execute(sql, params = []) {
    const sqliteSql = sql.replace(/\$(\d+)/g, '?');
    this.db.run(sqliteSql, params);
    await this.flush();
  }

  async close() {
    if (this.db) {
      await this.flush();
      this.db.close();
      this.db = null;
    }
  }
}

class PostgresAdapter {
  constructor(connectionString) {
    this.pool = new Pool({
      connectionString,
      ssl:
        CONFIG.nodeEnv === 'production' && !connectionString.includes('localhost')
          ? { rejectUnauthorized: false }
          : false,
    });
  }

  async init() {
    for (const stmt of SCHEMA_STATEMENTS) {
      await this.pool.query(stmt);
    }
  }

  async query(sql, params = []) {
    const res = await this.pool.query(sql, params);
    return res.rows;
  }

  async execute(sql, params = []) {
    await this.pool.query(sql, params);
  }

  async close() {
    await this.pool.end();
  }
}

export function createDatabaseAdapter(databaseUrl = CONFIG.databaseUrl) {
  const url = String(databaseUrl || '').trim();
  if (/^postgres(ql)?:\/\//i.test(url)) {
    return new PostgresAdapter(url);
  }
  return new SqliteAdapter(resolveSqlitePath(url));
}
