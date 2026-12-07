import { useId, useState } from 'react'
import { ArrowRight, Grid2X2, HandHeart, List, Map as MapIcon, MapPin, PackageSearch, Search, SlidersHorizontal, X } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useApp } from '../AppContext.jsx'
import { CampusMap, DecorativePins, MapAttribution, mapPosition } from '../components/CampusMap.jsx'
import { BlankState, ItemCard, ItemPhoto } from '../components/ui.jsx'
import { buildings, locationLabel, locationPoint } from '../domain/campus.js'
import { categories, dateOptions, filterListings, kinds, readableDate } from '../domain/model.js'

const views = [
  { id: 'gallery', label: 'Gallery', icon: Grid2X2 },
  { id: 'list', label: 'List', icon: List },
  { id: 'map', label: 'Map', icon: MapIcon },
]

function FilterSelect({ label, placeholder, options, value, onChange }) {
  const id = useId()
  return (
    <div className="filter-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder}</option>
        {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
  )
}

function groupMarkers(listings) {
  const groups = []
  for (const listing of listings) {
    const point = locationPoint(listing.location)
    const group = groups.find(({ x, y }) => Math.hypot((x - point.x) * 1.6, y - point.y) < 0.088)
    if (group) group.listings.push(listing)
    else groups.push({ x: point.x, y: point.y, listings: [listing] })
  }
  return groups
}

function ResultRow({ listing, detailState, compact = false }) {
  return (
    <li>
      <Link className={`result-row${compact ? ' result-row-compact' : ''}`} to={`/items/${listing.id}`} state={detailState}>
        <div className="row-photo"><ItemPhoto photo={listing.photo} alt="" lost={listing.kind === 'lost'} /></div>
        <div className="row-info"><strong>{listing.title}</strong><span>{locationLabel(listing.location)}</span></div>
        {!compact && <time dateTime={listing.foundDate}>{readableDate(listing.foundDate)}</time>}
        <ArrowRight size={17} className="row-arrow" aria-hidden="true" />
      </Link>
    </li>
  )
}

function MapResults({ listings, detailState }) {
  const [selectedId, setSelectedId] = useState(null)
  const groups = groupMarkers(listings)
  const selected = groups.find((group) => group.listings[0].id === selectedId && group.listings.length > 1)

  return (
    <div className="map-results">
      <div className="map-results-main">
        <CampusMap>
          {groups.map(({ x, y, listings: entries }) => {
            const [first] = entries
            const position = mapPosition({ x, y })
            return entries.length === 1 ? (
              <Link className="map-marker" key={first.id} style={position} aria-label={first.title} to={`/items/${first.id}`} state={detailState}>
                <MapPin size={18} aria-hidden="true" />
              </Link>
            ) : (
              <button type="button" className="map-marker map-marker-group" key={first.id} style={position}
                aria-expanded={selected?.listings === entries} aria-controls="map-result-list"
                aria-label={`Show ${entries.length} items near ${locationLabel(first.location).replace(/^Near /, '')}`}
                onClick={() => setSelectedId((current) => current === first.id ? null : first.id)}>
                {entries.length}
              </button>
            )
          })}
        </CampusMap>
        <MapAttribution />
      </div>
      <aside className="map-result-list" id="map-result-list" aria-label="Items shown on the map">
        <div className="map-result-header">
          <h3>{selected ? `${selected.listings.length} items near this pin` : 'Items on the map'}</h3>
          {selected && <button type="button" className="icon-button" aria-label="Show all map items" onClick={() => setSelectedId(null)}><X size={18} /></button>}
        </div>
        <ul className="result-list">
          {(selected?.listings ?? listings).map((listing) => <ResultRow key={listing.id} listing={listing} compact detailState={detailState} />)}
        </ul>
      </aside>
    </div>
  )
}

export function Browse() {
  const { data, requireAccount } = useApp()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const currentLocation = useLocation()
  const filters = {
    kind: params.get('kind') === 'lost' ? 'lost' : 'found',
    query: params.get('q') ?? '',
    category: categories.some(({ id }) => id === params.get('category')) ? params.get('category') : '',
    building: buildings.some(({ id }) => id === params.get('building')) ? params.get('building') : '',
    date: dateOptions.some(({ id }) => id === params.get('date')) ? params.get('date') : '',
  }
  const view = views.some(({ id }) => id === params.get('view')) ? params.get('view') : 'gallery'
  const listings = filterListings(data.listings, filters)
  const counts = Object.fromEntries(kinds.map(({ id }) => [id, filterListings(data.listings, { ...filters, kind: id }).length]))
  const lost = filters.kind === 'lost'
  const activeFilters = Boolean(filters.query || filters.category || filters.building || filters.date)
  const detailState = { backTo: `/${currentLocation.search}`, backLabel: 'Back to results' }

  function update(key, value) {
    const next = new URLSearchParams(params)
    if (!value || (key === 'view' && value === 'gallery') || (key === 'kind' && value === 'found')) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: key === 'q' })
  }

  function clearFilters() {
    const next = {}
    if (view !== 'gallery') next.view = view
    if (lost) next.kind = 'lost'
    setParams(next)
  }

  function post(kind) {
    requireAccount(() => navigate(`/report?kind=${kind}`))
  }

  return (
    <>
      <section className="browse-hero">
        <div className="hero-copy">
          <p className="hero-kicker"><span /> UIUC CAMPUS</p>
          <h1>Lost something<br className="hero-break" /> on campus?</h1>
          <p className="hero-description">Search what students have found around campus, or post what you lost so finders can reach you. You’ll get notified the moment someone responds.</p>
          <div className="hero-actions">
            <button type="button" className="button button-primary" onClick={() => post('lost')}><HandHeart size={18} aria-hidden="true" /> I lost something</button>
            <button type="button" className="button button-hero" onClick={() => post('found')}><PackageSearch size={18} aria-hidden="true" /> I found something</button>
          </div>
        </div>
        <div className="hero-map">
          <div aria-hidden="true" className="hero-map-art">
            <CampusMap dark><DecorativePins /></CampusMap>
          </div>
          <a className="hero-map-link" href="#found-items" onClick={(event) => {
            event.preventDefault()
            update('view', 'map')
            document.getElementById('found-items').scrollIntoView()
            document.getElementById('found-items').focus({ preventScroll: true })
          }}>
            <MapIcon size={19} aria-hidden="true" /> Explore the campus map <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      </section>

      <div className="kind-switch" role="tablist" aria-label="Which posts to show">
        {kinds.map(({ id, name }) => (
          <button key={id} type="button" role="tab" aria-selected={filters.kind === id} className={filters.kind === id ? 'selected' : ''}
            onClick={() => update('kind', id)}>
            {id === 'lost' ? <HandHeart size={18} aria-hidden="true" /> : <PackageSearch size={18} aria-hidden="true" />}
            {name} <span>{counts[id]}</span>
          </button>
        ))}
      </div>

      <section className="search-panel" aria-label={lost ? 'Filter lost reports' : 'Filter found items'}>
        <label className="filter-field search-field">
          <span>Search items</span>
          <span className="search-input"><Search size={19} aria-hidden="true" />
            <input type="search" value={filters.query} onChange={(event) => update('q', event.target.value)} placeholder={lost ? 'Try “calculator”' : 'Try “water bottle”'} />
          </span>
        </label>
        <FilterSelect label="Category" placeholder="All categories" options={categories} value={filters.category} onChange={(value) => update('category', value)} />
        <FilterSelect label="Building" placeholder="All buildings" options={buildings} value={filters.building} onChange={(value) => update('building', value)} />
        <FilterSelect label={lost ? 'Date lost' : 'Date found'} placeholder="Any date" options={dateOptions} value={filters.date} onChange={(value) => update('date', value)} />
      </section>

      <section className="found-section" id="found-items" aria-labelledby="found-heading" tabIndex={-1}>
        <div className="results-heading">
          <div>
            <h2 id="found-heading">{lost ? 'Lost reports' : 'Found items'}</h2>
            <p className="results-hint">{lost ? 'Seen one of these? Open it and tell the owner where you found it.' : 'Recognize something? Open it and answer the finder’s question to claim it.'}</p>
            <div className="result-summary">
              <p role="status">{listings.length} {listings.length === 1 ? 'item' : 'items'}</p>
              {activeFilters && <button type="button" onClick={clearFilters} className="text-button">Clear filters</button>}
            </div>
          </div>
          <div className="view-switch" role="group" aria-label="Results view">
            {views.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" className={id === view ? 'selected' : ''} onClick={() => update('view', id)} aria-pressed={id === view}>
                <Icon size={17} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
        </div>

        {!listings.length && (
          <BlankState icon={SlidersHorizontal} title={activeFilters ? 'No posts match your filters' : lost ? 'No open lost reports' : 'No open found items'}
            action={activeFilters
              ? <button type="button" className="button button-secondary" onClick={clearFilters}>Clear filters</button>
              : <button type="button" className="button button-primary" onClick={() => post(filters.kind)}>{lost ? 'Report a lost item' : 'Report a found item'}</button>}>
            {activeFilters
              ? (lost ? 'Try a different keyword, or check Found items in case someone already turned it in.' : 'Try a different keyword or broaden your filters. You can also post a lost report so finders can reach you.')
              : 'Check back soon.'}
          </BlankState>
        )}
        {listings.length > 0 && view === 'gallery' && <div className="item-grid">
          {listings.map((listing, index) => <ItemCard key={listing.id} listing={listing} detailState={detailState} eager={index < 3} />)}
        </div>}
        {listings.length > 0 && view === 'list' && <ul className="result-list result-list-full">
          {listings.map((listing) => <ResultRow key={listing.id} listing={listing} detailState={detailState} />)}
        </ul>}
        {listings.length > 0 && view === 'map' && <MapResults listings={listings} detailState={detailState} />}
      </section>
    </>
  )
}
