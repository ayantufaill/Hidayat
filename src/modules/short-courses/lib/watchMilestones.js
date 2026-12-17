// When to write a student's video progress to the database.
//
// Saving every few seconds means one write per student every few seconds,
// which is the biggest source of database writes when many students watch at
// once. We save only when the student first passes 25%, 50% or 75%, and mark
// the lecture complete at 90%: at most four writes per lecture.

export const WATCH_MILESTONES = Object.freeze([25, 50, 75])
export const COMPLETE_AT = 90

/**
 * @param {number} currentSeconds
 * @param {number} durationSeconds
 * @returns {number} whole percent, 0..100
 */
export function toWatchPercent(currentSeconds, durationSeconds) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0
  const pct = Math.round((currentSeconds / durationSeconds) * 100)
  return Math.min(100, Math.max(0, pct))
}

/**
 * True when `pct` passes a milestone that `lastSavedPct` had not reached.
 * @param {number} lastSavedPct highest percent already saved
 * @param {number} pct current percent
 * @returns {boolean}
 */
export function shouldSaveProgress(lastSavedPct, pct) {
  return WATCH_MILESTONES.some((m) => lastSavedPct < m && pct >= m)
}

/** @param {number} pct */
export function isWatchComplete(pct) {
  return pct >= COMPLETE_AT
}
