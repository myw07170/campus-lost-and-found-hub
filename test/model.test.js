import test from 'node:test'
import assert from 'node:assert/strict'
import { canClaim, draftErrors, filterListings, listingLabel } from '../src/domain/model.js'
import { seedData } from '../src/domain/seed.js'

const now = new Date('2026-11-15T20:00:00Z')
const today = '2026-11-15'

test('keyword, category, building, and date filters compose and exclude unavailable items', () => {
  const { listings } = seedData(now)
  const filters = { query: '  bLaCk  umbrella ', category: 'accessories', building: 'grainger', date: '30' }
  assert.deepEqual(filterListings(listings, filters, today).map(({ id }) => id), ['umbrella'])
  assert.deepEqual(filterListings(listings, { ...filters, date: '7' }, today), [])
  assert.deepEqual(filterListings(listings, { ...filters, category: 'electronics' }, today), [])
  assert.deepEqual(filterListings(listings, { ...filters, building: 'union' }, today), [])
  assert.deepEqual(filterListings(listings.map((item) => ({ ...item, status: 'returned' })), {}, today), [])
})

test('found and lost posts are listed separately', () => {
  const { listings } = seedData(now)
  const found = filterListings(listings, {}, today)
  const lost = filterListings(listings, { kind: 'lost' }, today)
  assert.ok(found.length > 0 && found.every((item) => item.kind === 'found'))
  assert.deepEqual(lost.map(({ id }) => id), ['lost-icard', 'lost-calculator', 'lost-scarf'])
  assert.deepEqual(filterListings(listings, { kind: 'lost', query: 'calculator' }, today).map(({ id }) => id), ['lost-calculator'])
})

test('lost reports do not need a photo or verification question, found items do', () => {
  const base = { title: 'Calculator', description: 'Gray', category: 'electronics', foundDate: today, location: { buildingId: 'ece' } }
  assert.deepEqual(Object.keys(draftErrors({ ...base, kind: 'lost' }, today)), [])
  assert.deepEqual(Object.keys(draftErrors({ ...base, kind: 'found' }, today)), ['question', 'photo'])
  assert.deepEqual(Object.keys(draftErrors({ ...base, kind: 'found', question: 'Color?', photo: { data: 'data:image/webp;base64,AA==' } }, today)), [])
  assert.deepEqual(Object.keys(draftErrors({ ...base, kind: 'lost', title: '', foundDate: '2026-02-30' }, today)), ['title', 'foundDate'])
  assert.ok(draftErrors({ ...base, kind: 'lost', foundDate: '2026-11-16' }, today).foundDate)
  assert.ok(draftErrors({ ...base, kind: 'lost', location: { buildingId: 'ece', pin: { x: 2, y: 0 } } }, today).location)
})

test('only signed-in non-owners without an earlier claim can claim an open post', () => {
  const state = seedData(now)
  const bottle = state.listings.find(({ id }) => id === 'bottle')
  const notebook = state.listings.find(({ id }) => id === 'notebook')
  assert.equal(canClaim(state, bottle, null), false)
  assert.equal(canClaim(state, bottle, 'avery'), false)
  assert.equal(canClaim(state, bottle, 'jordan'), true)
  assert.equal(canClaim(state, notebook, 'jordan'), false)
  assert.equal(canClaim(state, { ...bottle, status: 'closed' }, 'jordan'), false)
})

test('status labels read naturally for each post type', () => {
  assert.equal(listingLabel('returned', 'found'), 'Returned')
  assert.equal(listingLabel('returned', 'lost'), 'Recovered')
  assert.equal(listingLabel('open', 'lost'), 'Still missing')
})
