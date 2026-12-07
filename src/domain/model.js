import { buildingById, locationLabel } from './campus.js'

export const kinds = [
  { id: 'found', name: 'Found items', short: 'Found', verb: 'found' },
  { id: 'lost', name: 'Lost reports', short: 'Lost', verb: 'lost' },
]
export const kindById = Object.fromEntries(kinds.map((kind) => [kind.id, kind]))

export const categories = [
  { id: 'electronics', name: 'Electronics' },
  { id: 'accessories', name: 'Accessories' },
  { id: 'keys', name: 'Keys & IDs' },
  { id: 'school', name: 'School supplies' },
  { id: 'clothing', name: 'Clothing' },
  { id: 'other', name: 'Other' },
]
export const categoryById = Object.fromEntries(categories.map((category) => [category.id, category]))

export const listingStatuses = ['open', 'awaiting-return', 'returned', 'closed']
const listingLabelSets = {
  found: { open: 'Open', 'awaiting-return': 'Handoff pending', returned: 'Returned', closed: 'Closed' },
  lost: { open: 'Still missing', 'awaiting-return': 'Handoff pending', returned: 'Recovered', closed: 'Closed' },
}
export function listingLabel(status, kind = 'found') {
  return (listingLabelSets[kind] ?? listingLabelSets.found)[status]
}

export const claimLabels = { pending: 'Pending', approved: 'Approved', rejected: 'Declined' }
export const dateOptions = [
  { id: '7', name: 'Last 7 days' },
  { id: '30', name: 'Last 30 days' },
]

/** The prompt a finder answers when they respond to a lost-item report. */
export const lostResponsePrompt = 'Where did you find it, and what details show it matches?'

const campusDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
})
const displayDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
})

export function todayOnCampus(now = new Date()) {
  return campusDate.format(now)
}

export function daysBefore(date, offset) {
  const day = new Date(`${date}T12:00:00Z`)
  day.setUTCDate(day.getUTCDate() - offset)
  return day.toISOString().slice(0, 10)
}

export function readableDate(date) {
  return displayDate.format(new Date(`${date}T12:00:00Z`))
}

export function timeAgo(iso, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

function hasPhoto(photo) {
  if (!photo) return false
  if (photo.sample || photo.url) return true
  if (typeof photo.data === 'string' && photo.data.startsWith('data:image/')) return true
  return typeof Blob !== 'undefined' && photo.blob instanceof Blob
}

/**
 * Validates a report draft. Shared by the browser form and the API so both
 * show the same messages.
 */
export function draftErrors(draft, today = todayOnCampus()) {
  const errors = {}
  const kind = kindById[draft.kind] ? draft.kind : 'found'
  const lost = kind === 'lost'
  const textLimits = { title: 80, description: 600, ...(lost ? {} : { question: 200 }) }
  const requiredMessages = {
    title: 'Enter an item name.',
    description: lost ? 'Describe the item and where you last had it.' : 'Describe the item and where you found it.',
    question: 'Enter a question only the owner can answer.',
  }
  if (!kindById[draft.kind]) errors.kind = 'Choose whether you found or lost this item.'
  for (const [field, max] of Object.entries(textLimits)) {
    const value = typeof draft[field] === 'string' ? draft[field].trim() : ''
    if (!value) errors[field] = requiredMessages[field]
    else if (value.length > max) errors[field] = `Use ${max} characters or fewer.`
  }
  if (!Object.hasOwn(categoryById, draft.category ?? '')) errors.category = 'Pick a category.'
  if (!lost && !hasPhoto(draft.photo)) errors.photo = 'Add a photo of the item.'
  const date = new Date(`${draft.foundDate}T12:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.foundDate ?? '') || Number.isNaN(date.getTime())
    || date.toISOString().slice(0, 10) !== draft.foundDate || draft.foundDate > today) {
    errors.foundDate = 'Enter a valid date on or before today.'
  }
  if (!Object.hasOwn(buildingById, draft.location?.buildingId ?? '')) {
    errors.location = 'Choose a building or drop a pin.'
  } else if (draft.location.pin) {
    const { x, y } = draft.location.pin
    if (![x, y].every((coordinate) => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1)) {
      errors.location = 'Choose a location within the campus map.'
    }
  }
  return errors
}

export function filterListings(listings, filters, today = todayOnCampus()) {
  const kind = kindById[filters.kind] ? filters.kind : 'found'
  const terms = (filters.query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const dateRange = dateOptions.some((option) => option.id === filters.date) ? Number(filters.date) : null
  const cutoff = dateRange ? daysBefore(today, dateRange - 1) : null
  return listings.filter((listing) => {
    if (listing.kind !== kind || listing.status !== 'open'
      || (filters.category && listing.category !== filters.category)
      || (filters.building && listing.location.buildingId !== filters.building)
      || (cutoff && listing.foundDate < cutoff)) return false
    const publicText = [listing.title, listing.description, locationLabel(listing.location),
      categoryById[listing.category].name].join(' ').toLowerCase()
    return terms.every((term) => publicText.includes(term))
  }).sort((a, b) => b.foundDate.localeCompare(a.foundDate) || b.createdAt.localeCompare(a.createdAt))
}

/** Whether the signed-in user may send a claim (found item) or response (lost report). */
export function canClaim(state, listing, userId) {
  return Boolean(userId && listing?.status === 'open' && listing.ownerId !== userId
    && !state.claims.some((claim) => claim.listingId === listing.id && claim.claimantId === userId))
}
