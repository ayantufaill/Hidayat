import { supabase } from '../../../lib/supabase'

// Admin enrolment screen, backed by server functions in
// sql/lms_screens_2026-12-21.sql. Errors raised on purpose by those
// functions (42501 permission, 22023 bad input) carry a readable message.

export const PAGE_SIZE = 50
const READABLE_CODES = new Set(['42501', '22023'])
const GENERIC_ERROR = 'Something went wrong. Please try again.'

function toError(error) {
  return READABLE_CODES.has(error?.code) ? error.message : GENERIC_ERROR
}

async function call(fn, args) {
  try {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) return { ok: false, error: toError(error) }
    return { ok: true, data }
  } catch {
    return { ok: false, error: GENERIC_ERROR }
  }
}

/**
 * One page of a course's enrolments.
 * @param {{ courseId: string, status?: string|null, search?: string, page?: number }} params page is 0-based
 */
export async function listEnrollments({ courseId, status = null, search = '', page = 0 }) {
  const res = await call('admin_list_enrollments', {
    p_course_id: courseId,
    p_status: status || null,
    p_search: search.trim() || null,
    p_limit: PAGE_SIZE,
    p_offset: page * PAGE_SIZE,
  })
  if (!res.ok) return res
  return {
    ok: true,
    data: {
      rows: res.data?.rows ?? [],
      matching: res.data?.matching ?? 0,
      counts: res.data?.counts ?? { total: 0, pending: 0, active: 0, completed: 0 },
    },
  }
}

/**
 * Approve pending enrolments and verify their payments (admin only).
 * @param {string[]} enrollmentIds
 * @returns {Promise<{ok: true, data: {approved: number, skipped_duplicates: number}} | {ok: false, error: string}>}
 */
export function approveEnrollments(enrollmentIds) {
  return call('admin_approve_enrollments', { p_enrollment_ids: enrollmentIds })
}

/**
 * Active students not yet in the course whose name or number matches.
 * @param {string} courseId
 * @param {string} query at least 2 characters
 */
export async function searchStudents(courseId, query) {
  if (query.trim().length < 2) return { ok: true, data: [] }
  const res = await call('admin_search_students', { p_course_id: courseId, p_query: query.trim() })
  return res.ok ? { ok: true, data: res.data ?? [] } : res
}
