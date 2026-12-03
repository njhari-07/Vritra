import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth, UserButton } from '@clerk/react';

// Clerk is a front-door gate only: it decides who may open /app.
// Case access is still enforced by the VRITRA backend token inside the workspace.
export const CLERK_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '';
export const clerkEnabled = /^pk_(test|live)_/.test(CLERK_KEY);

// Clerk draws its own widgets, so it gets the palette as plain colours for the current theme.
export function clerkAppearance(p, dark) {
  return {
    variables: {
      // Case palette: amber for the primary action and focus, palette surfaces.
      colorPrimary: p.cta,
      colorPrimaryForeground: p.onCta,
      colorBackground: p.surface,
      colorForeground: p.ink,
      colorMutedForeground: p.ink3,
      colorInput: p.bg,
      colorInputForeground: p.ink,
      colorRing: p.accent,
      colorDanger: p.rose,
      colorSuccess: p.signal,
      borderRadius: '10px',
      fontFamily: 'Inter, system-ui, sans-serif'
    },
    elements: {
      card: { boxShadow: dark ? '0 30px 80px -20px rgba(0,0,0,.7)' : '0 30px 80px -24px rgba(15,23,42,.22)', border: `1px solid ${p.line}` },
      headerTitle: { fontFamily: "'Space Grotesk', Inter, sans-serif", letterSpacing: '-0.02em' },
      // Clerk's default social button text is dark; keep it readable on either card.
      socialButtonsBlockButton: { backgroundColor: p.bg, border: `1px solid ${p.line}`, color: p.ink },
      socialButtonsBlockButtonText: { color: p.ink, fontWeight: 500 },
      dividerLine: { backgroundColor: p.line },
      dividerText: { color: p.ink3 }
    }
  };
}

/** Full-screen loading state, shown while the session or a page chunk loads. */
export function Splash({ label = 'Checking your session…' }) {
  return (
    <div className="tw:flex tw:min-h-screen tw:items-center tw:justify-center tw:gap-3 tw:bg-night tw:font-sans tw:text-sm tw:text-ink-3" role="status">
      <span className="tw:size-[18px] tw:animate-spin tw:rounded-full tw:border-2 tw:border-gold/25 tw:border-t-gold tw:motion-reduce:animate-none" aria-hidden="true" />
      {label}
    </div>
  );
}

function ClerkGate({ children }) {
  const { isLoaded, isSignedIn } = useAuth();
  const location = useLocation();
  if (!isLoaded) return <Splash />;
  if (!isSignedIn) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return children;
}

// Without a key the app runs in an explicit, labelled dev mode instead of failing.
export function RequireAuth({ children }) {
  return clerkEnabled ? <ClerkGate>{children}</ClerkGate> : children;
}

export function UserSlot() {
  if (!clerkEnabled) return <span className="dev-auth-chip">Auth: dev mode (no Clerk key)</span>;
  return <UserButton showName />; // sign-out destination is set on ClerkProvider
}
