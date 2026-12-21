import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { caseTimeWithOffset, formatCaseTime } from '../case-time';
import './place-evidence.css';

const PlaceMap = lazy(() => import('./PlaceMap'));
const relationship = {
  mention: 'Mentioned in document', address: 'Printed address',
  reported_presence: 'Reported presence', event_location: 'Reported event location',
};

function placeSortTime({ event_time, time_basis }) {
  if (!event_time) return Infinity;
  // Match Recorded events by listing date-only records after timed events on that IST day.
  const dateOnly = time_basis === 'date_only' || /^\d{4}-\d{2}-\d{2}$/.test(event_time);
  const time = Date.parse(dateOnly ? caseTimeWithOffset(event_time.slice(0, 10) + 'T23:59:59.999') : event_time);
  return Number.isFinite(time) ? time : Infinity;
}

function PlaceReview({ item, path, api, people, onSave, onSource, onTimeline }) {
  const [matches, setMatches] = useState(null);
  const [matchId, setMatchId] = useState('');
  const [personId, setPersonId] = useState(item.review?.person?.id || '');
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = path + '/' + encodeURIComponent(item.id);

  async function find() {
    setReviewing(true);
    setBusy(true);
    setError('');
    try {
      const choices = await api(endpoint + '/matches');
      setMatches(choices);
      setMatchId(choices.some(option => option.id === item.review?.match?.id) ? item.review.match.id : '');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function save(status) {
    setBusy(true);
    setError('');
    try {
      const review = await api(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, match_id: matchId || null, person_id: personId || null }),
      });
      setReviewing(false);
      onSave(item.id, review);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const { place, locator, review } = item;
  return <article className="place-record" id={'place-' + item.id}>
    <div className="place-record-header">
      <div>
        <h3>{place.text}</h3>
        <p>{relationship[place.relation]}{place.subject ? ` · ${place.subject}` : ''}
          {item.event_time ? ` · ${formatCaseTime(item.event_time, item.time_basis)}` : ''}</p>
      </div>
      <span className="badge">{review?.status === 'confirmed' ? 'Mapped' : review?.status === 'unresolved' ? 'Unresolved' : 'Needs review'}</span>
    </div>
    {review?.match && <p>{review.match.name} · {review.match.geometry === 'area' ? 'Area reference' : 'Site reference'}
      {review.person ? ` · Linked case person: ${review.person.label}` : ''}</p>}
    <blockquote>{item.passage}</blockquote>
    <div className="place-actions">
      <Button variant="outline" size="sm" onClick={() => onSource(item.id, place.text)}>
        {locator.page ? `View source page ${locator.page}` : 'View source'}
      </Button>
      <Button size="sm" onClick={find} disabled={busy}>{review ? 'Review place' : 'Find place matches'}</Button>
      {item.event_time && review?.match && <a href="#recorded-event-list" onClick={() => onTimeline?.(item.id)}>View in timeline</a>}
    </div>
    {reviewing && <div className="place-match-review">
      {busy && !matches && <p role="status">Looking up places locally…</p>}
      {matches?.length === 0 && <p>No matching places in the local index.</p>}
      {matches?.length > 0 && <label>Place match
        <select value={matchId} onChange={event => setMatchId(event.target.value)} disabled={busy}>
          <option value="">Choose a match</option>
          {matches.map(choice => <option key={choice.id} value={choice.id}>
            {choice.name} · {choice.level} · {choice.provider}
          </option>)}
        </select>
      </label>}
      {place.relation === 'reported_presence' && people.length > 0 && <label>Link to a person already in this case (optional)
        <select value={personId} onChange={event => setPersonId(event.target.value)}>
          <option value="">Keep person as written in source</option>
          {people.map(person => <option key={person.id} value={person.id}>
            {person.label}{person.attrs?.authoritative_id ? ` · ${person.attrs.authoritative_id}` : ` · ${person.id.slice(-8)}`}
          </option>)}
        </select>
      </label>}
      <div className="place-actions">
        <Button size="sm" disabled={!matchId || busy} onClick={() => save('confirmed')}>Confirm place</Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => save('unresolved')}>Leave unresolved</Button>
      </div>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
  </article>;
}

export default function DocumentPlaces({ caseId, api, onSource, onChanged, people, darkMode, onUpload, onTimeline, children }) {
  const [places, setPlaces] = useState(null);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(15);
  const path = '/places/' + encodeURIComponent(caseId);
  useEffect(() => {
    if (!caseId) return;
    const abort = new AbortController();
    api(path, { signal: abort.signal }).then(data => {
      if (!abort.signal.aborted) setPlaces([...data].sort((a, b) => placeSortTime(a) - placeSortTime(b)));
    }).catch(err => { if (!abort.signal.aborted) setError(err.message); });
    return () => abort.abort();
  }, [api, caseId, path]);

  const confirmed = useMemo(() => (places || []).filter(item => item.review?.status === 'confirmed'), [places]);

  function saved(id, review) {
    setPlaces(current => current.map(item => item.id === id ? { ...item, review } : item));
    onChanged();
  }

  // Laid out as the Timeline page's "Places from documents" panel (components/workspace/vw.css).
  return <section className="vw-panel vw-places" aria-label="Places from documents">
    <div className="vw-panel__head" style={{ justifyContent: 'space-between' }}>
      <h2 className="vw-panel__title" style={{ fontSize: 16 }}>Places from documents</h2>
      {places && <span className="vw-mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{confirmed.length} mapped · {places.length} extracted</span>}
    </div>
    {error && <p role="alert" className="vw-error vw-pad">{error}</p>}
    {!places && !error && <p role="status" className="vw-empty">Loading place evidence…</p>}
    {confirmed.length > 0 && <div className="document-places"><Suspense fallback={<p role="status" className="vw-empty">Loading map…</p>}>
      <PlaceMap entries={confirmed} onSource={onSource} darkMode={darkMode} />
    </Suspense></div>}
    {places && !confirmed.length && <div className="vw-board" style={{ height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--signal-text)' }}>
      <span style={{ width: 64, height: 64, borderRadius: 9999, border: '1.5px dashed var(--signal)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
      </span>
    </div>}
    <div className="vw-pad">
      <p className="vw-sub">Review place names found in FIRs, court documents, and pasted text. Map markers keep the source’s wording and level of precision.</p>
      {places?.length === 0 && onUpload && <button type="button" className="vw-btn" onClick={onUpload}>Upload a document with a place mention</button>}
    </div>
    {places?.length > 0 && <div className="vw-scroll vw-places-list document-places">
      {places.slice(0, limit).map(item => <PlaceReview key={item.id} item={item} path={path} api={api} people={people}
        onSave={saved} onSource={onSource} onTimeline={onTimeline} />)}
      {places.length > limit && <Button variant="outline" size="sm" onClick={() => setLimit(limit + 15)}>Show more places</Button>}
    </div>}
    {children}
  </section>;
}
