import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../server/app.js'
import { openDatabase } from '../server/db.js'
import { seedPassword } from '../src/domain/seed.js'

const photo = { data: `data:image/png;base64,${Buffer.from('fake png bytes').toString('base64')}` }

async function startServer() {
  const db = openDatabase(':memory:')
  const app = createApp({ db })
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}/api`
  return { base, close: () => new Promise((resolve) => server.close(resolve)) }
}

/** A tiny client that keeps its own session cookie, like one browser. */
function client(base) {
  let cookie = ''
  return async (path, { method = 'GET', body, json = true } = {}) => {
    const response = await fetch(`${base}/${path}`, {
      method,
      headers: { ...(cookie && { cookie }), ...(body !== undefined && json && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : json ? JSON.stringify(body) : body,
    })
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    const data = response.status === 204 ? null : await response.json()
    return { status: response.status, data }
  }
}

test('registration, sign-in, sign-out, and protected routes', async (t) => {
  const { base, close } = await startServer()
  t.after(close)
  const browser = client(base)

  assert.equal((await browser('auth/me')).data.user, null)
  assert.equal((await browser('claims')).status, 401)
  assert.equal((await browser('listings', { method: 'POST', body: { kind: 'lost' } })).status, 401)

  const weak = await browser('auth/register', { method: 'POST', body: { name: 'Sam', email: 'sam@illinois.edu', password: 'short' } })
  assert.equal(weak.status, 400)
  assert.ok(weak.data.fields.password)

  const created = await browser('auth/register', { method: 'POST', body: { name: 'Sam Park', email: 'Sam@Illinois.edu', password: 'correct horse' } })
  assert.equal(created.status, 201)
  assert.equal(created.data.user.email, 'sam@illinois.edu')
  assert.equal((await browser('auth/me')).data.user.name, 'Sam Park')

  const duplicate = await client(base)('auth/register', { method: 'POST', body: { name: 'Sam', email: 'sam@illinois.edu', password: 'another one' } })
  assert.equal(duplicate.status, 400)

  assert.equal((await browser('auth/logout', { method: 'POST', body: {} })).status, 204)
  assert.equal((await browser('auth/me')).data.user, null)

  assert.equal((await browser('auth/login', { method: 'POST', body: { email: 'sam@illinois.edu', password: 'wrong password' } })).status, 401)
  assert.equal((await browser('auth/login', { method: 'POST', body: { email: 'SAM@illinois.edu', password: 'correct horse' } })).status, 200)
  assert.equal((await browser('auth/me')).data.user.name, 'Sam Park')

  const formPost = await browser('auth/logout', { method: 'POST', body: 'x=1', json: false })
  assert.equal(formPost.status, 415)
})

test('claim flow: notify the finder, approve, share contact, mark returned', async (t) => {
  const { base, close } = await startServer()
  t.after(close)
  const avery = client(base)
  const jordan = client(base)
  await avery('auth/login', { method: 'POST', body: { email: 'avery@example.test', password: seedPassword } })
  await jordan('auth/login', { method: 'POST', body: { email: 'jordan@example.test', password: seedPassword } })

  const { data: { listing: bottle } } = await jordan('listings/bottle')
  assert.equal((await avery('listings/bottle/claims', { method: 'POST', body: { question: bottle.question, answer: 'mine' } })).status, 403)
  assert.equal((await jordan('listings/bottle/claims', { method: 'POST', body: { question: 'old question', answer: 'mine' } })).status, 409)
  const sent = await jordan('listings/bottle/claims', { method: 'POST', body: { question: bottle.question, answer: 'Blue initials on the bottom.' } })
  assert.equal(sent.status, 201)
  assert.equal((await jordan('listings/bottle/claims', { method: 'POST', body: { question: bottle.question, answer: 'again' } })).status, 409)

  const notes = (await avery('notifications')).data
  assert.ok(notes.unread >= 2)
  assert.match(notes.notifications[0].message, /Jordan Lee sent a claim for “Blue metal water bottle”/)

  const claimId = sent.data.claim.id
  assert.equal(sent.data.claim.contact, null)
  assert.equal((await jordan(`claims/${claimId}`, { method: 'PATCH', body: { status: 'approved' } })).status, 403)
  const approved = await avery(`claims/${claimId}`, { method: 'PATCH', body: { status: 'approved' } })
  assert.equal(approved.status, 200)
  assert.equal(approved.data.claim.contact.email, 'jordan@example.test')

  const jordanClaim = (await jordan('claims')).data.claims.find(({ id }) => id === claimId)
  assert.equal(jordanClaim.status, 'approved')
  assert.equal(jordanClaim.contact.email, 'avery@example.test')
  assert.match((await jordan('notifications')).data.notifications[0].message, /approved your claim/)

  assert.equal((await avery('listings/bottle', { method: 'PATCH', body: { status: 'closed' } })).status, 409)
  assert.equal((await avery('listings/bottle', { method: 'PATCH', body: { status: 'returned' } })).data.listing.status, 'returned')

  await avery('notifications/read', { method: 'POST', body: {} })
  assert.equal((await avery('notifications')).data.unread, 0)
})

test('claims stay private to the claimant and the poster', async (t) => {
  const { base, close } = await startServer()
  t.after(close)
  const stranger = client(base)
  await stranger('auth/register', { method: 'POST', body: { name: 'Riley Kim', email: 'riley@example.test', password: 'password123' } })
  assert.deepEqual((await stranger('claims')).data.claims, [])
  assert.equal((await stranger('claims/notebook-claim', { method: 'PATCH', body: { status: 'approved' } })).status, 403)
})

test('lost reports: post without a photo, receive a response, confirm, recover', async (t) => {
  const { base, close } = await startServer()
  t.after(close)
  const owner = client(base)
  const finder = client(base)
  await owner('auth/register', { method: 'POST', body: { name: 'Taylor Brooks', email: 'taylor@example.test', password: 'password123' } })
  await finder('auth/login', { method: 'POST', body: { email: 'jordan@example.test', password: seedPassword } })

  const invalid = await owner('listings', { method: 'POST', body: { kind: 'lost', title: '', category: 'school' } })
  assert.equal(invalid.status, 400)
  assert.ok(invalid.data.fields.title)

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
  const posted = await owner('listings', { method: 'POST', body: {
    kind: 'lost', title: 'Green backpack', description: 'Has a keychain.', category: 'other',
    foundDate: today, location: { buildingId: 'union', pin: { x: 0.59, y: 0.47 } },
  } })
  assert.equal(posted.status, 201)
  const listing = posted.data.listing
  assert.equal(listing.kind, 'lost')
  assert.equal(listing.photo, null)
  assert.equal(listing.location.buildingId, 'union')

  const response = await finder(`listings/${listing.id}/claims`, { method: 'POST', body: { answer: 'Found it in the Union lobby.' } })
  assert.equal(response.status, 201)
  assert.match((await owner('notifications')).data.notifications[0].message, /Jordan Lee may have found your “Green backpack”/)

  await owner(`claims/${response.data.claim.id}`, { method: 'PATCH', body: { status: 'approved' } })
  const recovered = await owner(`listings/${listing.id}`, { method: 'PATCH', body: { status: 'returned' } })
  assert.equal(recovered.data.listing.status, 'returned')
  assert.match((await finder('notifications')).data.notifications[0].message, /recovered/)
})

test('found reports require a photo, which is stored and served by the API', async (t) => {
  const { base, close } = await startServer()
  t.after(close)
  const avery = client(base)
  await avery('auth/login', { method: 'POST', body: { email: 'avery@example.test', password: seedPassword } })
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
  const draft = { kind: 'found', title: 'Silver ring', description: 'On a sink.', question: 'Engraving?', category: 'accessories',
    foundDate: today, location: { buildingId: 'siebel' } }
  assert.equal((await avery('listings', { method: 'POST', body: draft })).status, 400)
  const posted = await avery('listings', { method: 'POST', body: { ...draft, photo } })
  assert.equal(posted.status, 201)
  const image = await fetch(`${base}/${posted.data.listing.photo.url.replace(/^api\//, '')}`)
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.equal(Buffer.from(await image.arrayBuffer()).toString(), 'fake png bytes')

  const edited = await avery(`listings/${posted.data.listing.id}`, { method: 'PATCH', body: { ...draft, title: 'Silver ring with stone', photo: posted.data.listing.photo } })
  assert.equal(edited.data.listing.title, 'Silver ring with stone')
  assert.equal(edited.data.listing.photo.url, posted.data.listing.photo.url)
})
