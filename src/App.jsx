import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bell, Check, ChevronDown, CircleAlert, ClipboardList, LogIn, LogOut, MapPin, Plus, X } from 'lucide-react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import { AppProvider, useApp } from './AppContext.jsx'
import { AuthDialog } from './components/AuthDialog.jsx'
import { BlankState } from './components/ui.jsx'
import { timeAgo } from './domain/model.js'
import { Browse } from './pages/Browse.jsx'
import { ItemDetail } from './pages/ItemDetail.jsx'
import { ReportForm } from './pages/ReportForm.jsx'
import { Activity } from './pages/Activity.jsx'

const ownerNotes = ['claim-submitted', 'response-submitted']

function notificationLink(note) {
  const review = ownerNotes.includes(note.type)
  const params = new URLSearchParams({ tab: review ? 'reports' : 'claims' })
  if (review && note.listingId) params.set('report', note.listingId)
  if (note.claimId) params.set('claimId', note.claimId)
  return `/activity?${params}`
}

/** Closes a popover on outside click or Escape. */
function usePopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onPointer = (event) => { if (!ref.current?.contains(event.target)) setOpen(false) }
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return { open, setOpen, ref }
}

function NotificationBell() {
  const { notifications, unread, markRead } = useApp()
  const { open, setOpen, ref } = usePopover()
  const navigate = useNavigate()

  function openNote(note) {
    setOpen(false)
    if (!note.readAt) markRead([note.id])
    navigate(notificationLink(note))
  }

  return (
    <div className="popover-anchor" ref={ref}>
      <button type="button" className="icon-button bell-button" aria-haspopup="true" aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} onClick={() => setOpen((value) => !value)}>
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && <span className="bell-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="popover notification-panel" role="region" aria-label="Notifications">
          <div className="popover-header">
            <strong>Notifications</strong>
            {unread > 0 && <button type="button" className="text-button" onClick={() => markRead(null)}>Mark all as read</button>}
          </div>
          {notifications.length ? (
            <ul className="notification-list">
              {notifications.map((note) => (
                <li key={note.id}>
                  <button type="button" className={`notification-item${note.readAt ? '' : ' unread'}`} onClick={() => openNote(note)}>
                    <span className={`notification-dot type-${note.type}`} aria-hidden="true" />
                    <span className="notification-text">
                      <span>{note.message}</span>
                      <time dateTime={note.createdAt}>{timeAgo(note.createdAt)}</time>
                    </span>
                    {!note.readAt && <span className="sr-only">Unread</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="popover-empty">You’re all caught up. We’ll let you know here when someone claims or responds to your posts.</p>
          )}
        </div>
      )}
    </div>
  )
}

function AccountMenu() {
  const { account, logout } = useApp()
  const { open, setOpen, ref } = usePopover()
  const navigate = useNavigate()
  return (
    <div className="popover-anchor" ref={ref}>
      <button className="button button-quiet account-trigger" type="button" aria-haspopup="true" aria-expanded={open}
        onClick={() => setOpen((value) => !value)}>
        <span className="avatar avatar-small">{account.initials}</span>
        <span className="account-name">{account.name}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div className="popover account-menu">
          <div className="account-summary">
            <span className="avatar">{account.initials}</span>
            <span><strong>{account.name}</strong><small>{account.email}</small></span>
          </div>
          <button type="button" className="menu-item" onClick={() => { setOpen(false); navigate('/activity') }}>
            <ClipboardList size={17} aria-hidden="true" /> My Activity
          </button>
          <button type="button" className="menu-item" onClick={async () => { setOpen(false); await logout(); navigate('/') }}>
            <LogOut size={17} aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

function Header() {
  const { account, requireAccount, showAccounts } = useApp()
  const navigate = useNavigate()
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link to="/" className="brand" aria-label="Campus Lost and Found home">
          <span className="brand-mark"><MapPin size={23} strokeWidth={2.4} aria-hidden="true" /></span>
          <span><strong>Campus Lost &amp; Found</strong><small>UNIVERSITY OF ILLINOIS</small></span>
        </Link>
        <nav className="main-nav" aria-label="Main navigation">
          <NavLink to="/" end>Browse</NavLink>
          <NavLink to="/activity">My Activity</NavLink>
        </nav>
        <div className="header-actions">
          <button className="button button-primary header-report" type="button" onClick={() => requireAccount(() => navigate('/report'))}>
            <Plus size={18} aria-hidden="true" /> Post an item
          </button>
          <div className="header-user">
            {account ? <>
              <NotificationBell />
              <AccountMenu />
            </> : (
              <button className="button button-quiet account-trigger" type="button" aria-haspopup="dialog" onClick={() => showAccounts('login')}>
                <LogIn size={17} aria-hidden="true" /><span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="shell footer-inner">
        <span><strong>Illini Finders</strong> <span className="footer-dot">·</span> CS 409 Final Project</span>
        <span>Meet in a public campus place to hand items back.</span>
      </div>
    </footer>
  )
}

function Layout() {
  const { data, loadError, reload, notice, setNotice } = useApp()
  const { pathname } = useLocation()
  const mainRef = useRef(null)
  const previousPath = useRef(pathname)
  const noticeMessage = typeof notice === 'string' ? notice : notice?.message
  const noticeKind = typeof notice === 'string' ? 'success' : notice?.kind

  // Reset the page before any route-specific effect focuses a notification target.
  useLayoutEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    window.scrollTo(0, 0)
    mainRef.current.focus({ preventScroll: true })
  }, [pathname])

  return (
    <div className="site-layout">
      <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); mainRef.current.focus() }}>Skip to content</a>
      <Header />
      <main id="main-content" ref={mainRef} tabIndex={-1} className="shell main-content">
        {loadError ? (
          <BlankState icon={CircleAlert} title="Could not load campus reports"
            action={<button type="button" className="button button-primary" onClick={reload}>Try again</button>}>
            {loadError}
          </BlankState>
        ) : data ? (
          <Routes>
            <Route path="/" element={<Browse />} />
            <Route path="/items/:id" element={<ItemDetail />} />
            <Route path="/report" element={<ReportForm />} />
            <Route path="/report/:id" element={<ReportForm />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="*" element={<BlankState title="Page not found" action={<Link className="button button-primary" to="/">Browse items</Link>} />} />
          </Routes>
        ) : <p className="load-status" role="status">Loading campus reports…</p>}
      </main>
      <Footer />
      <AuthDialog />
      <div className="notice-region" role="status" aria-live="polite">
        {noticeMessage && (
          <div className={`notice notice-${noticeKind}`}>
            {noticeKind === 'notification' ? <Bell size={19} aria-hidden="true" /> : <Check size={19} aria-hidden="true" />}
            <span>{noticeMessage}</span>
            <button type="button" className="icon-button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={17} /></button>
          </div>
        )}
      </div>
    </div>
  )
}

export function App() {
  return <AppProvider><Layout /></AppProvider>
}
