import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

import { supabase } from '../../../lib/supabase'
import { loadStudentDashboard, EMPTY_DASHBOARD } from './dashboardService'

beforeEach(() => vi.clearAllMocks())

describe('loadStudentDashboard', () => {
  it('returns the server data with safe defaults for missing lists', async () => {
    supabase.rpc.mockResolvedValue({
      data: { student_id: 's1', active: [{ id: 'e1' }], completed: null, certificates: [], activity: [], continue: null },
      error: null,
    })
    const res = await loadStudentDashboard()
    expect(supabase.rpc).toHaveBeenCalledWith('get_student_dashboard')
    expect(res).toEqual({ ok: true, data: { ...EMPTY_DASHBOARD, studentId: 's1', active: [{ id: 'e1' }] } })
  })

  it('reports an error instead of throwing', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const res = await loadStudentDashboard()
    expect(res.ok).toBe(false)
    expect(res.data).toEqual(EMPTY_DASHBOARD)
  })

  it('survives network failures', async () => {
    supabase.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    const res = await loadStudentDashboard()
    expect(res.ok).toBe(false)
  })
})
