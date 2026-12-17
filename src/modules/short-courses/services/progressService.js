/**
 * Student Learning Progress Service
 *
 * Handles lecture completion tracking, progress calculation,
 * and course completion detection.
 */

import { supabase } from '../../../lib/supabase'

/**
 * Mark a lecture as completed for the current student.
 * @param {string} courseId
 * @param {string} lectureId
 * @param {string} studentId
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
export async function markLectureComplete(courseId, lectureId, studentId) {
  const { error } = await supabase
    .from('course_progress')
    .upsert({
      course_id: courseId,
      student_id: studentId,
      lecture_id: lectureId,
      completed_at: new Date().toISOString(),
      watch_percent: 100,
    }, { onConflict: 'student_id,lecture_id' })

  if (error) return { ok: false, error: error.message }


  return { ok: true }
}

/**
 * Save partial watch progress for a lecture (e.g. 45% watched).
 * Does NOT mark as completed — just saves how far the student got.
 * Called periodically while video plays.
 */
export async function saveWatchProgress(courseId, lectureId, studentId, watchPercent) {
  const { error } = await supabase
    .from('course_progress')
    .upsert({
      course_id: courseId,
      student_id: studentId,
      lecture_id: lectureId,
      watch_percent: Math.min(100, Math.max(0, Math.round(watchPercent))),
      // Only set completed_at if >= 90%
      ...(watchPercent >= 90 ? { completed_at: new Date().toISOString() } : {}),
    }, { onConflict: 'student_id,lecture_id' })

  if (error) return { ok: false, error: error.message }


  return { ok: true }
}

/**
 * Get the saved watch percent for a specific lecture.
 */
export async function getLectureWatchPercent(lectureId, studentId) {
  const { data } = await supabase
    .from('course_progress')
    .select('watch_percent, completed_at')
    .eq('student_id', studentId)
    .eq('lecture_id', lectureId)
    .maybeSingle()

  return data ? { watchPercent: data.watch_percent || 0, isCompleted: !!data.completed_at } : { watchPercent: 0, isCompleted: false }
}

/**
 * Unmark a lecture completion.
 */
export async function unmarkLectureComplete(courseId, lectureId, studentId) {
  const { error } = await supabase
    .from('course_progress')
    .delete()
    .eq('student_id', studentId)
    .eq('lecture_id', lectureId)

  if (error) return { ok: false, error: error.message }

  return { ok: true }
}

/**
 * Get all completed lecture IDs for a student in a course.
 * @returns {Promise<Set<string>>}
 */
export async function getCompletedLectures(courseId, studentId) {
  const { data } = await supabase
    .from('course_progress')
    .select('lecture_id')
    .eq('course_id', courseId)
    .eq('student_id', studentId)

  return new Set((data || []).map(r => r.lecture_id))
}

/**
 * Get progress stats for a student in a course.
 * @returns {Promise<{total: number, completed: number, percentage: number}>}
 */
export async function getCourseProgress(courseId, studentId) {
  const { data } = await supabase.rpc('get_course_progress', {
    p_student_id: studentId,
    p_course_id: courseId,
  })

  if (data && data.length > 0) {
    return {
      total: data[0].total_lectures,
      completed: data[0].completed_lectures,
      percentage: Number(data[0].progress_pct) || 0,
    }
  }

  return { total: 0, completed: 0, percentage: 0 }
}

/**
 * Get all enrolled courses with progress for the student dashboard.
 * @returns {Promise<Array>}
 */
export async function getStudentDashboardData(studentId) {
  // Get enrollments with course data
  const { data: enrollments } = await supabase
    .from('short_course_enrollments')
    .select(`
      id, status, enrolled_at, completed_at, course_completed_at, progress_pct,
      course_id,
      short_courses:course_id (
        id, title, subtitle, thumbnail_url, level, category,
        profiles:created_by (full_name)
      )
    `)
    .eq('student_id', studentId)
    .in('status', ['active', 'completed'])
    .order('enrolled_at', { ascending: false })

  if (!enrollments) return { active: [], completed: [] }

  // Calculate live progress for each enrollment from course_progress table
  const courseIds = enrollments.map(e => e.course_id).filter(Boolean)

  // Get completed lecture counts per course
  const { data: progressData } = await supabase
    .from('course_progress')
    .select('course_id, lecture_id, completed_at')
    .eq('student_id', studentId)
    .in('course_id', courseIds.length > 0 ? courseIds : ['__none__'])

  // Get total lecture counts per course
  const { data: lectureData } = await supabase
    .from('course_lectures')
    .select('course_id')
    .in('course_id', courseIds.length > 0 ? courseIds : ['__none__'])

  // Build progress map: courseId → { completed, total, pct }
  const progressMap = {}
  for (const cid of courseIds) {
    const total = (lectureData || []).filter(l => l.course_id === cid).length
    const completed = (progressData || []).filter(p => p.course_id === cid && p.completed_at).length
    progressMap[cid] = {
      total,
      completed,
      pct: total > 0 ? Math.round((completed / total) * 100) : 0,
    }
  }

  const active = enrollments
    .filter(e => e.status === 'active')
    .map(e => ({
      ...e,
      course: e.short_courses,
      progress: progressMap[e.course_id]?.pct || Number(e.progress_pct) || 0,
    }))

  const completed = enrollments
    .filter(e => e.status === 'completed')
    .map(e => ({
      ...e,
      course: e.short_courses,
      progress: progressMap[e.course_id]?.pct || 100,
    }))

  return { active, completed }
}

/**
 * Get recent activity for dashboard.
 */
export async function getRecentActivity(studentId, limit = 10) {
  const { data } = await supabase
    .from('course_progress')
    .select(`
      id, completed_at,
      course_lectures:lecture_id (title, course_id),
      short_courses:course_id (title)
    `)
    .eq('student_id', studentId)
    .order('completed_at', { ascending: false })
    .limit(limit)

  return data || []
}

// Enrollment progress, completion and certificates are computed on the server
// by the course_progress trigger (refresh_enrollment_progress) — see
// sql/lms_security_2026-12-18.sql. The browser only records lecture progress.
