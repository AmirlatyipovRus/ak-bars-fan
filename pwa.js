// The app works online even in browsers that do not support service workers.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'})
      .then(registration => registration.update().catch(() => {}))
      .catch(() => { /* Online-only fallback; do not claim offline availability. */ });
  });
}
