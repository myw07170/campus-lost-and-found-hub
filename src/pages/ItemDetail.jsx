import { useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, HandHeart, MapPin, ShieldCheck, UserRound } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useApp } from '../AppContext.jsx'
import { BlankState, Category, Dialog, ErrorMessage, HandoffContact, ItemPhoto, ItemStatus, KindBadge } from '../components/ui.jsx'
import { locationLabel } from '../domain/campus.js'
import { canClaim, lostResponsePrompt, readableDate } from '../domain/model.js'

function ClaimForm({ listing, onClose }) {
  const { mutate, setNotice } = useApp()
  const navigate = useNavigate()
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lost = listing.kind === 'lost'

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!answer.trim()) {
      setError(lost ? 'Tell the owner where you found it.' : 'Enter an answer to the verification question.')
      return
    }
    setError('')
    setBusy(true)
    try {
      await mutate({ type: 'claim', listingId: listing.id, question: listing.question, answer })
      onClose()
      setNotice(lost
        ? 'Response sent. The owner has been notified and you’ll hear back here.'
        : 'Claim sent. The finder has been notified. Track it in My Claims.')
      navigate('/activity?tab=claims')
    } catch (issue) {
      setError(issue.message || 'Could not send this. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={lost ? 'I found this item' : 'Claim item'} onClose={onClose} busy={busy}>
      <p>{lost
        ? 'Your message goes privately to the owner. They’ll be notified right away and can confirm it’s theirs.'
        : 'Your answer goes privately to the finder, who is notified right away. Use only details that identify the item.'}</p>
      <form onSubmit={submit} noValidate>
        <label htmlFor="claim-answer" className="claim-question">{lost ? lostResponsePrompt : listing.question}</label>
        <textarea id="claim-answer" className="control" rows="4" maxLength={600} required value={answer}
          placeholder={lost ? 'e.g. Found it on a bench outside the east entrance. It has an orange sticker on the back.' : undefined}
          onChange={(event) => { setAnswer(event.target.value); setError('') }}
          aria-invalid={Boolean(error)} aria-describedby={error ? 'claim-error' : 'claim-count'} />
        <p className="char-count" id="claim-count">{answer.length}/600</p>
        <div id="claim-error"><ErrorMessage>{error}</ErrorMessage></div>
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Sending…' : lost ? 'Send to owner' : 'Submit claim'}</button>
        </div>
      </form>
    </Dialog>
  )
}

export function ItemDetail() {
  const { id } = useParams()
  const { state } = useLocation()
  const { data, actorId, requireAccount } = useApp()
  const [claimActor, setClaimActor] = useState(null)
  const listing = data.listings.find((item) => item.id === id)

  if (!listing) {
    return <BlankState title="Report unavailable" action={<Link className="button button-primary" to="/">Browse items</Link>}>
      This report may have been removed.
    </BlankState>
  }

  const lost = listing.kind === 'lost'
  const owner = listing.ownerId === actorId
  const ownClaim = data.claims.find((claim) => claim.listingId === id && claim.claimantId === actorId)
  const available = canClaim(data, listing, actorId)
  const closeClaim = () => setClaimActor(null)

  return (
    <div className="inner-page item-detail">
      <Link to={state?.backTo ?? (lost ? '/?kind=lost' : '/')} className="back-link"><ArrowLeft size={17} aria-hidden="true" /> {state?.backLabel ?? 'Browse items'}</Link>
      <div className="detail-heading">
        <div className="item-badges"><KindBadge kind={listing.kind} /><Category id={listing.category} /><ItemStatus status={listing.status} kind={listing.kind} /></div>
        <h1>{listing.title}</h1>
      </div>
      <div className="detail-grid">
        <div className="detail-photo"><ItemPhoto photo={listing.photo} alt={listing.title} eager lost={lost} /></div>
        <div className="detail-side">
          <section className="panel detail-panel">
            <h2>About this item</h2>
            <p className="item-description">{listing.description}</p>
            <dl className="detail-facts">
              <div><MapPin size={19} aria-hidden="true" /><span><dt>{lost ? 'Last seen near' : 'Found at'}</dt><dd>{locationLabel(listing.location)}</dd></span></div>
              <div><CalendarDays size={19} aria-hidden="true" /><span><dt>{lost ? 'Date lost' : 'Date found'}</dt><dd><time dateTime={listing.foundDate}>{readableDate(listing.foundDate)}</time></dd></span></div>
              <div><UserRound size={19} aria-hidden="true" /><span><dt>Posted by</dt><dd>{owner ? 'You' : listing.ownerName}</dd></span></div>
            </dl>
          </section>
          <section className="panel claim-panel">
            <div className="claim-panel-title">
              {lost ? <HandHeart size={22} aria-hidden="true" /> : <ShieldCheck size={22} aria-hidden="true" />}
              <h2>{owner ? 'Your post' : lost ? 'Have you seen this?' : 'Is this yours?'}</h2>
            </div>
            {owner ? (
              <>
                <p>{lost ? 'We’ll notify you as soon as someone says they found it.' : 'We’ll notify you as soon as someone sends a claim.'} Manage it from My Activity.</p>
                <Link className="button button-primary" to={`/activity?tab=reports&report=${id}`}>Manage post <ArrowRight size={17} aria-hidden="true" /></Link>
              </>
            ) : ownClaim ? (
              <>
                <div className="claim-status-line">{lost ? 'Your response' : 'Your claim'} <ItemStatus status={ownClaim.status} claim /></div>
                <HandoffContact contact={ownClaim.contact} />
                <Link className="button button-secondary" to="/activity?tab=claims">View in My Activity <ArrowRight size={17} aria-hidden="true" /></Link>
              </>
            ) : listing.status === 'open' ? (
              <>
                <p>{lost
                  ? 'If you picked this up, let the owner know where you found it. They’ll be notified right away.'
                  : 'Answer the finder’s question. Only the finder sees your answer.'}</p>
                <button type="button" className="button button-primary" onClick={() => requireAccount(setClaimActor)}>
                  {lost ? 'I found this' : 'Claim item'} <ArrowRight size={17} aria-hidden="true" />
                </button>
              </>
            ) : (
              <p>{listing.status === 'awaiting-return'
                ? (lost ? 'The owner is arranging a handoff with the person who found it.' : 'The finder is arranging a handoff with the approved claimant.')
                : 'This post is closed to new responses.'}</p>
            )}
          </section>
        </div>
      </div>
      {available && claimActor === actorId && <ClaimForm listing={listing} onClose={closeClaim} />}
    </div>
  )
}
