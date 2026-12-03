import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme } from '../theme';

/* Icon button that switches light/dark; the choice is shared by every page. */
export default function ThemeToggle({ className }) {
  const { dark, toggle } = useTheme();
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label}
      className={cn('tw:inline-grid tw:size-9 tw:min-h-0 tw:shrink-0 tw:cursor-pointer tw:place-items-center tw:rounded-[10px] tw:border tw:border-line tw:bg-surface/70 tw:p-0 tw:text-ink-2 tw:shadow-none tw:transition-colors tw:hover:transform-none tw:hover:border-blue tw:hover:text-ink', className)}>
      {dark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
    </button>
  );
}
