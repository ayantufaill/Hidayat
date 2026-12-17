import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('../services/progressService', () => ({
  getLectureWatchPercent: vi.fn().mockResolvedValue({ watchPercent: 0, isCompleted: false }),
  saveWatchProgress: vi.fn().mockResolvedValue({ ok: true }),
  markLectureComplete: vi.fn().mockResolvedValue({ ok: true }),
}))

import { ProtectedVideoPlayer, getYouTubeId } from './LectureVideoPlayer'

const props = { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Lecture 1', courseId: 'c1', lectureId: 'l1', studentId: 's1' }

describe('ProtectedVideoPlayer', () => {
  it('shows a lock when not enrolled', () => {
    render(<ProtectedVideoPlayer {...props} isEnrolled={false} />)
    expect(screen.getByText('Enroll to Watch')).toBeInTheDocument()
  })

  it('switches from locked to playable without crashing after enrolment', () => {
    const { rerender } = render(<ProtectedVideoPlayer {...props} isEnrolled={false} />)
    rerender(<ProtectedVideoPlayer {...props} isEnrolled />)
    expect(screen.getByText(/Click to Play/)).toBeInTheDocument()
    rerender(<ProtectedVideoPlayer {...props} isEnrolled={false} />)
    expect(screen.getByText('Enroll to Watch')).toBeInTheDocument()
  })

  it('plays uploaded video files', () => {
    const { container } = render(<ProtectedVideoPlayer {...props} url="https://x.test/storage/v1/a.mp4" isEnrolled />)
    expect(container.querySelector('video')).not.toBeNull()
  })

  it('shows the in-production card when there is no usable video', () => {
    render(<ProtectedVideoPlayer {...props} url="not a video" isEnrolled />)
    expect(screen.getByText('Video Lecture in Production')).toBeInTheDocument()
  })
})

describe('getYouTubeId', () => {
  it.each([
    ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'dQw4w9WgXcQ'],
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://example.com/video', null],
    [null, null],
  ])('%s → %s', (url, id) => {
    expect(getYouTubeId(url)).toBe(id)
  })
})
