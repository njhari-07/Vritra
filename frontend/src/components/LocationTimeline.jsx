import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { caseTimeInput, caseTimeWithOffset, formatCaseTime } from '../case-time';
import './location-timeline.css';

const startOfCaseDay = value => Date.parse(caseTimeWithOffset(`${value.slice(0, 10)}T00:00:00`));
const dayLabel = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: 'UTC' });

function eventDay(value, basis) {
  if (basis === 'date_only') return value.slice(0, 10);
  return Number.isFinite(Date.parse(value)) ? caseTimeInput(Date.parse(value)).slice(0, 10) : '';
}

function eventClock(value, basis, day) {
  if (basis === 'date_only') return value.slice(0, 10);
  const time = Date.parse(value);
  if (!Number.isFinite(time) || eventDay(value, basis) !== day) return formatCaseTime(value, basis);
  return `${caseTimeInput(time).slice(11)} IST`;
}

function eventOverlaps(event, start, end) {
  const last = event.end_time || event.event_time;
  if (event.time_basis === 'date_only') {
    return startOfCaseDay(event.event_time) <= end && startOfCaseDay(last) + 86_400_000 > start;
  }
  return Date.parse(event.event_time) <= end && Date.parse(last) >= start;
}

export default function LocationTimeline({ events, caseId, onEvent, onEvidence, children }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const start = from ? Date.parse(caseTimeWithOffset(from)) : -Infinity;
  const end = to ? Date.parse(caseTimeWithOffset(to)) : Infinity;
  const reversed = start > end;
  const timeline = reversed ? [] : from || to ? events.filter(event => eventOverlaps(event, start, end)) : events;
  const eventsByDay = new Map();
  for (const event of timeline) {
    const day = eventDay(event.event_time, event.time_basis);
    if (!eventsByDay.has(day)) eventsByDay.set(day, []);
    eventsByDay.get(day).push(event);
  }

  const tools = <>
      <div className="location-controls" role="group" aria-label="Filter recorded events">
        <label>From (IST)<input type="datetime-local" step="1" value={from} onChange={event => setFrom(event.target.value)} /></label>
        <label>Through (IST)<input type="datetime-local" step="1" value={to} onChange={event => setTo(event.target.value)} /></label>
        <Button size="sm" variant="outline" disabled={!from && !to} onClick={() => { setFrom(''); setTo(''); }}>Clear date filters</Button>
      </div>
      {reversed && <p role="alert" className="error">Choose an end time at or after the start time.</p>}
  </>;
  const openEvent = event => {
    setSelected(event.id);
    if (event.kind && event.evidence_ids?.length) onEvidence(event.evidence_ids[0], event.label);
    else onEvent(event);
  };
  const focusEvidence = id => {
    setFrom('');
    setTo('');
    setFocusRequest({ evidenceId: id });
  };
  if (children) return children({ tools, timeline, openEvent, focusRequest, focusEvidence, filtered: Boolean(from || to) });

  return <div className="location-timeline">
    <section className="panel" id="recorded-event-list" aria-label="Recorded events">
      <div className="panel-head"><h2>Recorded events ({caseId})</h2></div>
      {tools}
      {[...eventsByDay].sort(([a], [b]) => (a || '9999').localeCompare(b || '9999')).map(([day, daily]) => (
        <section className="recorded-event-day" key={day}>
          <h3>{day ? dayLabel.format(new Date(`${day}T12:00:00Z`)) : 'Date unclear'}</h3>
          <ol>
            {[...daily].sort((a, b) => Number(a.time_basis === 'date_only') - Number(b.time_basis === 'date_only')).map(event => (
              <li className="lead recorded-event" key={event.id} data-selected={selected === event.id}>
                <div className="recorded-event-time">
                  {event.time_basis === 'date_only' && !event.end_time ? 'Date only' :
                    <time dateTime={event.event_time}>{eventClock(event.event_time, event.time_basis, day)}</time>}
                  {event.end_time && <span>Through <time dateTime={event.end_time}>{eventClock(event.end_time, event.time_basis, day)}</time></span>}
                </div>
                <div>
                  <strong>{event.label}</strong>
                  {event.end_time && <small className="location-range">{event.time_basis === 'date_only' ? 'Reported date range' : 'Reported time range'}</small>}
                </div>
                <button className="quiet" onClick={() => openEvent(event)}>View source</button>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {!reversed && !timeline.length && <p className="empty">No dated events in this view.</p>}
    </section>
  </div>;
}
