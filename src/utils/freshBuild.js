// Keeps an open tab working across deploys (Aditya, 17 Dec 2026: "sometimes
// the website gets stuck on a white screen").
//
// Each deploy replaces the page files on gh-pages, so a tab opened before
// the deploy asks for page files that no longer exist the first time it
// opens a page it has not visited yet. Without help that is a white screen.
// Here:
// - a page file that fails to load reloads the tab once, which fetches the
//   new build (never twice in a row, so a real outage can't loop);
// - the web build checks /version.json now and then; when a new build is
//   out, the next page change reloads quietly instead of breaking later.
import { lazy } from 'react';
import { Capacitor } from '@capacitor/core';

const KEY = 'kap_reloaded_at';
const GAP_MS = 30 * 1000;

const isChunkError = (err) => {
    const msg = String(err?.message || err || '');
    return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk|Loading CSS chunk/i.test(msg);
};

/** Reload once to pick up the new build. False when we already did just now. */
export const reloadOnce = () => {
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* storage blocked */ }
    if (Date.now() - last < GAP_MS) return false;
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ }
    window.location.reload();
    return true;
};

export { isChunkError };

/** React.lazy that survives a deploy: a missing page file reloads the tab once. */
export const lazyPage = (load) => lazy(() => load().catch((err) => {
    if (isChunkError(err) && reloadOnce()) return new Promise(() => {}); // page is reloading
    throw err;
}));

// Build stamp baked in by vite.config.js (same value as /version.json).
// eslint-disable-next-line no-undef
const BUILD = typeof __KAP_BUILD__ === 'string' ? __KAP_BUILD__ : 'dev';

let newBuildOut = false;
let lastCheck = 0;

const checkVersion = async () => {
    if (newBuildOut || Date.now() - lastCheck < 60 * 1000) return;
    lastCheck = Date.now();
    try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const { build } = await res.json();
        if (build && build !== BUILD) newBuildOut = true;
    } catch { /* offline: try again later */ }
};

/** Call once at start-up. */
export const startFreshBuild = () => {
    // Vite's own signal that a page file could not be loaded.
    window.addEventListener('vite:preloadError', (event) => {
        if (reloadOnce()) event.preventDefault();
    });

    // The Android app carries its files inside it, so there is nothing to check.
    if (Capacitor.isNativePlatform() || BUILD === 'dev') return;

    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
    setInterval(checkVersion, 10 * 60 * 1000);
    checkVersion();

    // A new build is out: load it on the next page change, when nothing is
    // half-typed on screen.
    window.addEventListener('hashchange', () => {
        if (newBuildOut) reloadOnce();
    });
};
