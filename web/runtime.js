// Runs inside every scene. Turns "show time t" into one exact picture.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
  const ease = {
    linear: p => p,
    in: p => p * p * p,
    out: p => 1 - (1 - p) ** 3,
    inOut: p => p < .5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2,
    outExpo: p => p >= 1 ? 1 : 1 - 2 ** (-10 * p),
    inOutExpo: p => p <= 0 ? 0 : p >= 1 ? 1 : p < .5 ? 2 ** (20 * p - 10) / 2 : (2 - 2 ** (-20 * p + 10)) / 2,
    back: p => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2,
    elastic: p => p <= 0 ? 0 : p >= 1 ? 1 : 2 ** (-10 * p) * Math.sin((p * 10 - .75) * 2 * Math.PI / 3) + 1,
  }
  const q = new URLSearchParams(location.search)
  window.E = {
    clamp, ease, W: +q.get('w'), H: +q.get('h'),
    lerp: (a, b, p) => a + (b - a) * p,
    prog: (t, a, b, e = ease.linear) => e(clamp((t - a) / (b - a))),
    rand: s => { let x = Math.imul((s * 1000 | 0) + 0x6d2b79f5, 0x45d9f3b); x = Math.imul(x ^ x >>> 15, 0x2c1b3c6d); x ^= x >>> 13; return (x >>> 0) / 4294967296 },
  }
  const post = m => parent.postMessage({ eksena: true, ...m }, '*')
  const fail = e => post({ type: 'error', message: String(e?.message || e) })
  // Browser extensions (crypto wallets, for example) also run in here. Their errors are not the scene's.
  const foreign = s => /\b[a-z-]*extension:\/\//.test(s || '')
  addEventListener('error', e => { if (!foreign(e.filename) && !foreign(e.error?.stack) && !foreign(e.target?.src || e.target?.href)) fail(e.message || 'A file did not load') }, true)
  addEventListener('unhandledrejection', e => {
    const stack = String(e.reason?.stack || '')
    if (foreign(stack) || /\n\s+at |@/.test(stack) && !stack.includes(location.host)) return
    fail(e.reason)
  })
  const loaded = new Promise(r => addEventListener('load', r))
  const ready = loaded.then(async () => {
    await Promise.all([document.fonts.load('800 20px Inter', 'Aa'), document.fonts.load('800 20px Inter', '₱'), document.fonts.ready, window.ready])
    if (typeof window.frame !== 'function' && !document.getAnimations().length) fail('The scene does not define window.frame(t).')
  }).catch(fail).then(() => post({ type: 'ready' }))
  addEventListener('message', async e => {
    if (e.source !== parent || e.data?.type !== 'seek') return
    await ready
    const { t, n } = e.data
    try {
      for (const a of document.getAnimations()) { a.pause(); a.currentTime = t * 1000 }
      await window.frame?.(t)
    } catch (err) { fail(err) }
    post({ type: 'done', n })
  })
})()
