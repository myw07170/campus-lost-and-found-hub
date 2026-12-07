import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Bell, Building2, Camera, HandHeart, ImagePlus, MapPin, PackageSearch, ShieldCheck, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useApp } from '../AppContext.jsx'
import { CampusMap, MapAttribution, mapPosition } from '../components/CampusMap.jsx'
import { AccountGate, BlankState, Category, ErrorMessage, ItemMeta, ItemPhoto, KindBadge } from '../components/ui.jsx'
import { buildings, locationLabel, nearestBuilding } from '../domain/campus.js'
import { categories, draftErrors, todayOnCampus } from '../domain/model.js'

async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG, or WebP image.')
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose an image under 10 MB.')

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error()
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86))
    if (!blob) throw new Error()
    return { blob }
  } catch {
    throw new Error('This image could not be opened. Choose another photo.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function fieldProps(id, error) {
  return { id, 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-error` : undefined }
}

function Field({ id, label, error, children, className = '' }) {
  return (
    <div className={`form-field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  )
}

function ReportEditor({ listing, kind }) {
  const { mutate, setNotice } = useApp()
  const navigate = useNavigate()
  const [draft, setDraft] = useState(() => listing ?? {
    kind, title: '', description: '', category: '', foundDate: todayOnCampus(), question: '', photo: null, location: null,
  })
  const lost = draft.kind === 'lost'
  const [mode, setMode] = useState(listing?.location.pin ? 'pin' : 'building')
  const [proposedPin, setProposedPin] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [readingPhoto, setReadingPhoto] = useState(false)
  const [review, setReview] = useState(false)
  const [saveError, setSaveError] = useState('')
  const request = useRef(0)
  const titleRef = useRef(null)
  const backTo = listing ? '/activity?tab=reports' : lost ? '/?kind=lost' : '/'

  function update(field, value) {
    setDraft((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: '' }))
  }

  async function choosePhoto(event) {
    const [file] = event.target.files
    event.target.value = ''
    if (!file) return
    const id = ++request.current
    setReadingPhoto(true)
    try {
      const photo = await preparePhoto(file)
      if (request.current === id) update('photo', photo)
    } catch (issue) {
      if (request.current === id) setErrors((current) => ({ ...current, photo: issue.message }))
    } finally {
      if (request.current === id) setReadingPhoto(false)
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode)
    setProposedPin(null)
    update('location', null)
  }

  function changeStep(next) {
    setReview(next)
    setSaveError('')
    window.scrollTo(0, 0)
    requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }))
  }

  function reviewDraft(event) {
    event.preventDefault()
    const next = draftErrors(draft)
    if (proposedPin) next.location = 'Confirm this pin before reviewing the report.'
    setErrors(next)
    const firstField = ['kind', 'title', 'category', 'foundDate', 'description', 'photo', 'location', 'question'].find((field) => next[field])
    if (firstField) {
      requestAnimationFrame(() => document.getElementById(`report-${firstField}`)?.focus())
    } else {
      changeStep(true)
    }
  }

  async function publish() {
    if (busy) return
    setBusy(true)
    setSaveError('')
    try {
      const id = await mutate({ type: listing ? 'edit' : 'publish', listingId: listing?.id, draft })
      setNotice(listing ? 'Post updated.' : lost
        ? 'Lost report posted. We’ll notify you when someone says they found it.'
        : 'Found item posted. We’ll notify you when someone claims it.')
      navigate(`/items/${id}`, {
        state: { backTo, backLabel: listing ? 'Back to My Activity' : 'Browse items' },
      })
    } catch (issue) {
      setSaveError(issue.message || 'Could not save the report. Your draft is ready to retry.')
    } finally {
      setBusy(false)
    }
  }

  const activePin = proposedPin ?? draft.location?.pin
  const building = proposedPin && nearestBuilding(proposedPin.x, proposedPin.y)

  return (
    <div className="inner-page report-page">
      <Link className="back-link" to={listing ? backTo : '/report'}><ArrowLeft size={17} aria-hidden="true" /> {listing ? 'My Activity' : 'Change post type'}</Link>
      <header className="page-heading">
        <div>
          <h1 tabIndex={-1} ref={titleRef}>{review ? 'Review your post' : listing ? 'Edit post' : lost ? 'Report a lost item' : 'Report a found item'}</h1>
          <p>{review ? 'Check how it will appear before you publish.' : lost
            ? 'Describe what you lost so anyone who picked it up can recognize it.'
            : 'Give the owner enough information to recognize the item.'}</p>
        </div>
        <ol className="report-steps" aria-label="Report progress">
          <li aria-current={review ? undefined : 'step'}><span>1</span> Item details</li>
          <li aria-current={review ? 'step' : undefined}><span>2</span> Review</li>
        </ol>
      </header>

      {review ? (
        <div className="review-layout">
          <div className="detail-photo"><ItemPhoto photo={draft.photo} alt={draft.title} eager lost={lost} /></div>
          <div className="panel review-panel">
            <div className="item-badges"><KindBadge kind={draft.kind} /><Category id={draft.category} /></div>
            <h2>{draft.title}</h2>
            <ItemMeta listing={draft} />
            <p className="item-description">{draft.description}</p>
            {lost
              ? <div className="form-tip"><Bell size={21} aria-hidden="true" /><div><strong>How you’ll hear back</strong><p>When someone says they found it, you’ll get a notification and can confirm whether it’s yours.</p></div></div>
              : <div className="form-tip"><ShieldCheck size={21} aria-hidden="true" /><div><strong>Question shown to claimants</strong><p>{draft.question}</p></div></div>}
            <ErrorMessage>{saveError}</ErrorMessage>
            <div className="inline-actions review-actions">
              <button className="button button-secondary" type="button" disabled={busy} onClick={() => changeStep(false)}>Back to edit</button>
              <button className="button button-primary" type="button" disabled={busy} onClick={publish}>
                {busy ? 'Saving…' : listing ? 'Save changes' : 'Publish post'} <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form className="report-editor" noValidate onSubmit={reviewDraft}>
          <section className="panel form-panel">
            <h2>Item details</h2>
            <div className="form-grid">
              <Field id="report-title" label="Item name" error={errors.title} className="span-fields">
                <input className="control" {...fieldProps('report-title', errors.title)} required maxLength={80}
                  placeholder={lost ? 'e.g. Gray graphing calculator' : 'e.g. Blue metal water bottle'}
                  value={draft.title} onChange={(event) => update('title', event.target.value)} />
              </Field>
              <Field id="report-category" label="Category" error={errors.category}>
                <select className="control" {...fieldProps('report-category', errors.category)} required value={draft.category}
                  onChange={(event) => update('category', event.target.value)}>
                  <option value="">Choose a category</option>
                  {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </Field>
              <Field id="report-foundDate" label={lost ? 'Date lost (best guess)' : 'Date found'} error={errors.foundDate}>
                <input type="date" className="control" {...fieldProps('report-foundDate', errors.foundDate)} required max={todayOnCampus()}
                  value={draft.foundDate} onChange={(event) => update('foundDate', event.target.value)} />
              </Field>
              <Field id="report-description" label="Public description" error={errors.description} className="span-fields">
                <textarea className="control" {...fieldProps('report-description', errors.description)} required rows="3" maxLength={600}
                  placeholder={lost ? 'Color, size, stickers, what was inside, and where you last had it.' : 'Describe the item and the area where you found it.'}
                  value={draft.description}
                  onChange={(event) => update('description', event.target.value)} />
              </Field>
            </div>
          </section>
          <section className="panel form-panel">
            <h2>Item photo{lost && <span className="optional"> · optional</span>}</h2>
            <p>{lost
              ? 'A photo of the item, or one that looks like it, helps finders recognize it. Leave out ID numbers and personal details.'
              : 'Show the item clearly. Keep names, IDs, contact details, and the verification answer out of the photo and public description.'}</p>
            <div className="photo-input">
              {draft.photo && <div className="upload-preview"><ItemPhoto photo={draft.photo} alt="Selected item photo" eager /></div>}
              <label className="upload-target" htmlFor="report-photo">
                <input className="sr-only" type="file" {...fieldProps('report-photo', errors.photo)}
                  accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
                <span className="upload-icon">{draft.photo ? <Camera size={22} /> : <ImagePlus size={22} />}</span>
                <strong>{readingPhoto ? 'Preparing photo…' : draft.photo ? 'Replace photo' : 'Choose a photo'}</strong>
                <small>JPG, PNG, or WebP · up to 10 MB</small>
              </label>
              {lost && draft.photo && (
                <button type="button" className="button button-quiet remove-photo" onClick={() => update('photo', null)}>
                  <Trash2 size={16} aria-hidden="true" /> Remove
                </button>
              )}
            </div>
            {errors.photo && <p className="field-error" id="report-photo-error">{errors.photo}</p>}
          </section>
          <section className="panel form-panel">
            <h2>{lost ? 'Where you last had it' : 'Found location'}</h2>
            <div className="location-switch" role="group" aria-label="How to add a location">
              <button type="button" className={`button ${mode === 'building' ? 'button-blue' : 'button-secondary'}`}
                aria-pressed={mode === 'building'} onClick={() => { if (mode !== 'building') switchMode('building') }}><Building2 size={18} /> Choose a building</button>
              <button type="button" className={`button ${mode === 'pin' ? 'button-blue' : 'button-secondary'}`}
                aria-pressed={mode === 'pin'} onClick={() => { if (mode !== 'pin') switchMode('pin') }}><MapPin size={18} /> Drop a pin</button>
            </div>
            {mode === 'building' ? (
              <Field id="report-location" label="Campus building" error={errors.location}>
                <select className="control" {...fieldProps('report-location', errors.location)} required
                  value={draft.location?.buildingId ?? ''} onChange={(event) => update('location', { buildingId: event.target.value })}>
                  <option value="">{lost ? 'Choose the closest building' : 'Choose where you found it'}</option>
                  {buildings.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </Field>
            ) : (
              <div id="report-location" tabIndex={-1}>
                <p className="pin-instructions">Click or tap the map where you {lost ? 'think you lost' : 'found'} the item, then confirm the location.</p>
                <CampusMap onPick={(x, y) => setProposedPin({ x, y })}>
                  {activePin && <span className="map-marker drop-pin" style={mapPosition(activePin)}><MapPin size={19} /></span>}
                </CampusMap>
                <MapAttribution />
                {proposedPin ? (
                  <div className="inline-actions pin-confirmation">
                    <strong>Near {building.name}</strong>
                    <button className="button button-blue" type="button" onClick={() => {
                      update('location', { buildingId: building.id, pin: proposedPin })
                      setProposedPin(null)
                    }}>Use this pin</button>
                  </div>
                ) : draft.location && <p className="confirmed-pin"><MapPin size={16} /> {locationLabel(draft.location)} · Pin confirmed</p>}
                {errors.location && <p className="field-error">{errors.location}</p>}
              </div>
            )}
          </section>
          {!lost && <section className="panel form-panel">
            <h2>Ownership check</h2>
            <p>Ask about a detail only the owner would know. You’ll use their answer to decide whether to approve a claim.</p>
            <Field id="report-question" label="Verification question" error={errors.question}>
              <input className="control" {...fieldProps('report-question', errors.question)} maxLength={200} required
                placeholder="e.g. What is written on the bottom of the bottle?" value={draft.question}
                onChange={(event) => update('question', event.target.value)} />
            </Field>
          </section>}
          <div className="form-actions">
            <Link className="button button-secondary" to={backTo}>Cancel</Link>
            <button type="submit" className="button button-primary" disabled={readingPhoto}>Review post <ArrowRight size={18} aria-hidden="true" /></button>
          </div>
        </form>
      )}
    </div>
  )
}

function KindChooser() {
  return (
    <div className="inner-page report-page">
      <Link className="back-link" to="/"><ArrowLeft size={17} aria-hidden="true" /> Browse items</Link>
      <header className="page-heading"><div><h1>What happened?</h1><p>Choose one to get started. It takes about a minute.</p></div></header>
      <div className="kind-choices">
        <Link className="kind-choice" to="/report?kind=lost">
          <span className="kind-choice-icon lost"><HandHeart size={28} aria-hidden="true" /></span>
          <strong>I lost something</strong>
          <span>Post a lost report so anyone who picked it up can tell you where it is.</span>
          <ArrowRight size={18} aria-hidden="true" className="kind-choice-arrow" />
        </Link>
        <Link className="kind-choice" to="/report?kind=found">
          <span className="kind-choice-icon"><PackageSearch size={28} aria-hidden="true" /></span>
          <strong>I found something</strong>
          <span>Post what you found with a question only the real owner can answer.</span>
          <ArrowRight size={18} aria-hidden="true" className="kind-choice-arrow" />
        </Link>
      </div>
    </div>
  )
}

export function ReportForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { actorId, data } = useApp()
  const kind = ['lost', 'found'].includes(params.get('kind')) ? params.get('kind') : null
  if (!actorId) return <AccountGate title="Sign in to post an item">You need an account so people can reach you about your post.</AccountGate>
  const listing = id ? data.listings.find((item) => item.id === id) : undefined
  if (id && (listing?.ownerId !== actorId || listing.status !== 'open')) {
    return <BlankState title="This post can’t be edited" action={<Link className="button button-primary" to="/activity">Go to My Activity</Link>}>
      Only the person who posted it can edit an open post.
    </BlankState>
  }
  if (!id && !kind) return <KindChooser />
  return <ReportEditor key={`${actorId}:${id ?? kind}`} listing={listing} kind={listing?.kind ?? kind} />
}
