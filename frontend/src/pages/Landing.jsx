import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { clerkEnabled } from '../auth';
import BrandMark from '../components/BrandMark';
import GraphStory from '../components/landing/GraphStory';
import { ILLUSTRATION, RECORDS } from '../components/landing/illustration';
import { cn } from '../lib/utils';
import ThemeToggle from '../components/ThemeToggle';

const HeroScene = lazy(() => import('../components/three/HeroScene'));

/* Shared class lists (Tailwind, prefixed `tw:`). Colours follow the case palette (index.css)
   and switch with the light/dark theme. Class names keep their old short names:
   gold and blue = amber accent (people, links, focus), cta = amber button, account = blue,
   coral = rose (money loops only), teal = signal (phones/verified), violet = places/needs review. */
// Legacy CSS styles every <button>/<a>; these classes override what matters.
const BTN = 'tw:inline-flex tw:min-h-11 tw:items-center tw:justify-center tw:gap-2 tw:rounded-[10px] tw:border tw:border-transparent tw:px-5 tw:py-0 tw:text-[15px] tw:font-semibold tw:no-underline tw:transition-[translate,box-shadow,background-color,border-color] tw:duration-200 tw:hover:-translate-y-0.5';
const BTN_PRIMARY = 'tw:bg-cta tw:text-on-cta tw:shadow-[0_10px_30px_-12px_rgb(242_181_68/70%)] tw:hover:brightness-105 tw:hover:shadow-[0_16px_38px_-12px_rgb(242_181_68/85%)] tw:motion-reduce:hover:translate-y-0';
const BTN_GHOST = 'tw:border-line tw:bg-surface/70 tw:text-ink tw:hover:border-blue';
const EYEBROW = 'tw:m-0 tw:mb-[18px] tw:inline-flex tw:items-center tw:gap-2.5 tw:font-mono tw:text-xs tw:tracking-[0.12em] tw:text-gold tw:uppercase';
const H2 = 'tw:m-0 tw:font-display tw:font-bold tw:tracking-[-0.03em] tw:text-balance';
const CHIP = 'tw:rounded-full tw:border tw:border-line tw:px-2.5 tw:py-1 tw:text-xs tw:text-ink-3';
const TAG = {
  person: 'tw:text-blue tw:border-blue/45 tw:bg-blue/10',
  account: 'tw:text-account tw:border-account/45 tw:bg-account/10',
  place: 'tw:text-violet tw:border-violet/45 tw:bg-violet/10',
  phone: 'tw:text-teal tw:border-teal/45 tw:bg-teal/10'
};
const Tag = ({ t, children }) => <span className={cn('tw:rounded-md tw:border tw:px-1.5 tw:py-0.5 tw:whitespace-nowrap', TAG[t])}>{children}</span>;

// Entity colour key: the same meanings are used in the 3D scenes and the workspace graph.
const KEY = [
  ['Person', 'var(--lab-accent)'], ['Account', 'var(--lab-account)'], ['Phone', 'var(--lab-signal)'], ['Place', 'var(--lab-violet)'], ['Record group', 'var(--lab-ink)']
];

const LINK = 'color-mix(in srgb, var(--lab-accent) 55%, transparent)';

/* ---------- "How it works": five real pipeline stages, each with a worked example ---------- */
const STEPS = [
  {
    title: 'Import',
    demo: () => (
      <div className="tw:grid tw:grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] tw:gap-2.5 tw:max-sm:grid-cols-2 tw:max-sm:gap-2">
        {[
          RECORDS.transfers.label,
          RECORDS.notes.label,
          RECORDS.calls.label,
          RECORDS.history.label,
          RECORDS.statement.label,
        ].map(label => (
          <div key={label} className="tw:rounded-[10px] tw:border tw:border-line tw:p-3 tw:max-sm:p-2">
            <b className="tw:font-medium tw:text-ink">{label}</b>
          </div>
        ))}
      </div>
    )
  },
  {
    title: 'Extract',
    demo: () => (
      <p className="tw:m-0 tw:font-sans tw:text-[15px] tw:leading-[1.9] tw:text-ink-2">
        The case notes list <Tag t="person">{ILLUSTRATION.person.name}</Tag> as a witness.
        The transfer report lists <Tag t="account">{ILLUSTRATION.account.name}</Tag> as the sending account on 12 March.
      </p>
    )
  },
  {
    title: 'Resolve',
    demo: () => (
      <>
        <div className="tw:grid tw:grid-cols-[1fr_auto_1fr] tw:items-center tw:gap-3 tw:max-sm:grid-cols-1">
          <div className="tw:grid tw:gap-0.5 tw:rounded-[10px] tw:border tw:border-line tw:p-3"><b className="tw:font-medium tw:text-blue">{ILLUSTRATION.person.alias}</b><span>{ILLUSTRATION.person.aliasLocator}</span></div>
          <div className="tw:text-center tw:text-xs tw:text-violet">Matching initial and surname</div>
          <div className="tw:grid tw:gap-0.5 tw:rounded-[10px] tw:border tw:border-line tw:p-3"><b className="tw:font-medium tw:text-blue">{ILLUSTRATION.person.name}</b><span>{ILLUSTRATION.person.locator}</span></div>
        </div>
        <div className="tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <span className={cn(CHIP, 'tw:border-violet/50 tw:text-violet')}>Needs review</span>
        </div>
      </>
    )
  },
  {
    title: 'Connect',
    demo: () => (
      <svg className="tw:block tw:h-auto tw:max-h-60 tw:w-full tw:font-mono tw:text-[10px]" viewBox="0 0 520 230" role="img" aria-label="Example network with a money loop between three accounts and source records linked to an account">
        <g strokeWidth="1.5">
          <line style={{ stroke: LINK }} x1="70" y1="60" x2="190" y2="70" />
          <line style={{ stroke: LINK }} x1="70" y1="60" x2="80" y2="170" />
          <line style={{ stroke: LINK }} x1="190" y1="70" x2="300" y2="50" />
          <line style={{ stroke: 'var(--lab-line-2)' }} x1="80" y1="170" x2="190" y2="70" />
          <line style={{ stroke: 'var(--lab-accent)' }} strokeWidth="2" x1="360" y1="160" x2="440" y2="170" />
        </g>
        <path className="tw:animate-lp-dash" d="M300 50 L430 80 L360 160 Z" fill="none" style={{ stroke: 'var(--lab-rose)' }} strokeWidth="2.2" strokeDasharray="7 6" />
        <g style={{ fill: 'var(--lab-ink-3)' }}>
          <circle cx="70" cy="60" r="11" style={{ fill: 'var(--lab-accent)' }} /><text x="52" y="38">person</text>
          <circle cx="80" cy="170" r="8" style={{ fill: 'var(--lab-violet)' }} /><text x="60" y="198">place</text>
          <circle cx="190" cy="70" r="9" style={{ fill: 'var(--lab-signal)' }} /><text x="172" y="100">phone</text>
          <rect x="290" y="40" width="20" height="20" rx="4" style={{ fill: 'var(--lab-account)' }} />
          <rect x="420" y="70" width="20" height="20" rx="4" style={{ fill: 'var(--lab-account)' }} />
          <rect x="350" y="150" width="20" height="20" rx="4" style={{ fill: 'var(--lab-account)' }} />
          <text x="290" y="30">account</text>
          <polygon points="440,155 455,170 440,185 425,170" style={{ fill: 'var(--lab-ink)' }} />
          <text x="440" y="205" style={{ fill: 'var(--lab-ink)' }} textAnchor="middle">records</text>
          <text x="336" y="108" style={{ fill: 'var(--lab-rose)' }}>money loop</text>
        </g>
      </svg>
    )
  },
  {
    title: 'Review',
    demo: () => (
      <div className="tw:grid tw:gap-2.5">
        <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2">
          <b className="tw:font-sans tw:text-sm tw:font-semibold tw:text-ink">Check the first transfer in the loop</b>
          <span className={cn(CHIP, 'tw:border-teal/50 tw:text-teal')}>Example source</span>
        </div>
        <div className="tw:grid tw:gap-1 tw:rounded-r-lg tw:border-l-2 tw:border-gold tw:bg-gold/6 tw:px-3 tw:py-2.5">
          <span className="tw:text-xs tw:text-gold">{ILLUSTRATION.account.locator}</span>
          <q className="tw:font-sans tw:text-sm tw:text-ink-2">{ILLUSTRATION.account.excerpt}</q>
        </div>
      </div>
    )
  }
];

/* ---------- capabilities ---------- */
const ICONS = {
  source: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4" />,
  cases: <><circle cx="7" cy="7" r="3" /><circle cx="17" cy="7" r="3" /><circle cx="12" cy="17" r="3" /><path d="M9.5 8.5l1.5 6M14.5 8.5l-1.5 6" /></>,
  loop: <><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3" /><path d="M18 3v4h-4M6 21v-4h4" /></>,
  graph: <><circle cx="12" cy="12" r="2.5" /><circle cx="4" cy="6" r="2" /><circle cx="20" cy="6" r="2" /><circle cx="5" cy="19" r="2" /><circle cx="19" cy="18" r="2" /><path d="M6 7l4 3.5M18 7l-4 3.5M6.5 17.5l4-4M17.5 16.5l-4-3" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  log: <><path d="M5 4h14v16H5z" /><path d="M8 8h8M8 12h8M8 16h5" /></>
};
const FEATURES = [
  ['source', 'Evidence on every finding', 'Each displayed finding links to its supporting records.', 'The server checks every source reference against the case ledger before displaying a finding.'],
  ['cases', 'Evidence-linked connections', 'Explore how the selected case connects people, accounts, phones, and places.', 'Open a relationship to see the records supporting it.'],
  ['loop', 'Money that loops', 'Find transfers that return to where they started within five hops, in time order and the same currency.', 'Each step must be later than the one before it. The full path and its rows are shown.'],
  ['graph', 'Network structure', 'Centrality describes an entity’s position. Communities group entities based on the recorded relationships.', 'Review the underlying links to understand why an entity appears prominently.'],
  ['lock', 'Case-scoped access', 'Case access follows the grants on the investigator’s workspace token.', 'The server checks case permissions before returning records.'],
  ['log', 'Case activity history', 'Imports, reviews and identity decisions record who acted and when.', 'Open Audit to see case activity and filter by action or record ID.']
];

const RULES = [
  ['var(--lab-accent)', 'Findings link to evidence', 'Open the supporting records to check a finding.'],
  ['var(--lab-violet)', 'People review, the system suggests', 'Name matches and leads wait for a human decision.'],
  ['var(--lab-accent)', 'Recorded roles stay visible', 'Open the source to see how an individual is described in the record.']
];

function useReveal() {
  const root = useRef(null);
  useEffect(() => {
    const el = root.current;
    if (!el || !('IntersectionObserver' in window)) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.add('lp-js');
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    el.querySelectorAll('.tw\\:reveal').forEach(n => io.observe(n));
    return () => io.disconnect();
  }, []);
  return root;
}

// Staggered reveal delay for the n-th item in a group.
const stagger = i => ({ '--delay': `${(i % 3) * 90}ms` });

function Stepper() {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [inView, setInView] = useState(false);
  const track = useRef(null);
  const stage = useRef(null);
  const spacer = useRef(null);
  const STEP_MS = 7000;
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setInView(entry.intersectionRatio >= 0.25), { threshold: 0.25 });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!auto || !inView || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setTimeout(() => setActive(a => (a + 1) % STEPS.length), STEP_MS);
    return () => clearTimeout(t);
  }, [active, auto, inView]);
  useEffect(() => {
    let previous = 0;
    let frame = 0;
    const update = () => {
      frame = 0;
      const span = spacer.current?.offsetHeight;
      const stageElement = stage.current;
      const trackElement = track.current;
      if (!span || !stageElement || !trackElement) return;
      const top = parseFloat(getComputedStyle(stageElement).top);
      const travelled = Math.max(0, Math.min(span, top - trackElement.getBoundingClientRect().top));
      const next = Math.round(travelled / span * (STEPS.length - 1));
      if (next === previous) return;
      previous = next;
      setAuto(false);
      setActive(next);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  const pick = i => { setAuto(false); setActive(i); };
  const step = STEPS[active];
  const navigateTabs = event => {
    const directions = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: STEPS.length - 1 };
    if (!(event.key in directions)) return;
    event.preventDefault();
    const next = (directions[event.key] + STEPS.length) % STEPS.length;
    pick(next);
    event.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus();
  };
  return (
    <div ref={track} className="tw:[overflow-anchor:none]">
      <div ref={stage}
        className={cn('tw:grid tw:grid-cols-[minmax(0,340px)_minmax(0,1fr)] tw:items-start tw:gap-7 tw:max-[1000px]:grid-cols-1 tw:[@media(min-height:720px)]:sticky tw:top-20', auto && inView && 'autoplay')}
        style={{ '--dur': `${STEP_MS}ms` }}>
        <ol className="tw:m-0 tw:grid tw:list-none tw:gap-2 tw:p-0 tw:max-[1000px]:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] tw:max-sm:grid-cols-5 tw:max-sm:gap-1" role="tablist" aria-label="How VRITRA works" onKeyDown={navigateTabs} onFocus={() => setAuto(false)}>
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button type="button" role="tab" id={`step-tab-${i}`} aria-selected={i === active} aria-controls="step-panel" tabIndex={i === active ? 0 : -1} onClick={() => pick(i)}
                className="tw:group tw:relative tw:grid tw:min-h-0 tw:w-full tw:cursor-pointer tw:grid-cols-[36px_1fr] tw:items-center tw:gap-x-3.5 tw:gap-y-1 tw:rounded-xl tw:border tw:border-transparent tw:bg-transparent tw:px-4 tw:py-3.5 tw:text-left tw:text-base tw:leading-[1.6] tw:font-normal tw:text-ink-3 tw:transition-colors tw:hover:transform-none tw:hover:bg-surface/60 tw:hover:text-ink tw:hover:opacity-100 tw:aria-selected:border-gold/45 tw:aria-selected:bg-surface tw:aria-selected:text-gold tw:max-sm:grid-cols-1 tw:max-sm:justify-items-center tw:max-sm:px-0.5 tw:max-sm:py-2">
                <span className="tw:grid tw:size-9 tw:place-items-center tw:rounded-[10px] tw:border tw:border-line tw:font-mono tw:text-[13px] tw:text-ink-3 tw:transition-all tw:group-aria-selected:border-gold tw:group-aria-selected:bg-gold tw:group-aria-selected:text-night tw:max-sm:size-6 tw:max-sm:text-[10px]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <b className="tw:font-display tw:text-[17px] tw:tracking-[-0.01em] tw:max-sm:text-[11px]">{s.title}</b>
                <span className="tw:absolute tw:inset-x-4 tw:bottom-1.5 tw:hidden tw:h-0.5 tw:overflow-hidden tw:rounded-sm tw:in-[.autoplay]:group-aria-selected:block tw:max-sm:hidden!" aria-hidden="true">
                  <span key={active} className="tw:block tw:h-full tw:w-0 tw:bg-gold tw:in-[.autoplay]:lp-fill" />
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div key={active} id="step-panel" role="tabpanel" aria-labelledby={`step-tab-${active}`}
          className="tw:grid tw:min-w-0 tw:origin-[30%_30%] tw:animate-lp-spring tw:grid-rows-[auto_1fr] tw:gap-[18px] tw:rounded-[18px] tw:border tw:border-line tw:bg-surface tw:p-[clamp(16px,3vw,28px)] tw:sm:min-h-[360px]">
          <h3 className={cn(H2, 'tw:text-[clamp(22px,2.4vw,30px)] tw:text-gold')}>{step.title}</h3>
          <div className="tw:overflow-x-auto tw:rounded-xl tw:border tw:border-line tw:bg-night tw:p-[18px] tw:font-mono tw:text-[13px] tw:text-ink-2 tw:max-sm:p-3">

            {step.demo()}
          </div>
        </div>
      </div>
      <div ref={spacer} aria-hidden="true" className="tw:hidden tw:[@media(min-height:720px)]:block" style={{ height: (STEPS.length - 1) * 104 }} />
    </div>
  );
}

const SECTION = 'tw:mx-auto tw:max-w-[1240px] tw:pt-[clamp(72px,9vw,120px)] tw:px-[max(16px,4vw)]';
const SECTION_HEAD = 'tw:reveal tw:mb-10 tw:grid tw:max-w-[760px] tw:gap-3.5';

const STARS = Array.from({ length: 96 }, (_, index) => {
  const column = index % 12;
  const row = Math.floor(index / 12);
  return {
    left: `${(column + .12 + (index * 43 % 71) / 100) * 100 / 12}%`,
    top: `${(row + .12 + (index * 37 % 71) / 100) * 100 / 8}%`,
    '--star-size': `${index % 7 === 0 ? 5 : 2 + index % 3}px`,
    '--star-period': `${5 + (index * 13 % 73) / 10}s`,
    '--star-offset': `${-(index * 31 % 97) / 10}s`,
  };
});

function HeroPreview() {
  const graphAnchor = useRef(null);
  return (
    <figure className="tw:m-0 tw:grid tw:min-w-0 tw:gap-3">
      <div className="tw:absolute tw:inset-0 tw:z-0" aria-hidden="true"
        style={{ maskImage: 'linear-gradient(#000 82%, transparent)' }}>
        <Suspense fallback={null}><HeroScene anchor={graphAnchor} /></Suspense>
      </div>
      <div ref={graphAnchor} aria-hidden="true" className="tw:pointer-events-none tw:h-[clamp(260px,39vw,540px)]" />
      <ul aria-label="Graph legend" className="tw:relative tw:z-[1] tw:m-0 tw:flex tw:w-fit tw:list-none tw:flex-wrap tw:justify-self-end tw:gap-x-4 tw:gap-y-2 tw:rounded-full tw:border tw:border-line tw:bg-surface/75 tw:px-4 tw:py-2.5 tw:font-mono tw:text-xs tw:text-ink-2 tw:backdrop-blur-md tw:max-sm:justify-self-start">
        {KEY.map(([label, color]) => (
          <li key={label} className="tw:inline-flex tw:items-center tw:gap-1.5">
            <i className="tw:size-2 tw:rounded-full" style={{ background: color }} />{label}
          </li>
        ))}
        <li className="tw:inline-flex tw:items-center tw:gap-1.5"><i className="tw:h-0.5 tw:w-4 tw:lp-dash-key" />Money loop</li>
      </ul>
    </figure>
  );
}

export default function Landing() {
  const primary = clerkEnabled ? '/sign-in' : '/app';
  const primaryLabel = clerkEnabled ? 'Sign in' : 'Open workspace';
  const root = useReveal();
  return (
    <div ref={root}
      className="landing tw:relative tw:isolate tw:min-h-screen tw:overflow-x-clip tw:font-sans tw:text-base tw:leading-[1.6] tw:text-ink tw:lp-bg tw:[&>*]:relative tw:[&_a]:no-underline tw:[&_:focus-visible]:rounded-md tw:[&_:focus-visible]:outline-2 tw:[&_:focus-visible]:outline-offset-[3px] tw:[&_:focus-visible]:outline-blue">
      <div aria-hidden="true" className="tw:pointer-events-none tw:absolute! tw:inset-0 tw:lp-dotgrid" />
      <div aria-hidden="true" className="landing-starfield tw:pointer-events-none tw:fixed! tw:inset-0 tw:-z-10">
        {STARS.map((style, index) => <span key={index} style={style} />)}
      </div>

      <header className="tw:fixed! tw:inset-x-0 tw:top-0 tw:z-30 tw:m-0 tw:box-border tw:grid tw:h-16 tw:w-full tw:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] tw:items-center tw:gap-2 tw:border-0 tw:border-b tw:border-line/60 tw:bg-night/85 tw:px-[max(12px,4vw)] tw:py-0 tw:shadow-none tw:backdrop-blur-md tw:max-md:grid-cols-[minmax(0,1fr)_auto]">
        <Link to="/" className="tw:inline-flex tw:items-center tw:justify-self-start tw:gap-1.5 tw:font-display tw:text-lg tw:font-bold tw:tracking-[0.04em] tw:text-ink tw:max-sm:text-[15px]"><BrandMark size={24} />VRITRA</Link>
        <nav className="tw:flex tw:gap-6 tw:text-sm tw:text-ink-3 tw:max-md:hidden tw:[&_a]:text-inherit tw:[&_a]:transition-colors tw:[&_a:hover]:text-ink" aria-label="Sections">
          <a href="#how">How it works</a>
          <a href="#validation">Validation</a>
        </nav>
        <div className="tw:flex tw:items-center tw:justify-self-end tw:gap-2">
          <ThemeToggle />
          <a href="#story" className={cn(BTN, 'tw:min-h-9 tw:px-2 tw:text-sm tw:whitespace-nowrap tw:text-ink-2 tw:hover:text-ink tw:max-sm:px-1 tw:max-sm:text-xs')}>Watch demo</a>
          <Link to={primary} className={cn(BTN, BTN_PRIMARY, 'tw:min-h-9 tw:px-3 tw:text-sm tw:whitespace-nowrap tw:max-sm:px-2 tw:max-sm:text-xs')}>{primaryLabel}</Link>
        </div>
      </header>

      <section className="tw:relative tw:isolate tw:grid tw:min-h-[min(100vh,920px)] tw:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] tw:items-center tw:gap-6 tw:px-[max(16px,5vw)] tw:pt-[110px] tw:pb-14 tw:max-[1000px]:min-h-0 tw:max-[1000px]:grid-cols-1 tw:max-[1000px]:pt-24">
        <div className="tw:z-[2] tw:max-w-[600px]">
          <p className={EYEBROW}><span className="tw:size-2 tw:rounded-full tw:bg-teal tw:shadow-[0_0_12px_var(--lab-signal)] tw:animate-lp-pulse" /> Criminal-network analysis · evidence first</p>
          <h1 className={cn(H2, 'tw:mb-[22px] tw:text-[clamp(40px,5.6vw,76px)] tw:leading-[1.02]')}>
            Turn scattered case files into <em className="tw:text-gold tw:not-italic">one network</em> you can check.
          </h1>
          <p className="tw:m-0 tw:mb-[30px] tw:max-w-[540px] tw:text-[clamp(16px,1.45vw,19px)] tw:text-ink-2">
            Review the FIRs, bank statements, transfer reports, and call records you already have.
            Explore how the people, accounts, phones, and places connect, then open the record behind a finding.
          </p>
          <div className="tw:flex tw:flex-wrap tw:gap-3">
            <Link to={primary} className={cn(BTN, BTN_PRIMARY)}>{primaryLabel}</Link>
            <a href="#story" className={cn(BTN, BTN_GHOST)}>Watch demo</a>
          </div>
        </div>
        <HeroPreview />
      </section>

      <GraphStory />

      <section id="how" className={SECTION}>
        <div className={SECTION_HEAD}>
          <p className={cn(EYEBROW, 'tw:mb-0')}>How it works</p>
          <h2 className={cn(H2, 'tw:text-[clamp(30px,3.8vw,48px)] tw:leading-[1.08]')}>From a pile of records to leads you can verify</h2>
        </div>
        <div className="tw:reveal"><Stepper /></div>
      </section>

      <section id="finds" className={SECTION}>
        <div className={SECTION_HEAD}>
          <p className={cn(EYEBROW, 'tw:mb-0')}>What it finds</p>
          <h2 className={cn(H2, 'tw:text-[clamp(30px,3.8vw,48px)] tw:leading-[1.08]')}>Built for checking, not guessing</h2>
          <p className="tw:m-0 tw:max-w-[640px] tw:text-[17px] tw:text-ink-2">Hover or focus a card to see how each result is checked.</p>
        </div>
        <div className="tw:grid tw:auto-rows-fr tw:grid-cols-3 tw:gap-4 tw:max-[1000px]:grid-cols-2 tw:max-sm:grid-cols-1">
          {FEATURES.map(([icon, t, d, check], i) => (
            <article key={t} tabIndex={0} style={stagger(i)}
              className="tw:group tw:reveal tw:grid tw:min-h-[210px] tw:min-w-0 tw:content-start tw:gap-3 tw:rounded-2xl tw:border tw:border-line tw:bg-surface tw:p-6 tw:transition-[border-color,box-shadow] tw:duration-200 tw:hover:border-blue tw:hover:shadow-[0_0_0_1px_color-mix(in_srgb,var(--lab-accent)_25%,transparent)] tw:focus:border-blue tw:max-sm:min-h-[190px] tw:max-sm:p-5">
              <span className="tw:grid tw:size-11 tw:place-items-center tw:rounded-xl tw:border tw:border-line tw:bg-night tw:text-ink-3 tw:transition-colors tw:duration-300 tw:group-hover:border-gold/45 tw:group-hover:text-gold tw:group-focus:border-gold/45 tw:group-focus:text-gold">
                <svg viewBox="0 0 24 24" aria-hidden="true" className="tw:size-[22px] tw:fill-none tw:stroke-current tw:[stroke-linecap:round] tw:[stroke-linejoin:round] tw:[stroke-width:1.7]">{ICONS[icon]}</svg>
              </span>
              <h3 className={cn(H2, 'tw:text-[19px] tw:tracking-[-0.015em]')}>{t}</h3>
              <div className="tw:grid tw:items-start">
                <p className="tw:col-start-1 tw:row-start-1 tw:m-0 tw:text-[15px] tw:text-ink-2 tw:group-hover:invisible tw:group-focus:invisible">{d}</p>
                <p className="tw:invisible tw:col-start-1 tw:row-start-1 tw:m-0 tw:text-[15px] tw:text-ink-2 tw:group-hover:visible tw:group-focus:visible">
                  <span className="tw:font-medium tw:text-teal">How it’s checked </span>{check}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="validation" className={SECTION}>
        <div className={SECTION_HEAD}>
          <h2 className={cn(H2, 'tw:text-[clamp(30px,3.8vw,48px)] tw:leading-[1.08]')}>Project validation</h2>
        </div>
        <div className="tw:reveal tw:grid tw:gap-4 tw:sm:grid-cols-2">
          {[
            ['IBM HI-Small', '5,078,345', 'transfers profiled'],
            ['Elliptic', '203,769', 'Bitcoin transactions in the benchmark dataset'],
          ].map(([name, count, label]) => (
            <h3 key={name} className={cn(H2, 'tw:grid tw:content-start tw:gap-2 tw:rounded-[18px] tw:border tw:border-gold/45 tw:bg-surface tw:p-[clamp(18px,3vw,28px)] tw:text-xl')}>
              {name}
              <span className="tw:text-[15px] tw:font-medium tw:tracking-normal tw:text-ink-2">
                <strong className="tw:font-semibold tw:text-gold tw:tabular-nums">{count}</strong> {label}
              </span>
            </h3>
          ))}
        </div>
        <p className="tw:text-sm tw:text-ink-2">These counts describe the datasets. The benchmarks evaluate transaction models separately from live case analysis.</p>
      </section>

      <section id="principles" className={SECTION}>
        <div className="tw:grid tw:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] tw:items-start tw:gap-[clamp(24px,5vw,64px)] tw:max-[1000px]:grid-cols-1">
          <div className="tw:reveal">
            <p className={EYEBROW}>Principles</p>
            <h2 className={cn(H2, 'tw:text-[clamp(32px,4.4vw,56px)] tw:leading-[1.04]')}>Decision support, <em className="tw:text-gold tw:not-italic">never a verdict.</em></h2>
          </div>
          <ul className="tw:m-0 tw:grid tw:list-none tw:gap-3.5 tw:p-0">
            {RULES.map(([c, t, d], i) => (
              <li key={t} style={stagger(i)} className="tw:reveal tw:grid tw:grid-cols-[10px_1fr] tw:gap-3.5 tw:rounded-xl tw:border tw:border-line tw:bg-surface/55 tw:px-[18px] tw:py-4">
                <i className="tw:mt-[7px] tw:size-2.5 tw:rounded-full" style={{ background: c }} />
                <div><b className="tw:block tw:font-semibold">{t}</b><span className="tw:text-[15px] tw:text-ink-3">{d}</span></div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="tw:reveal tw:mx-[max(16px,4vw)] tw:mt-[clamp(72px,9vw,120px)] tw:flex tw:max-w-[1240px] tw:flex-wrap tw:items-center tw:justify-between tw:gap-6 tw:rounded-[22px] tw:border tw:border-line tw:p-[clamp(28px,5vw,56px)] tw:lp-final-bg tw:min-[1320px]:mx-auto">
        <div>
          <h2 className={cn(H2, 'tw:text-[clamp(26px,3vw,38px)]')}>Explore the workspace</h2>
          <p className="tw:m-0 tw:mt-2 tw:text-ink-2">Open a case to review its records, graph, and findings.</p>
        </div>
        <Link to={primary} className={cn(BTN, BTN_PRIMARY)}>{primaryLabel}</Link>
      </section>

      <footer className="tw:mt-[72px] tw:flex tw:flex-wrap tw:justify-between tw:gap-3 tw:border-t tw:border-line tw:px-[max(16px,4vw)] tw:py-[26px] tw:text-[13px] tw:text-ink-4">
        <span className="tw:inline-flex tw:items-center tw:gap-2"><BrandMark size={18} /> VRITRA evidence workspace</span>
        <span className="tw:inline-flex tw:items-center tw:gap-2 tw:font-mono">FastAPI · React · three.js · SQLite ledger · Neo4j</span>
      </footer>
    </div>
  );
}
