import React from 'react';

/* Workspace mark from the approved handoff: three linked case nodes. */
export default function CaseMark({ size = 26 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="ws-mark">
      <path d="M14 5L5 22M14 5l9 17M5 22h18" fill="none" stroke="var(--lab-signal)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="14" cy="5" r="3.6" fill="var(--lab-cta)" />
      <circle cx="5" cy="22" r="3.2" fill="var(--lab-signal)" />
      <circle cx="23" cy="22" r="3.2" fill="var(--lab-cta)" />
    </svg>
  );
}
