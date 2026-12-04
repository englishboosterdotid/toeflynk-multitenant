/**
 * Register the production service worker.
 *
 * Disabled in dev on purpose: Vite's HMR assets change constantly and a
 * service worker would serve stale bundles. The dev server still serves the
 * manifest/icons, so layout work can be checked without caching interference.
 */
export function registerPwa() {
  // `MODE` is the reliable build-mode flag here: some runners leave NODE_ENV
  // unset, which makes Vite's `PROD` shortcut false even for a production build.
  if (import.meta.env.MODE !== 'production') return
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.warn('[pwa] service worker registration failed:', error)
    })
  })
}
