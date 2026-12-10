// Import records: paste case text (POST /api/import/raw-text) or upload a file (the existing
// upload form, passed in unchanged as `uploadPanel`). Recent imports come from GET /api/quality.
import React, { useState } from 'react';
import { Icon, fmtDay, fmtTime12 } from './shared';
import { IntakeIcon } from '../RecordIntakeModes';

const MAX = 50000;

export default function ImportPage({ caseId, examples, exampleId, onPickExample, docTypes, docType, setDocType,
  title, setTitle, text, setText, synthetic, onExtract, busy, extracting, pasteError, stage, uploadPanel, recentImports, onOpenQuality }) {
  const [mode, setMode] = useState('paste');
  const canGo = !busy && text.trim().length >= 10 && title.trim().length > 0;
  const step = stage === 'done' ? 3 : extracting ? 2 : 1;
  const tabs = [['paste', 'Paste text', 'text'], ['upload', 'Upload file', 'upload']];

  const onTabKey = (event, index) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : (index + 1) % 2;
    setMode(tabs[next][0]);
    event.currentTarget.parentElement.children[next].focus();
  };

  return (
    <div className="vw">
      <ol className="vw-panel vw-steps" aria-label="Import steps">
        {['Add source', 'Extract mentions', 'Review in Quality'].map((t, i) => (
          <li key={t} className={`vw-step${i + 1 < step ? ' vw-step--done' : ''}`} aria-current={i + 1 === step ? 'step' : undefined}>
            <span className="vw-step__n">{i + 1 < step ? <Icon.Check /> : i + 1}</span><span>{t}</span>{i < 2 && <span className="vw-step__ln" aria-hidden="true" />}
          </li>
        ))}
      </ol>

      <div className="vw-body">
        <section className="vw-panel vw-col-main" aria-label="Add source">
          <div className="vw-panel__head" style={{ justifyContent: 'space-between' }}>
            <div className="vw-seg" role="tablist" aria-label="Import method" style={{ padding: 4 }}>
              {tabs.map(([id, label, icon], index) => (
                <button key={id} type="button" role="tab" id={`imp-tab-${id}`} aria-controls={`imp-panel-${id}`} className="vw-seg__btn"
                  aria-selected={mode === id} tabIndex={mode === id ? 0 : -1} style={{ minHeight: 40, padding: '0 18px' }}
                  onClick={() => setMode(id)} onKeyDown={e => onTabKey(e, index)}>
                  <IntakeIcon type={icon} />{label}
                </button>
              ))}
            </div>
            <span className="vw-muted">Active case <span className="vw-mono" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{caseId || 'No case selected'}</span></span>
          </div>

          <div id="imp-panel-paste" role="tabpanel" aria-labelledby="imp-tab-paste" hidden={mode !== 'paste'}>
            <div className="vw-pad" style={{ gap: 18 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span className="vw-muted" style={{ marginRight: 4 }}>Try an example</span>
                {examples.map(ex => (
                  <button key={ex.id} type="button" className="vw-chip" aria-pressed={exampleId === ex.id} onClick={() => onPickExample(ex)}>{ex.label}</button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label htmlFor="imp-type" className="vw-label">Document type</label>
                  <select id="imp-type" className="vw-select" value={docType} onChange={e => setDocType(e.target.value)}>
                    {docTypes.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label htmlFor="imp-title" className="vw-label">Source title</label>
                  <input id="imp-title" className="vw-input vw-mono" value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                  <label htmlFor="import-case-text" className="vw-label">Case text</label>
                  <span className="vw-mono vw-muted" style={{ fontSize: 11 }} aria-live="polite">{text.length.toLocaleString('en-IN')} / {MAX.toLocaleString('en-IN')} characters</span>
                </div>
                <textarea id="import-case-text" className="vw-textarea" value={text} maxLength={MAX} onChange={e => setText(e.target.value)}
                  placeholder="Paste 10–50,000 characters from an English FIR, Indian court judgment, or case notes…" />
                <div className={`vw-meter${text.length >= MAX ? ' vw-meter--full' : ''}`}><span style={{ width: `${(text.length / MAX) * 100}%` }} /></div>
                {synthetic && <span className="vw-muted">This example and any edits to it are saved as fictional data. Clear the text before starting a new entry.</span>}
              </div>
            </div>
            <div className="vw-panel__foot">
              <span className="vw-muted" style={{ marginRight: 'auto', flex: '1 1 240px' }}>Extracted mentions are listed in Quality, each linked to its source text.</span>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <button type="button" className="vw-btn vw-btn--primary" disabled={!canGo} onClick={onExtract}>
                  {extracting ? 'Extracting…' : 'Extract mentions →'}
                </button>
                {pasteError && <p role="alert" className="vw-error">{pasteError}</p>}
              </div>
            </div>
          </div>

          <div id="imp-panel-upload" role="tabpanel" aria-labelledby="imp-tab-upload" hidden={mode !== 'upload'} className="vw-import-upload">
            {uploadPanel}
          </div>
        </section>

        <div className="vw-col-side">
          <section className="vw-panel vw-pad" aria-label="What gets extracted">
            <span className="vw-eb vw-eb--signal">What gets extracted from pasted text</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <div className="vw-ent" style={{ background: 'var(--signal-soft)', color: 'var(--signal-text)' }}><i style={{ borderRadius: 9999, background: 'var(--signal)' }} />People</div>
              <div className="vw-ent" style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}><i style={{ borderRadius: 2, background: 'var(--sky)' }} />Organisations</div>
              <div className="vw-ent" style={{ background: 'var(--pink-soft)', color: 'var(--pink)' }}><i style={{ borderRadius: 9999, background: 'var(--pink)' }} />Places</div>
              <div className="vw-ent" style={{ background: 'var(--link-soft)', color: 'var(--link)' }}><i style={{ transform: 'rotate(45deg)', background: 'var(--link)' }} />Amounts &amp; dates</div>
            </div>
            <p className="vw-muted" style={{ lineHeight: 1.55 }}>
              Named mentions found by the language model, plus a source excerpt. Each keeps the exact text span it came from.
              Nothing is linked automatically.
            </p>
          </section>

          <section className="vw-panel" aria-label="Recent imports">
            <div className="vw-panel__head" style={{ justifyContent: 'space-between' }}>
              <h2 className="vw-panel__title" style={{ fontSize: 16 }}>Recent imports</h2>
              <button type="button" className="vw-btn vw-btn--sm" onClick={onOpenQuality}>Open Quality →</button>
            </div>
            {recentImports.length === 0 && <p className="vw-empty">No imports for this case yet.</p>}
            {recentImports.slice(0, 5).map(r => (
              <div key={r.id} className="vw-imp">
                <span className="vw-mono" style={{ fontSize: 13, fontWeight: 500, overflowWrap: 'anywhere' }}>{r.name}</span>
                <span className={`vw-ok${r.quarantined ? ' vw-warn' : ''}`} style={{ padding: 0, background: 'none', fontSize: 11 }}><Icon.Check />{r.accepted}/{r.records} accepted</span>
                <span className="vw-muted" style={{ fontSize: 11 }}>{fmtDay(r.at)}, {fmtTime12(r.at)}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
