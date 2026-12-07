import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const sessionCookie = 'lf_session'
const sessionDays = 7

export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

export function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, 64)
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64')
  const actual = scryptSync(password, Buffer.from(salt, 'base64'), expected.length)
  return timingSafeEqual(actual, expected)
}

const tokenHash = (token) => createHash('sha256').update(token).digest('hex')

/** Sessions are random tokens; only their SHA-256 hash is stored in the database. */
export function createSession(db, userId, now = new Date()) {
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(now.getTime() + sessionDays * 86400_000)
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(tokenHash(token), userId, now.toISOString(), expires.toISOString())
  return { token, expires }
}

export function endSession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token))
}

export function userForToken(db, token, now = new Date()) {
  if (!token) return null
  const row = db.prepare(`SELECT users.id, users.name, users.email, sessions.expires_at FROM sessions
    JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?`).get(tokenHash(token))
  if (!row) return null
  if (row.expires_at <= now.toISOString()) {
    endSession(db, token)
    return null
  }
  return { id: row.id, name: row.name, email: row.email }
}

export function readCookie(header, name) {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

export function sessionCookieHeader(token, expires, secure) {
  const parts = [`${sessionCookie}=${token ? encodeURIComponent(token) : ''}`, 'Path=/', 'HttpOnly', 'SameSite=Lax']
  parts.push(token ? `Expires=${expires.toUTCString()}` : 'Max-Age=0')
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

/** Small fixed-window limiter for sign-in and sign-up attempts. */
export function rateLimiter({ limit, windowMs }) {
  const hits = new Map()
  return (key, now = Date.now()) => {
    const entry = hits.get(key)
    if (!entry || entry.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs })
      return true
    }
    entry.count += 1
    return entry.count <= limit
  }
}

export function publicUser(user) {
  if (!user) return null
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('')
  return { id: user.id, name: user.name, email: user.email, initials }
}
