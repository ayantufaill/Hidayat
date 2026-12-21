import { supabase } from '../../../lib/supabase'

export const EMPTY_DASHBOARD = Object.freeze({
  studentId: null,
  active: [],
  completed: [],
  certificates: [],
  activity: [],
  continue: null,
})

const LOAD_ERROR = 'Could not load your dashboard. Please refresh the page.'

/**
 * Everything the student dashboard shows, from one server function
 * (get_student_dashboard in sql/lms_screens_2026-12-21.sql).
 * @returns {Promise<{ok: boolean, data: typeof EMPTY_DASHBOARD, error?: string}>}
 */
export async function loadStudentDashboard() {
  try {
    const { data, error } = await supabase.rpc('get_student_dashboard')
    if (error || !data) return { ok: false, data: EMPTY_DASHBOARD, error: LOAD_ERROR }
    return {
      ok: true,
      data: {
        studentId: data.student_id ?? null,
        active: data.active ?? [],
        completed: data.completed ?? [],
        certificates: data.certificates ?? [],
        activity: data.activity ?? [],
        continue: data.continue ?? null,
      },
    }
  } catch {
    return { ok: false, data: EMPTY_DASHBOARD, error: LOAD_ERROR }
  }
}
