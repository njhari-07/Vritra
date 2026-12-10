import { useCallback, useSyncExternalStore } from 'react';

/* Case palette (approved handoff), one place for both themes.
   CSS reads the same values as --lab-* variables (see index.css); canvases and three.js,
   which can't read CSS variables cheaply every frame, read them from here.
   Meanings stay fixed across the app: accent (amber) = actions, links, selection, people;
   cta = amber button fill; account (blue) = accounts; signal (teal) = metrics, verified, phones;
   violet = places and review; rose = money loops and destructive actions only. */
export const PALETTE = {
  dark: {
    bg: '#0A1210', surface: '#0E1915', raised: '#12201B', subtle: '#15241F',
    line: '#1D2F29', line2: '#2A423A',
    ink: '#E8EFEA', ink2: '#B7C5BE', ink3: '#8B9C94', ink4: '#73857D',
    accent: '#F2B544', cta: '#F2B544', onCta: '#1A1206',
    account: '#7CC4FF', signal: '#34D3A0', violet: '#B39CFF', rose: '#FB7185',
    accentSoft: '#FFD98A', roseSoft: '#FFE1E6'
  },
  light: {
    bg: '#F3F0E6', surface: '#FBFAF5', raised: '#FFFFFF', subtle: '#ECEADF',
    line: '#DCD8CA', line2: '#C4BFAE',
    ink: '#191C19', ink2: '#444A44', ink3: '#5E645C', ink4: '#6C7169',
    accent: '#8A5A06', cta: '#F2B544', onCta: '#1A1206',
    account: '#2F6DB5', signal: '#0E6B53', violet: '#6D4BD1', rose: '#BE123C',
    accentSoft: '#6B4504', roseSoft: '#9F1239'
  }
};

const KEY = 'maha_theme';
const listeners = new Set();

function read() {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' ? 'light' : 'dark'; // dark is the default
  } catch {
    return 'dark';
  }
}

let current = typeof window === 'undefined' ? 'dark' : read();

// html and body both carry the class: style.css declares the dark tokens on body.dark-theme,
// and Tailwind's dark: variant and the --lab-* tokens follow html.
function apply(theme) {
  if (typeof document === 'undefined') return;
  const dark = theme === 'dark';
  document.documentElement.classList.toggle('dark-theme', dark);
  document.body?.classList.toggle('dark-theme', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PALETTE[theme].bg);
}

export function setTheme(theme) {
  current = theme === 'light' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, current); } catch { /* storage blocked: still switch for this visit */ }
  apply(current);
  listeners.forEach(fn => fn());
}

if (typeof window !== 'undefined') {
  apply(current);
  // Another tab changed the theme.
  window.addEventListener('storage', e => {
    if (e.key === KEY) { current = read(); apply(current); listeners.forEach(fn => fn()); }
  });
}

const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => current;

/** The saved theme, shared by every page: { theme, dark, palette, toggle, setTheme } */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, snapshot, snapshot);
  const toggle = useCallback(() => setTheme(current === 'dark' ? 'light' : 'dark'), []);
  return { theme, dark: theme === 'dark', palette: PALETTE[theme], toggle, setTheme };
}
