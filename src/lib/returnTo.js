// Where to send a user after they log in.
//
// A visitor can browse courses without an account; when they try to enrol or
// watch, we send them to /login?returnTo=<path>. The path is also remembered
// in localStorage because Google sign-in and email confirmation come back
// through /auth/callback, which loses the query string.

const STORAGE_KEY = 'hidayat_return_to'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAX_LENGTH = 500

/**
 * Accept only same-site paths, so returnTo cannot send users to another site.
 * @param {unknown} value
 * @returns {string|null}
 */
export function sanitizeReturnTo(value) {
  if (typeof value !== 'string') return null
  const path = value.trim()
  if (!path || path.length > MAX_LENGTH) return null
  if (!path.startsWith('/')) return null
  // "//evil.com" and "/\evil.com" are treated as other hosts by browsers.
  if (path.startsWith('//') || path.startsWith('/\\')) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) return null
  if (path.startsWith('/login') || path.startsWith('/auth/')) return null
  return path
}

/** @param {string} path */
export function rememberReturnTo(path) {
  const safe = sanitizeReturnTo(path)
  if (!safe) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ path: safe, at: Date.now() }))
  } catch {
    // Storage can be unavailable (private mode); the query string still works.
  }
}

/**
 * Read and clear the remembered path.
 * @returns {string|null}
 */
export function consumeReturnTo() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    localStorage.removeItem(STORAGE_KEY)
    if (!raw) return null
    const { path, at } = JSON.parse(raw)
    if (typeof at !== 'number' || Date.now() - at > MAX_AGE_MS) return null
    return sanitizeReturnTo(path)
  } catch {
    return null
  }
}

/**
 * Login URL that brings the user back to `path` afterwards.
 * @param {string} path
 */
export function loginUrlFor(path) {
  const safe = sanitizeReturnTo(path)
  return safe ? `/login?returnTo=${encodeURIComponent(safe)}` : '/login'
}
