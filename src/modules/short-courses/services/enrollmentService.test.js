import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

import { supabase } from '../../../lib/supabase'
import { enrollInFreeCourse } from './enrollmentService'

beforeEach(() => vi.clearAllMocks())

describe('enrollInFreeCourse', () => {
  it('calls the server function and returns the status', async () => {
    supabase.rpc.mockResolvedValue({ data: 'active', error: null })
    await expect(enrollInFreeCourse('c1')).resolves.toEqual({ ok: true, status: 'active' })
    expect(supabase.rpc).toHaveBeenCalledWith('enroll_in_free_course', { p_course_id: 'c1' })
  })

  it.each([
    ['28000', 'Please log in to enrol'],
    ['P0002', 'Course not found'],
    ['42501', 'This course needs payment before enrolment'],
  ])('shows the server message for known errors (%s)', async (code, message) => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code, message } })
    await expect(enrollInFreeCourse('c1')).resolves.toEqual({ ok: false, error: message })
  })

  it('hides unexpected database errors behind a friendly message', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '23502', message: 'null value in column "x"' } })
    const res = await enrollInFreeCourse('c1')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/could not enrol/i)
  })

  it('handles network failures', async () => {
    supabase.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    const res = await enrollInFreeCourse('c1')
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/could not enrol/i) })
  })
})
