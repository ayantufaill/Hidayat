import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

vi.mock('../services/progressService', () => ({
  getLectureWatchPercent: vi.fn(),
  saveWatchProgress: vi.fn(),
  markLectureComplete: vi.fn(),
}))

import { getLectureWatchPercent, saveWatchProgress, markLectureComplete } from '../services/progressService'
import { useWatchProgress } from './useWatchProgress'

const ids = { courseId: 'c1', lectureId: 'l1', studentId: 's1' }

beforeEach(() => {
  vi.clearAllMocks()
  getLectureWatchPercent.mockResolvedValue({ watchPercent: 0, isCompleted: false })
  saveWatchProgress.mockResolvedValue({ ok: true })
  markLectureComplete.mockResolvedValue({ ok: true })
})

async function setup(props = ids) {
  const hook = renderHook((p) => useWatchProgress(p), { initialProps: props })
  await waitFor(() => expect(getLectureWatchPercent).toHaveBeenCalled())
  await act(async () => {})
  return hook
}

describe('useWatchProgress', () => {
  it('writes only when a milestone is crossed', async () => {
    const { result } = await setup()
    for (const pct of [5, 10, 20, 26, 30, 40, 49]) {
      await act(() => result.current.report(pct))
    }
    expect(saveWatchProgress).toHaveBeenCalledTimes(1)
    expect(saveWatchProgress).toHaveBeenCalledWith('c1', 'l1', 's1', 26)
    expect(result.current.watchPercent).toBe(49)
  })

  it('marks the lecture complete once at 90%', async () => {
    const onComplete = vi.fn()
    const { result } = await setup({ ...ids, onComplete })
    await act(() => result.current.report(91))
    await act(() => result.current.report(95))
    await act(() => result.current.report(100))
    expect(markLectureComplete).toHaveBeenCalledTimes(1)
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(result.current.completed).toBe(true)
  })

  it('writes nothing for a lecture that is already complete', async () => {
    getLectureWatchPercent.mockResolvedValue({ watchPercent: 100, isCompleted: true })
    const { result } = await setup()
    await waitFor(() => expect(result.current.completed).toBe(true))
    await act(() => result.current.report(50))
    await act(() => result.current.report(95))
    expect(saveWatchProgress).not.toHaveBeenCalled()
    expect(markLectureComplete).not.toHaveBeenCalled()
  })

  it('starts from the saved percent', async () => {
    getLectureWatchPercent.mockResolvedValue({ watchPercent: 60, isCompleted: false })
    const { result } = await setup()
    await waitFor(() => expect(result.current.watchPercent).toBe(60))
    await act(() => result.current.report(70))
    expect(saveWatchProgress).not.toHaveBeenCalled()
    await act(() => result.current.report(76))
    expect(saveWatchProgress).toHaveBeenCalledTimes(1)
  })

  it('retries a milestone when the save fails', async () => {
    saveWatchProgress.mockResolvedValueOnce({ ok: false, error: 'offline' })
    const { result } = await setup()
    await act(() => result.current.report(30))
    await act(() => result.current.report(31))
    expect(saveWatchProgress).toHaveBeenCalledTimes(2)
  })

  it('retries completion when it fails', async () => {
    markLectureComplete.mockResolvedValueOnce({ ok: false, error: 'offline' })
    const { result } = await setup()
    await act(() => result.current.report(92))
    expect(result.current.completed).toBe(false)
    await act(() => result.current.report(93))
    expect(markLectureComplete).toHaveBeenCalledTimes(2)
    expect(result.current.completed).toBe(true)
  })

  it('does not save anything without a student', async () => {
    const { result } = renderHook(() => useWatchProgress({ courseId: 'c1', lectureId: 'l1', studentId: null }))
    await act(() => result.current.report(95))
    expect(getLectureWatchPercent).not.toHaveBeenCalled()
    expect(markLectureComplete).not.toHaveBeenCalled()
    expect(result.current.watchPercent).toBe(95)
  })

  it('resets when the lecture changes', async () => {
    getLectureWatchPercent.mockResolvedValueOnce({ watchPercent: 100, isCompleted: true })
    const { result, rerender } = await setup()
    await waitFor(() => expect(result.current.completed).toBe(true))
    rerender({ ...ids, lectureId: 'l2' })
    await waitFor(() => expect(result.current.completed).toBe(false))
    await act(() => result.current.report(30))
    expect(saveWatchProgress).toHaveBeenCalledWith('c1', 'l2', 's1', 30)
  })
})
