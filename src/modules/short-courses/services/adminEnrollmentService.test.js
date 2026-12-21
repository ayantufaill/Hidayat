import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

import { supabase } from '../../../lib/supabase'
import { listEnrollments, approveEnrollments, searchStudents, PAGE_SIZE } from './adminEnrollmentService'

beforeEach(() => vi.clearAllMocks())

describe('listEnrollments', () => {
  it('asks the server for one page with filters', async () => {
    supabase.rpc.mockResolvedValue({ data: { rows: [{ id: 'e1' }], matching: 120, counts: { total: 120, pending: 3, active: 100, completed: 17 } }, error: null })
    const res = await listEnrollments({ courseId: 'c1', status: 'pending', search: '  ali ', page: 2 })
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_enrollments', {
      p_course_id: 'c1', p_status: 'pending', p_search: 'ali', p_limit: PAGE_SIZE, p_offset: 2 * PAGE_SIZE,
    })
    expect(res).toEqual({ ok: true, data: { rows: [{ id: 'e1' }], matching: 120, counts: { total: 120, pending: 3, active: 100, completed: 17 } } })
  })

  it('sends null for empty filters', async () => {
    supabase.rpc.mockResolvedValue({ data: {}, error: null })
    const res = await listEnrollments({ courseId: 'c1' })
    expect(supabase.rpc.mock.calls[0][1]).toMatchObject({ p_status: null, p_search: null, p_offset: 0 })
    expect(res.data.rows).toEqual([])
  })

  it('shows permission messages but hides other database errors', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Only staff can view enrolments' } })
    expect(await listEnrollments({ courseId: 'c1' })).toEqual({ ok: false, error: 'Only staff can view enrolments' })
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '42P01', message: 'relation x does not exist' } })
    expect((await listEnrollments({ courseId: 'c1' })).error).not.toMatch(/relation/)
  })
})

describe('approveEnrollments', () => {
  it('returns approved and skipped counts', async () => {
    supabase.rpc.mockResolvedValue({ data: { approved: 3, skipped_duplicates: 1 }, error: null })
    const res = await approveEnrollments(['a', 'b', 'c', 'd'])
    expect(supabase.rpc).toHaveBeenCalledWith('admin_approve_enrollments', { p_enrollment_ids: ['a', 'b', 'c', 'd'] })
    expect(res).toEqual({ ok: true, data: { approved: 3, skipped_duplicates: 1 } })
  })

  it('handles network failure', async () => {
    supabase.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    expect((await approveEnrollments(['a'])).ok).toBe(false)
  })
})

describe('searchStudents', () => {
  it('does not call the server for queries under 2 characters', async () => {
    expect(await searchStudents('c1', ' a ')).toEqual({ ok: true, data: [] })
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  it('returns matches', async () => {
    supabase.rpc.mockResolvedValue({ data: [{ id: 's1' }], error: null })
    expect(await searchStudents('c1', 'ali')).toEqual({ ok: true, data: [{ id: 's1' }] })
    expect(supabase.rpc).toHaveBeenCalledWith('admin_search_students', { p_course_id: 'c1', p_query: 'ali' })
  })
})
