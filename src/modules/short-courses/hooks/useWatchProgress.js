import { useCallback, useEffect, useRef, useState } from 'react'
import { getLectureWatchPercent, saveWatchProgress, markLectureComplete } from '../services/progressService'
import { shouldSaveProgress, isWatchComplete } from '../lib/watchMilestones'

/**
 * Tracks how much of a lecture video the student has watched.
 *
 * Call `report(percent)` as often as you like (every few seconds from the
 * player); it only writes to the database when the student passes 25/50/75%,
 * and marks the lecture complete once at 90%.
 *
 * @param {{ courseId?: string, lectureId?: string, studentId?: string|null, onComplete?: () => void }} params
 * @returns {{ watchPercent: number, completed: boolean, report: (pct: number) => Promise<void> }}
 */
export function useWatchProgress({ courseId, lectureId, studentId, onComplete }) {
  const [watchPercent, setWatchPercent] = useState(0)
  const [completed, setCompleted] = useState(false)
  const savedRef = useRef(0)
  const completedRef = useRef(false)
  const writingRef = useRef(false)
  const canTrack = Boolean(courseId && lectureId && studentId)
  const argsRef = useRef({ courseId, lectureId, studentId, onComplete, canTrack })

  useEffect(() => {
    argsRef.current = { courseId, lectureId, studentId, onComplete, canTrack }
  })

  useEffect(() => {
    savedRef.current = 0
    completedRef.current = false
    setWatchPercent(0)
    setCompleted(false)
    if (!canTrack) return undefined

    let cancelled = false
    getLectureWatchPercent(lectureId, studentId)
      .then(({ watchPercent: saved, isCompleted }) => {
        if (cancelled) return
        savedRef.current = Math.max(savedRef.current, saved)
        setWatchPercent((p) => Math.max(p, saved))
        if (isCompleted) {
          completedRef.current = true
          setCompleted(true)
        }
      })
      .catch(() => {
        // Not fatal: the student just starts from 0% on screen.
      })
    return () => { cancelled = true }
  }, [canTrack, lectureId, studentId])

  const report = useCallback(async (pct) => {
    setWatchPercent((p) => Math.max(p, pct))
    const args = argsRef.current
    if (!args.canTrack || completedRef.current || writingRef.current) return

    writingRef.current = true
    try {
      if (isWatchComplete(pct)) {
        const res = await markLectureComplete(args.courseId, args.lectureId, args.studentId)
        if (!res.ok) return
        completedRef.current = true
        setCompleted(true)
        args.onComplete?.()
        return
      }

      if (!shouldSaveProgress(savedRef.current, pct)) return
      const res = await saveWatchProgress(args.courseId, args.lectureId, args.studentId, pct)
      if (res.ok) savedRef.current = pct
    } catch {
      // Network error: the next report() retries the same milestone.
    } finally {
      writingRef.current = false
    }
  }, [])

  return { watchPercent, completed, report }
}
