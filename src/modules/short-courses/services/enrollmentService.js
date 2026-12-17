import { supabase } from '../../../lib/supabase'

// Errors raised on purpose by enroll_in_free_course carry a message written
// for students (sql/lms_enrolment_2026-12-18.sql). Anything else is shown as
// a generic message so database details never reach the page.
const STUDENT_FACING_CODES = new Set(['28000', 'P0002', '42501'])
const GENERIC_ERROR = 'Could not enrol right now. Please try again in a moment.'

/**
 * Enrol the logged-in user in a free course. The server creates the student
 * record if needed and makes the enrolment active straight away.
 * @param {string} courseId
 * @returns {Promise<{ok: true, status: string} | {ok: false, error: string}>}
 */
export async function enrollInFreeCourse(courseId) {
  try {
    const { data, error } = await supabase.rpc('enroll_in_free_course', { p_course_id: courseId })
    if (error) {
      return { ok: false, error: STUDENT_FACING_CODES.has(error.code) ? error.message : GENERIC_ERROR }
    }
    return { ok: true, status: data }
  } catch {
    return { ok: false, error: GENERIC_ERROR }
  }
}
