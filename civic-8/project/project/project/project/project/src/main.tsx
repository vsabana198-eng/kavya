import { Component, StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import OfficerConsole from '@/components/OfficerConsole';
import Insights from '@/components/Insights';
import './index.css';

// Last line of defence: a rendering error shows a friendly screen instead of a blank page.
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('[civicladder] render error:', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'Inter, system-ui, sans-serif', background: '#F7F6F2', color: '#14213D' }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Something went wrong</h1>
          <p style={{ opacity: 0.7, marginBottom: 8 }}>Sorry, the app hit an unexpected problem.</p>
          <p style={{ opacity: 0.7, marginBottom: 20 }}>Anything you saved offline is still safe on your phone and will send once you reload.</p>
          <button onClick={() => window.location.reload()} style={{ background: '#0F766E', color: '#fff', border: 0, borderRadius: 16, padding: '12px 24px', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>Reload</button>
        </div>
      </div>
    );
  }
}

const path = window.location.pathname;
const Page = path.startsWith('/officer') ? OfficerConsole : path.startsWith('/insights') ? Insights : App;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Page />
    </ErrorBoundary>
  </StrictMode>
);

// Service worker: production only, and the "New version, tap to refresh" banner fires
// only when an update replaces an ALREADY-CONTROLLED page (never on the first install).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const dispatchUpdate = () => window.dispatchEvent(new Event('civicladder:sw-update'));
  // Captured BEFORE registering: if the page started uncontrolled this is the first
  // install (no banner). A controller already here means an update is replacing it.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    if (reg.waiting && hadController) dispatchUpdate();
    reg.addEventListener('updatefound', () => {
      const next = reg.installing;
      if (!next) return;
      next.addEventListener('statechange', () => {
        if (next.state === 'activated' && hadController) dispatchUpdate();
      });
    });
  }).catch(() => { /* offline-first is an enhancement; the app works without it */ });
}
