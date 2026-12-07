import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { seedData, seedPassword, seedUsers } from '../src/domain/seed.js'
import { hashPassword } from './auth.js'

const schema = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('found', 'lost')),
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('open', 'awaiting-return', 'returned', 'closed')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  question TEXT,
  category TEXT NOT NULL,
  event_date TEXT NOT NULL,
  building_id TEXT NOT NULL,
  pin_x REAL,
  pin_y REAL,
  photo_sample TEXT,
  photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  claimant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  UNIQUE (listing_id, claimant_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  listing_id TEXT REFERENCES listings(id) ON DELETE CASCADE,
  claim_id TEXT REFERENCES claims(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS listings_kind_status ON listings (kind, status);
CREATE INDEX IF NOT EXISTS claims_listing ON claims (listing_id);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at);
`

export function openDatabase(path = process.env.DB_PATH ?? 'data/campus-lost-and-found.db') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(schema)
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get()
  if (count === 0) seed(db)
  return db
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function seed(db, now = new Date()) {
  const { listings, claims, notifications } = seedData(now)
  const created = now.toISOString()
  const passwordHash = hashPassword(seedPassword)
  transaction(db, () => {
    const user = db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    for (const { id, name, email } of seedUsers) user.run(id, name, email, passwordHash, created)
    const listing = db.prepare(`INSERT INTO listings (id, kind, owner_id, status, title, description, question, category,
      event_date, building_id, photo_sample, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const l of listings) {
      listing.run(l.id, l.kind, l.ownerId, l.status, l.title, l.description, l.question, l.category,
        l.foundDate, l.location.buildingId, l.photoSample, l.createdAt, l.createdAt)
    }
    const claim = db.prepare(`INSERT INTO claims (id, listing_id, claimant_id, status, question, answer, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const c of claims) claim.run(c.id, c.listingId, c.claimantId, c.status, c.question, c.answer, c.createdAt)
    const note = db.prepare(`INSERT INTO notifications (id, user_id, type, listing_id, claim_id, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const n of notifications) note.run(n.id, n.userId, n.type, n.listingId, n.claimId, n.message, n.createdAt)
  })
}

/** Removes every record and restores the starter data. Used by `npm run seed`. */
export function reseed(db) {
  db.exec(`DELETE FROM notifications; DELETE FROM claims; DELETE FROM listings;
    DELETE FROM photos; DELETE FROM sessions; DELETE FROM users;`)
  seed(db)
}
