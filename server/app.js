import { randomUUID } from 'node:crypto'
import express from 'express'
import { nearestBuilding } from '../src/domain/campus.js'
import { draftErrors, kindById, lostResponsePrompt, todayOnCampus } from '../src/domain/model.js'
import {
  HttpError, createSession, endSession, hashPassword, publicUser, rateLimiter, readCookie,
  sessionCookie, sessionCookieHeader, userForToken, verifyPassword,
} from './auth.js'
import { transaction } from './db.js'
import { createEventHub } from './events.js'

const maxPhotoBytes = 3 * 1024 * 1024
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function serializeListing(row) {
  if (!row) return null
  return {
    id: row.id,
    kind: row.kind,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    status: row.status,
    title: row.title,
    description: row.description,
    question: row.question,
    category: row.category,
    foundDate: row.event_date,
    location: row.pin_x == null
      ? { buildingId: row.building_id }
      : { buildingId: row.building_id, pin: { x: row.pin_x, y: row.pin_y } },
    photo: row.photo_id ? { url: `api/photos/${row.photo_id}` } : row.photo_sample ? { sample: row.photo_sample } : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const listingSelect = `SELECT listings.*, users.name AS owner_name FROM listings JOIN users ON users.id = listings.owner_id`

function parsePhoto(photo) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photo?.data ?? '')
  if (!match) throw new HttpError(400, 'Upload a JPG, PNG, or WebP photo.', { photo: 'Upload a JPG, PNG, or WebP photo.' })
  const data = Buffer.from(match[2], 'base64')
  if (data.length > maxPhotoBytes) throw new HttpError(413, 'Choose a photo under 3 MB.', { photo: 'Choose a photo under 3 MB.' })
  return { mime: match[1], data }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export function createApp({ db, events = createEventHub(), secureCookies = false, now = () => new Date() }) {
  const app = express()
  const api = express.Router()
  const authAttempts = rateLimiter({ limit: 20, windowMs: 15 * 60_000 })

  app.disable('x-powered-by')
  app.set('trust proxy', 1)

  // ---------- helpers ----------
  function setSession(res, session) {
    res.setHeader('Set-Cookie', sessionCookieHeader(session?.token, session?.expires, secureCookies))
  }

  function requireUser(req) {
    if (!req.user) throw new HttpError(401, 'Sign in to continue.')
    return req.user
  }

  function getListing(id) {
    const row = db.prepare(`${listingSelect} WHERE listings.id = ?`).get(id)
    if (!row) throw new HttpError(404, 'This report could not be found.')
    return serializeListing(row)
  }

  function notify(userId, { type, listingId, claimId = null, message }) {
    const note = { id: randomUUID(), userId, type, listingId, claimId, message, readAt: null, createdAt: now().toISOString() }
    db.prepare(`INSERT INTO notifications (id, user_id, type, listing_id, claim_id, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(note.id, userId, type, listingId, claimId, message, note.createdAt)
    return note
  }

  /** Sends queued notifications after the transaction commits, then tells every tab the data changed. */
  function deliver(notes) {
    for (const note of notes) events.publish(note.userId, 'notification', note)
    events.broadcast('changed', { at: now().toISOString() })
  }

  function claimsVisibleTo(userId) {
    const rows = db.prepare(`SELECT claims.*, claimant.name AS claimant_name, claimant.email AS claimant_email,
        owner.id AS owner_id, owner.name AS owner_name, owner.email AS owner_email
      FROM claims
      JOIN listings ON listings.id = claims.listing_id
      JOIN users claimant ON claimant.id = claims.claimant_id
      JOIN users owner ON owner.id = listings.owner_id
      WHERE claims.claimant_id = ? OR listings.owner_id = ?
      ORDER BY claims.created_at DESC`).all(userId, userId)
    return rows.map((row) => {
      const viewerIsOwner = row.owner_id === userId
      return {
        id: row.id,
        listingId: row.listing_id,
        claimantId: row.claimant_id,
        claimantName: row.claimant_name,
        status: row.status,
        question: row.question,
        answer: row.answer,
        reason: row.reason,
        createdAt: row.created_at,
        decidedAt: row.decided_at,
        // Contact details are shared with the other party only after approval.
        contact: row.status === 'approved'
          ? (viewerIsOwner ? { name: row.claimant_name, email: row.claimant_email } : { name: row.owner_name, email: row.owner_email })
          : null,
      }
    })
  }

  function readDraft(body, kind) {
    const pin = body.location?.pin
    const draft = {
      kind,
      title: text(body.title),
      description: text(body.description),
      question: kind === 'found' ? text(body.question) : null,
      category: body.category,
      foundDate: body.foundDate,
      location: pin ? { buildingId: nearestBuilding(Number(pin.x), Number(pin.y)).id, pin: { x: Number(pin.x), y: Number(pin.y) } }
        : { buildingId: body.location?.buildingId },
      photo: body.photo,
    }
    return draft
  }

  function validate(draft) {
    const errors = draftErrors(draft, todayOnCampus(now()))
    if (Object.keys(errors).length) throw new HttpError(400, Object.values(errors)[0], errors)
  }

  function savePhoto(userId, photo) {
    const { mime, data } = parsePhoto(photo)
    const id = randomUUID()
    db.prepare('INSERT INTO photos (id, owner_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, userId, mime, data, now().toISOString())
    return id
  }

  // ---------- middleware ----------
  api.use(express.json({ limit: '6mb' }))
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!['GET', 'HEAD'].includes(req.method) && !req.is('application/json')) {
      // Requiring JSON blocks cross-site form posts (simple requests cannot send this content type).
      throw new HttpError(415, 'Send requests as JSON.')
    }
    req.user = userForToken(db, readCookie(req.headers.cookie, sessionCookie), now())
    next()
  })

  // ---------- auth ----------
  api.get('/auth/me', (req, res) => {
    res.json({ user: publicUser(req.user) })
  })

  api.post('/auth/register', (req, res) => {
    if (!authAttempts(req.ip)) throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.')
    const name = text(req.body.name)
    const email = text(req.body.email).toLowerCase()
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    const fields = {}
    if (name.length < 2 || name.length > 60) fields.name = 'Enter your name (2–60 characters).'
    if (!emailPattern.test(email) || email.length > 120) fields.email = 'Enter a valid email address.'
    if (password.length < 8 || password.length > 128) fields.password = 'Use at least 8 characters.'
    if (!fields.email && db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      fields.email = 'An account with this email already exists. Sign in instead.'
    }
    if (Object.keys(fields).length) throw new HttpError(400, Object.values(fields)[0], fields)
    const user = { id: randomUUID(), name, email }
    db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(user.id, name, email, hashPassword(password), now().toISOString())
    setSession(res, createSession(db, user.id, now()))
    res.status(201).json({ user: publicUser(user) })
  })

  api.post('/auth/login', (req, res) => {
    if (!authAttempts(req.ip)) throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.')
    const email = text(req.body.email).toLowerCase()
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    const row = db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?').get(email)
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new HttpError(401, 'That email and password don’t match an account.')
    }
    setSession(res, createSession(db, row.id, now()))
    res.json({ user: publicUser(row) })
  })

  api.post('/auth/logout', (req, res) => {
    endSession(db, readCookie(req.headers.cookie, sessionCookie))
    setSession(res, null)
    res.status(204).end()
  })

  // ---------- listings ----------
  api.get('/listings', (req, res) => {
    const rows = db.prepare(`${listingSelect} ORDER BY listings.event_date DESC, listings.created_at DESC`).all()
    res.json({ listings: rows.map(serializeListing) })
  })

  api.get('/listings/:id', (req, res) => {
    res.json({ listing: getListing(req.params.id) })
  })

  api.post('/listings', (req, res) => {
    const user = requireUser(req)
    const kind = kindById[req.body.kind] ? req.body.kind : null
    if (!kind) throw new HttpError(400, 'Choose whether you found or lost this item.')
    const draft = readDraft(req.body, kind)
    validate(draft)
    const id = randomUUID()
    const timestamp = now().toISOString()
    transaction(db, () => {
      const photoId = draft.photo?.data ? savePhoto(user.id, draft.photo) : null
      if (kind === 'found' && !photoId) throw new HttpError(400, 'Add a photo of the item.', { photo: 'Add a photo of the item.' })
      db.prepare(`INSERT INTO listings (id, kind, owner_id, status, title, description, question, category, event_date,
        building_id, pin_x, pin_y, photo_id, created_at, updated_at) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, kind, user.id, draft.title, draft.description, draft.question, draft.category, draft.foundDate,
          draft.location.buildingId, draft.location.pin?.x ?? null, draft.location.pin?.y ?? null, photoId, timestamp, timestamp)
    })
    deliver([])
    res.status(201).json({ listing: getListing(id) })
  })

  api.patch('/listings/:id', (req, res) => {
    const user = requireUser(req)
    const listing = getListing(req.params.id)
    if (listing.ownerId !== user.id) throw new HttpError(403, 'Only the person who posted this report can change it.')
    const timestamp = now().toISOString()
    const notes = []

    if ('status' in req.body) {
      const next = req.body.status
      const allowed = { closed: 'open', returned: 'awaiting-return' }
      if (allowed[next] !== listing.status) throw new HttpError(409, 'This report cannot be updated from its current status.')
      transaction(db, () => {
        db.prepare('UPDATE listings SET status = ?, updated_at = ? WHERE id = ?').run(next, timestamp, listing.id)
        if (next === 'closed') {
          const pending = db.prepare(`SELECT id, claimant_id FROM claims WHERE listing_id = ? AND status = 'pending'`).all(listing.id)
          db.prepare(`UPDATE claims SET status = 'rejected', reason = 'The poster closed this report.', decided_at = ?
            WHERE listing_id = ? AND status = 'pending'`).run(timestamp, listing.id)
          for (const claim of pending) {
            notes.push(notify(claim.claimant_id, { type: 'claim-rejected', listingId: listing.id, claimId: claim.id,
              message: `“${listing.title}” was closed by the person who posted it.` }))
          }
        } else {
          const approved = db.prepare(`SELECT id, claimant_id FROM claims WHERE listing_id = ? AND status = 'approved'`).get(listing.id)
          if (approved) {
            notes.push(notify(approved.claimant_id, { type: 'listing-returned', listingId: listing.id, claimId: approved.id,
              message: listing.kind === 'lost'
                ? `${user.name} marked “${listing.title}” as recovered. Thanks for helping!`
                : `${user.name} marked “${listing.title}” as returned to you.` }))
          }
        }
      })
      deliver(notes)
      return res.json({ listing: getListing(listing.id) })
    }

    if (listing.status !== 'open') throw new HttpError(409, 'Only open reports can be edited.')
    const draft = readDraft(req.body, listing.kind)
    const keepPhoto = !draft.photo?.data && draft.photo !== null
    validate({ ...draft, photo: keepPhoto ? listing.photo : draft.photo })
    transaction(db, () => {
      let photoId = db.prepare('SELECT photo_id, photo_sample FROM listings WHERE id = ?').get(listing.id)
      let sample = photoId.photo_sample
      photoId = photoId.photo_id
      if (draft.photo?.data) {
        photoId = savePhoto(user.id, draft.photo)
        sample = null
      } else if (draft.photo === null) {
        photoId = null
        sample = null
      }
      db.prepare(`UPDATE listings SET title = ?, description = ?, question = ?, category = ?, event_date = ?, building_id = ?,
        pin_x = ?, pin_y = ?, photo_id = ?, photo_sample = ?, updated_at = ? WHERE id = ?`)
        .run(draft.title, draft.description, draft.question, draft.category, draft.foundDate, draft.location.buildingId,
          draft.location.pin?.x ?? null, draft.location.pin?.y ?? null, photoId, sample, timestamp, listing.id)
    })
    deliver([])
    res.json({ listing: getListing(listing.id) })
  })

  // ---------- claims & responses ----------
  api.get('/claims', (req, res) => {
    const user = requireUser(req)
    res.json({ claims: claimsVisibleTo(user.id) })
  })

  api.post('/listings/:id/claims', (req, res) => {
    const user = requireUser(req)
    const listing = getListing(req.params.id)
    if (listing.ownerId === user.id) throw new HttpError(403, 'You can’t claim your own report.')
    if (listing.status !== 'open') throw new HttpError(409, 'This report is no longer accepting claims.')
    const question = listing.kind === 'lost' ? lostResponsePrompt : listing.question
    if (listing.kind === 'found' && req.body.question !== listing.question) {
      throw new HttpError(409, 'The finder updated the verification question. Reload the item and try again.')
    }
    const answer = text(req.body.answer)
    if (!answer || answer.length > 600) {
      throw new HttpError(400, 'Enter an answer of up to 600 characters.', { answer: 'Enter an answer of up to 600 characters.' })
    }
    if (db.prepare('SELECT 1 FROM claims WHERE listing_id = ? AND claimant_id = ?').get(listing.id, user.id)) {
      throw new HttpError(409, 'You already responded to this report.')
    }
    const id = randomUUID()
    const notes = []
    transaction(db, () => {
      db.prepare(`INSERT INTO claims (id, listing_id, claimant_id, status, question, answer, created_at)
        VALUES (?, ?, ?, 'pending', ?, ?, ?)`).run(id, listing.id, user.id, question, answer, now().toISOString())
      notes.push(notify(listing.ownerId, {
        type: listing.kind === 'lost' ? 'response-submitted' : 'claim-submitted', listingId: listing.id, claimId: id,
        message: listing.kind === 'lost'
          ? `${user.name} may have found your “${listing.title}”.`
          : `${user.name} sent a claim for “${listing.title}”.`,
      }))
    })
    deliver(notes)
    res.status(201).json({ claim: claimsVisibleTo(user.id).find((claim) => claim.id === id) })
  })

  api.patch('/claims/:id', (req, res) => {
    const user = requireUser(req)
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id)
    if (!claim) throw new HttpError(404, 'This claim could not be found.')
    const listing = getListing(claim.listing_id)
    if (listing.ownerId !== user.id) throw new HttpError(403, 'Only the person who posted this report can decide its claims.')
    const status = req.body.status
    if (!['approved', 'rejected'].includes(status)) throw new HttpError(400, 'Choose approve or decline.')
    if (listing.status !== 'open' || claim.status !== 'pending') throw new HttpError(409, 'This claim has already been decided.')
    const timestamp = now().toISOString()
    const lost = listing.kind === 'lost'
    const notes = []
    transaction(db, () => {
      db.prepare('UPDATE claims SET status = ?, decided_at = ? WHERE id = ?').run(status, timestamp, claim.id)
      if (status === 'approved') {
        db.prepare(`UPDATE listings SET status = 'awaiting-return', updated_at = ? WHERE id = ?`).run(timestamp, listing.id)
        const others = db.prepare(`SELECT id, claimant_id FROM claims WHERE listing_id = ? AND status = 'pending'`).all(listing.id)
        const reason = lost ? 'The owner matched their item with another finder.' : 'The finder approved another claim.'
        db.prepare(`UPDATE claims SET status = 'rejected', reason = ?, decided_at = ? WHERE listing_id = ? AND status = 'pending'`)
          .run(reason, timestamp, listing.id)
        for (const other of others) {
          notes.push(notify(other.claimant_id, { type: 'claim-rejected', listingId: listing.id, claimId: other.id,
            message: `Your ${lost ? 'response' : 'claim'} for “${listing.title}” was closed. ${reason}` }))
        }
        notes.push(notify(claim.claimant_id, { type: 'claim-approved', listingId: listing.id, claimId: claim.id,
          message: lost
            ? `${user.name} confirmed you found their “${listing.title}”. Contact details are ready.`
            : `${user.name} approved your claim for “${listing.title}”. Contact details are ready.` }))
      } else {
        notes.push(notify(claim.claimant_id, { type: 'claim-rejected', listingId: listing.id, claimId: claim.id,
          message: lost
            ? `${user.name} said the item you found isn’t their “${listing.title}”.`
            : `Your claim for “${listing.title}” was declined.` }))
      }
    })
    deliver(notes)
    res.json({ claim: claimsVisibleTo(user.id).find((entry) => entry.id === claim.id) })
  })

  // ---------- notifications ----------
  api.get('/notifications', (req, res) => {
    const user = requireUser(req)
    const rows = db.prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`).all(user.id)
    const { unread } = db.prepare('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND read_at IS NULL').get(user.id)
    res.json({
      unread,
      notifications: rows.map((row) => ({
        id: row.id, type: row.type, listingId: row.listing_id, claimId: row.claim_id,
        message: row.message, readAt: row.read_at, createdAt: row.created_at,
      })),
    })
  })

  api.post('/notifications/read', (req, res) => {
    const user = requireUser(req)
    const ids = Array.isArray(req.body.ids) ? req.body.ids.filter((id) => typeof id === 'string') : null
    const timestamp = now().toISOString()
    if (ids) {
      const mark = db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL')
      for (const id of ids) mark.run(timestamp, id, user.id)
    } else {
      db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(timestamp, user.id)
    }
    events.publish(user.id, 'changed', { at: timestamp })
    res.status(204).end()
  })

  api.get('/events', (req, res) => {
    const user = requireUser(req)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 5000\n\n')
    events.subscribe(user.id, res)
  })

  // ---------- photos ----------
  api.get('/photos/:id', (req, res) => {
    const photo = db.prepare('SELECT mime, data FROM photos WHERE id = ?').get(req.params.id)
    if (!photo) throw new HttpError(404, 'Photo not found.')
    res.setHeader('Content-Type', photo.mime)
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.end(Buffer.from(photo.data))
  })

  api.get('/health', (req, res) => res.json({ ok: true }))
  api.use((req, res) => { throw new HttpError(404, 'Unknown API route.') })

  // eslint-disable-next-line no-unused-vars
  api.use((error, req, res, next) => {
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Choose a photo under 3 MB.' })
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' })
    const status = error instanceof HttpError ? error.status : 500
    if (status === 500) console.error(error)
    res.status(status).json({ error: status === 500 ? 'Something went wrong on our side. Try again.' : error.message, fields: error.fields })
  })

  app.use('/api', api)
  return app
}
