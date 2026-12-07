import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, blobToDataUrl } from './api.js'

const AppContext = createContext(null)

async function photoPayload(photo) {
  if (photo?.blob) return { data: await blobToDataUrl(photo.blob) }
  return photo ?? null
}

async function draftPayload(draft) {
  const { kind, title, description, question, category, foundDate, location } = draft
  return { kind, title, description, question, category, foundDate, location, photo: await photoPayload(draft.photo) }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined)
  const [listings, setListings] = useState(null)
  const [claims, setClaims] = useState([])
  const [notifications, setNotifications] = useState({ unread: 0, notifications: [] })
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [signIn, setSignIn] = useState(null)
  const [notice, setNotice] = useState('')
  const userId = user?.id ?? null
  const userRef = useRef(userId)
  userRef.current = userId

  const refresh = useCallback(async () => {
    const id = userRef.current
    const [listingData, claimData, noteData] = await Promise.all([
      api('listings'),
      id ? api('claims') : { claims: [] },
      id ? api('notifications') : { unread: 0, notifications: [] },
    ])
    if (userRef.current !== id) return
    setListings(listingData.listings)
    setClaims(claimData.claims)
    setNotifications(noteData)
  }, [])

  // Load the session once, then data whenever the signed-in user changes.
  useEffect(() => {
    api('auth/me').then(({ user: me }) => setUser(me)).catch(() => setUser(null))
  }, [])

  useEffect(() => {
    if (user === undefined) return
    let cancelled = false
    refresh().then(() => { if (!cancelled) setLoadError('') }).catch((error) => {
      if (!cancelled) setLoadError(error.message)
    })
    return () => { cancelled = true }
  }, [user, attempt, refresh])

  // Live updates: the server pushes notifications, so nobody has to refresh the page.
  useEffect(() => {
    if (!userId || typeof EventSource === 'undefined') return
    const source = new EventSource('api/events')
    source.addEventListener('notification', (event) => {
      const note = JSON.parse(event.data)
      setNotice({ message: note.message, kind: 'notification' })
      refresh().catch(() => {})
    })
    source.addEventListener('changed', () => refresh().catch(() => {}))
    return () => source.close()
  }, [userId, refresh])

  // Fallback for networks that block event streams: refresh when the tab regains focus.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') refresh().catch(() => {}) }
    document.addEventListener('visibilitychange', onFocus)
    return () => document.removeEventListener('visibilitychange', onFocus)
  }, [refresh])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 7000)
    return () => clearTimeout(timer)
  }, [notice])

  function finishSignIn(nextUser) {
    const resume = signIn?.resume
    setUser(nextUser)
    setSignIn(null)
    setNotice(`Signed in as ${nextUser.name}.`)
    resume?.(nextUser.id)
  }

  async function login(credentials) {
    const { user: nextUser } = await api('auth/login', { method: 'POST', body: credentials })
    finishSignIn(nextUser)
  }

  async function register(details) {
    const { user: nextUser } = await api('auth/register', { method: 'POST', body: details })
    finishSignIn(nextUser)
  }

  async function logout() {
    await api('auth/logout', { method: 'POST', body: {} })
    setUser(null)
    setClaims([])
    setNotifications({ unread: 0, notifications: [] })
    setNotice('You signed out.')
  }

  async function mutate(action) {
    let result
    switch (action.type) {
      case 'publish':
        result = (await api('listings', { method: 'POST', body: await draftPayload(action.draft) })).listing.id
        break
      case 'edit':
        result = (await api(`listings/${action.listingId}`, { method: 'PATCH', body: await draftPayload(action.draft) })).listing.id
        break
      case 'claim':
        result = (await api(`listings/${action.listingId}/claims`, {
          method: 'POST', body: { question: action.question, answer: action.answer },
        })).claim.id
        break
      case 'approve':
      case 'reject':
        await api(`claims/${action.claimId}`, { method: 'PATCH', body: { status: action.type === 'approve' ? 'approved' : 'rejected' } })
        break
      case 'close':
      case 'return':
        await api(`listings/${action.listingId}`, { method: 'PATCH', body: { status: action.type === 'close' ? 'closed' : 'returned' } })
        break
      default:
        throw new Error('Unknown action.')
    }
    await refresh()
    return result
  }

  async function markRead(ids) {
    setNotifications((current) => {
      const marked = current.notifications.map((note) => (!ids || ids.includes(note.id)) && !note.readAt
        ? { ...note, readAt: new Date().toISOString() } : note)
      return { notifications: marked, unread: marked.filter((note) => !note.readAt).length }
    })
    await api('notifications/read', { method: 'POST', body: ids ? { ids } : {} }).catch(() => {})
  }

  function requireAccount(resume) {
    if (userId) resume(userId)
    else setSignIn({ resume })
  }

  const ready = user !== undefined && listings !== null
  return (
    <AppContext.Provider value={{
      account: user ?? null, actorId: userId, ready,
      data: ready ? { listings, claims } : null,
      loadError, mutate, notice, setNotice, signIn, login, register, logout,
      notifications: notifications.notifications, unread: notifications.unread, markRead,
      requireAccount, showAccounts: (mode = 'login') => setSignIn({ mode }), dismissAccounts: () => setSignIn(null),
      reload: () => { setLoadError(''); setAttempt((current) => current + 1) },
    }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  return useContext(AppContext)
}
