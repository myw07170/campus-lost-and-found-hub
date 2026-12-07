import { useEffect, useRef, useState } from 'react'
import { ClipboardList, Inbox, Plus, ShieldCheck } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useApp } from '../AppContext.jsx'
import { AccountGate, BlankState, Dialog, ErrorMessage, HandoffContact, ItemMeta, ItemPhoto, ItemStatus, KindBadge } from '../components/ui.jsx'

function actionCopy(type, lost) {
  return {
    approve: lost ? {
      label: 'Yes, it’s mine', title: 'Confirm this is your item?',
      body: 'You and the finder will see each other’s email to arrange a handoff. Other responses will be closed.',
      done: 'Confirmed. You can now see the finder’s contact details.',
    } : {
      label: 'Approve claim', title: 'Approve this claim?',
      body: 'You and this claimant will see each other’s email to arrange a handoff. This post will stop accepting new claims.',
      done: 'Claim approved. You can now see the claimant’s contact details.',
    },
    reject: {
      label: lost ? 'Not mine' : 'Decline claim', title: lost ? 'Mark this response as not a match?' : 'Decline this claim?',
      body: `They’ll be notified that it wasn’t a match. Your post stays open.`,
      done: lost ? 'Response marked as not a match.' : 'Claim declined.',
    },
    close: {
      label: 'Close post', title: 'Close this post?',
      body: 'It will be removed from Browse, and anyone with a pending response will be notified.',
      done: 'Post closed.',
    },
    return: {
      label: lost ? 'Mark recovered' : 'Mark returned', title: lost ? 'Did you get your item back?' : 'Mark this item as returned?',
      body: lost ? 'This closes the post and thanks the person who found it.' : 'Confirm that you handed the item back to its owner.',
      done: lost ? 'Marked as recovered. Glad you got it back!' : 'Item marked as returned.',
    },
  }[type]
}

function ClaimResponse({ listing, claim, review, onAction, targeted }) {
  const lost = listing.kind === 'lost'
  const cardRef = useRef(null)
  const { key } = useLocation()

  // A new navigation can target the same claim. Background refreshes must not steal focus.
  useEffect(() => {
    if (!targeted) return
    const card = cardRef.current
    card.scrollIntoView({ block: card.offsetHeight > window.innerHeight ? 'end' : 'center' })
    card.focus({ preventScroll: true })
  }, [targeted, key])

  return (
    <div ref={cardRef} className={`claim-response${targeted ? ' is-target' : ''}`}
      tabIndex={targeted ? -1 : undefined}>
      <div className="claim-response-heading">
        <strong>{review ? claim.claimantName : lost ? 'Your message to the owner' : 'Your verification answer'}</strong>
        <ItemStatus status={claim.status} claim />
      </div>
      <p className="response-question">{claim.question}</p>
      <p className="response-answer">{claim.answer}</p>
      {claim.reason && <p className="response-note">{claim.reason}</p>}
      <HandoffContact contact={claim.contact} />
      {review && listing.status === 'open' && claim.status === 'pending' && (
        <div className="inline-actions">
          <button type="button" className="button button-blue" onClick={() => onAction('approve', listing, claim.id)}>{lost ? 'Yes, it’s mine' : 'Approve claim'}</button>
          <button type="button" className="button button-secondary" onClick={() => onAction('reject', listing, claim.id)}>{lost ? 'Not mine' : 'Decline'}</button>
        </div>
      )}
    </div>
  )
}

function ActivityContent() {
  const { data, actorId, account, mutate, setNotice } = useApp()
  const [params, setParams] = useSearchParams()
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tab = params.get('tab') === 'claims' ? 'claims' : 'reports'
  const selected = params.get('report')
  const targetClaimId = params.get('claimId')
  const reports = data.listings.filter((listing) => listing.ownerId === actorId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const myClaims = data.claims.filter((claim) => claim.claimantId === actorId)
  const backState = { backTo: `/activity?${params}`, backLabel: 'Back to My Activity' }
  const copy = action && actionCopy(action.type, action.lost)
  const pendingTotal = data.claims.filter((claim) => claim.status === 'pending'
    && reports.some((listing) => listing.id === claim.listingId)).length

  function ask(type, listing, claimId) {
    setError('')
    setAction({ type, listingId: listing.id, claimId, lost: listing.kind === 'lost' })
  }

  async function confirmAction() {
    setBusy(true)
    setError('')
    try {
      await mutate(action)
      setNotice(copy.done)
      setAction(null)
    } catch (issue) {
      setError(issue.message || 'Could not save this change. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="inner-page activity">
      <header className="page-heading">
        <div><h1>My Activity</h1><p>Signed in as {account.name}</p></div>
        <Link className="button button-primary" to="/report"><Plus size={18} aria-hidden="true" /> Post an item</Link>
      </header>
      <div className="activity-tabs" role="group" aria-label="Activity view">
        <button className={tab === 'reports' ? 'selected' : ''} type="button" aria-pressed={tab === 'reports'} onClick={() => setParams({ tab: 'reports' })}>
          <ClipboardList size={18} aria-hidden="true" /> My Posts <span>{reports.length}</span>
          {pendingTotal > 0 && <em className="tab-alert">{pendingTotal} to review</em>}
        </button>
        <button className={tab === 'claims' ? 'selected' : ''} type="button" aria-pressed={tab === 'claims'} onClick={() => setParams({ tab: 'claims' })}>
          <ShieldCheck size={18} aria-hidden="true" /> My Claims &amp; Responses <span>{myClaims.length}</span>
        </button>
      </div>

      {tab === 'reports' && (reports.length ? (
        <div className="activity-stack">
          {reports.map((listing) => {
            const claims = data.claims.filter((claim) => claim.listingId === listing.id)
            const pendingCount = claims.filter((claim) => claim.status === 'pending').length
            const expanded = selected === listing.id
            const claimRegion = `claims-for-${listing.id}`
            const lost = listing.kind === 'lost'
            const noun = lost ? 'responses' : 'claims'
            return (
              <article className={`panel activity-card${pendingCount ? ' needs-review' : ''}`} key={listing.id}>
                <div className="activity-card-main">
                  <div className="activity-photo"><ItemPhoto photo={listing.photo} alt="" lost={lost} /></div>
                  <div className="activity-item-info">
                    <div className="item-badges"><KindBadge kind={listing.kind} /><ItemStatus status={listing.status} kind={listing.kind} /></div>
                    <h2><Link to={`/items/${listing.id}`} state={backState}>{listing.title}</Link></h2>
                    <ItemMeta listing={listing} />
                  </div>
                </div>
                <div className="inline-actions report-actions">
                  {claims.length > 0 ? (
                    <button className="button button-blue" type="button" aria-expanded={expanded} aria-controls={claimRegion}
                      onClick={() => setParams(expanded ? { tab: 'reports' } : { tab: 'reports', report: listing.id })}>
                      {expanded ? `Hide ${noun}` : pendingCount ? `Review ${noun}` : `View ${noun}`}
                      {pendingCount > 0 && <span className="action-count">{pendingCount} new</span>}
                    </button>
                  ) : <span className="muted">No {noun} yet. We’ll notify you.</span>}
                  {listing.status === 'open' && <>
                    <Link className="button button-secondary" to={`/report/${listing.id}`}>Edit</Link>
                    <button type="button" className="button button-quiet" onClick={() => ask('close', listing)}>Close post</button>
                  </>}
                  {listing.status === 'awaiting-return' && (
                    <button type="button" className="button button-primary" onClick={() => ask('return', listing)}>{lost ? 'Mark recovered' : 'Mark returned'}</button>
                  )}
                </div>
                {claims.length > 0 && (
                  <div className="report-claim-list" id={claimRegion} hidden={!expanded}>
                    {expanded && claims.map((claim) => (
                      <ClaimResponse key={claim.id} listing={listing} claim={claim} review onAction={ask}
                        targeted={claim.id === targetClaimId} />
                    ))}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      ) : <BlankState icon={Inbox} title="No posts yet" action={<Link to="/report" className="button button-primary">Post an item</Link>}>
        Items you found or lost will appear here.
      </BlankState>)}

      {tab === 'claims' && (myClaims.length ? (
        <div className="activity-stack">
          {myClaims.map((claim) => {
            const listing = data.listings.find(({ id }) => id === claim.listingId)
            if (!listing) return null
            return (
              <article className="panel activity-card" key={claim.id}>
                <div className="activity-card-main">
                  <div className="activity-photo"><ItemPhoto photo={listing.photo} alt="" lost={listing.kind === 'lost'} /></div>
                  <div className="activity-item-info">
                    <div className="item-badges"><KindBadge kind={listing.kind} /><ItemStatus status={listing.status} kind={listing.kind} /></div>
                    <h2><Link to={`/items/${listing.id}`} state={backState}>{listing.title}</Link></h2>
                    <ItemMeta listing={listing} />
                  </div>
                </div>
                <ClaimResponse listing={listing} claim={claim} targeted={claim.id === targetClaimId} />
              </article>
            )
          })}
        </div>
      ) : <BlankState icon={Inbox} title="Nothing here yet" action={<Link to="/" className="button button-primary">Browse items</Link>}>
        When you claim a found item or tell someone you found their lost item, you can follow it here.
      </BlankState>)}

      {copy && (
        <Dialog title={copy.title} onClose={() => setAction(null)} busy={busy}>
          <p>{copy.body}</p>
          <ErrorMessage>{error}</ErrorMessage>
          <div className="dialog-actions">
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
            <button type="button" className={`button ${['close', 'reject'].includes(action.type) ? 'button-danger' : 'button-blue'}`}
              disabled={busy} onClick={confirmAction}>{busy ? 'Saving…' : copy.label}</button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

export function Activity() {
  const { actorId } = useApp()
  return actorId ? <ActivityContent key={actorId} /> : (
    <AccountGate title="Sign in to see your activity">Your posts, claims, and responses show up here.</AccountGate>
  )
}
