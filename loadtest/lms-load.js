// k6 load test for the Hidayat LMS (PRD workstream 7).
//
// NEVER point this at the live site. It refuses hidayat.pk hosts; run it
// against the staging Supabase project only.
//
//   k6 run loadtest/lms-load.js \
//     -e SUPABASE_URL=https://<staging-project>.supabase.co \
//     -e ANON_KEY=<staging anon key> \
//     -e TOKENS_FILE=loadtest/tokens.json \
//     -e TARGET_VUS=2000
//
// TOKENS_FILE: JSON array of access tokens for test student accounts on
// staging (make them with loadtest/make-tokens.mjs). Without it only the
// visitor journey runs.
//
// Journeys, matching the PRD student journey:
//   visitor  60%  catalogue -> course page -> lecture outline
//   student  35%  my courses -> course page -> one progress save (milestone)
//   enrol     5%  free-course enrolment (idempotent server function)

import http from 'k6/http'
import { check, sleep } from 'k6'
import { SharedArray } from 'k6/data'

const SUPABASE_URL = (__ENV.SUPABASE_URL || '').replace(/\/$/, '')
const REST_PATH = __ENV.REST_PATH ?? '/rest/v1'
const ANON_KEY = __ENV.ANON_KEY || ''
const TARGET_VUS = Number(__ENV.TARGET_VUS || 2000)
const RAMP = __ENV.RAMP || '5m'
const HOLD = __ENV.HOLD || '10m'

if (!SUPABASE_URL) throw new Error('Set SUPABASE_URL to the STAGING project URL')
if (/hidayat\.pk/i.test(SUPABASE_URL)) {
  throw new Error('Refusing to load-test the live hidayat.pk servers. Use staging.')
}

const tokens = new SharedArray('tokens', () =>
  __ENV.TOKENS_FILE ? JSON.parse(open(__ENV.TOKENS_FILE)) : [])

const stages = [
  { duration: RAMP, target: TARGET_VUS },
  { duration: HOLD, target: TARGET_VUS },
  { duration: '1m', target: 0 },
]

export const options = {
  scenarios: {
    visitor: { executor: 'ramping-vus', exec: 'visitor', stages: scaled(0.6) },
    ...(tokens.length > 0 && {
      student: { executor: 'ramping-vus', exec: 'student', stages: scaled(0.35) },
      enrol: { executor: 'ramping-vus', exec: 'enrol', stages: scaled(0.05) },
    }),
  },
  thresholds: {
    // PRD targets: under 1% errors, course pages p95 under 800 ms.
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:read}': ['p(95)<800'],
    'http_req_duration{kind:write}': ['p(95)<1500'],
  },
}

function scaled(share) {
  return stages.map((s) => ({ ...s, target: Math.max(1, Math.round(s.target * share)) }))
}

function headers(token) {
  return {
    apikey: ANON_KEY,
    Authorization: `Bearer ${token || ANON_KEY}`,
    'Content-Type': 'application/json',
  }
}

function get(path, token, name) {
  return http.get(`${SUPABASE_URL}${REST_PATH}${path}`, {
    headers: headers(token),
    tags: { kind: 'read', name },
  })
}

function rpc(fn, body, token, kind = 'read') {
  return http.post(`${SUPABASE_URL}${REST_PATH}/rpc/${fn}`, JSON.stringify(body), {
    headers: headers(token),
    tags: { kind, name: `rpc ${fn}` },
  })
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)]
}

export function setup() {
  const res = get('/short_courses?select=id,is_free,fee&status=eq.published', null, 'setup courses')
  if (res.status !== 200) throw new Error(`Cannot list courses: HTTP ${res.status}`)
  const courses = res.json()
  if (!courses.length) throw new Error('No published courses on this database')
  return {
    courseIds: courses.map((c) => c.id),
    freeCourseIds: courses.filter((c) => c.is_free || !Number(c.fee)).map((c) => c.id),
  }
}

function coursePage(courseId, token) {
  const course = get(`/short_courses?select=*&id=eq.${courseId}`, token, 'course')
  const sections = get(`/course_sections?select=id,title,position&course_id=eq.${courseId}&order=position`, token, 'sections')
  const lectures = rpc('get_course_lectures', { p_course_id: courseId }, token)
  check(course, { 'course 200': (r) => r.status === 200 })
  check(sections, { 'sections 200': (r) => r.status === 200 })
  check(lectures, { 'lectures 200': (r) => r.status === 200 })
  return lectures.status === 200 ? lectures.json() : []
}

export function visitor(data) {
  const list = get('/short_courses?select=id,title,thumbnail_url,fee,is_free&status=eq.published', null, 'catalogue')
  check(list, { 'catalogue 200': (r) => r.status === 200 })
  sleep(2 + Math.random() * 3)
  coursePage(pick(data.courseIds), null)
  sleep(5 + Math.random() * 10)
}

export function student(data) {
  const token = tokens[(__VU - 1) % tokens.length]
  const mine = get('/short_course_enrollments?select=id,status,course_id&status=in.(active,completed)', token, 'my courses')
  check(mine, { 'my courses 200': (r) => r.status === 200 })
  const enrolments = mine.status === 200 ? mine.json() : []
  const courseId = enrolments.length ? pick(enrolments).course_id : pick(data.courseIds)
  sleep(1 + Math.random() * 2)

  const lectures = coursePage(courseId, token)
  // Watching: progress is saved at most 4 times per lecture (25/50/75/90%),
  // so one save per page visit over-estimates the real write rate.
  const lecture = lectures.length ? pick(lectures) : null
  if (lecture && enrolments.length) {
    const me = get('/students?select=id&limit=1', token, 'me')
    const studentId = me.status === 200 && me.json().length ? me.json()[0].id : null
    if (studentId) {
      const save = http.post(
        `${SUPABASE_URL}${REST_PATH}/course_progress?on_conflict=student_id,lecture_id`,
        JSON.stringify({ course_id: courseId, student_id: studentId, lecture_id: lecture.id, completed_at: new Date().toISOString() }),
        { headers: { ...headers(token), Prefer: 'resolution=merge-duplicates,return=minimal' }, tags: { kind: 'write', name: 'progress save' } },
      )
      check(save, { 'progress saved': (r) => r.status === 201 || r.status === 204 })
    }
  }
  sleep(20 + Math.random() * 40)
}

export function enrol(data) {
  if (!data.freeCourseIds.length) return
  const token = tokens[(__VU - 1) % tokens.length]
  const res = rpc('enroll_in_free_course', { p_course_id: pick(data.freeCourseIds) }, token, 'write')
  check(res, { 'enrolled': (r) => r.status === 200 })
  sleep(10 + Math.random() * 20)
}
