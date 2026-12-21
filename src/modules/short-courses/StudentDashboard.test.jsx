import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../app/RoleProvider', () => ({ useRole: () => ({ userId: 'u1' }) }))
vi.mock('./services/dashboardService', () => ({
  EMPTY_DASHBOARD: {},
  loadStudentDashboard: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      studentId: 's1',
      active: [{ id: 'e1', status: 'active', course_id: 'c1', progress: 50,
                 course: { id: 'c1', title: 'Seerah Basics', thumbnail_url: null, profiles: { full_name: 'Ustad Ali' } } }],
      completed: [],
      certificates: [{ id: 'cert1', certificate_number: 'HC-001', course_title: 'Fiqh 101', issued_at: '2026-12-01T00:00:00Z' }],
      activity: [{ id: 'p1', completed_at: '2026-12-02T00:00:00Z', course_lectures: { title: 'Lecture One' }, short_courses: { title: 'Seerah Basics' } }],
      continue: { lectureTitle: 'Lecture Two', courseTitle: 'Seerah Basics', courseId: 'c1', watchPercent: 40, course: { id: 'c1' } },
    },
  }),
}))

import { StudentDashboard } from './StudentDashboard'

describe('StudentDashboard', () => {
  it('renders courses, certificates, activity and continue-watching from one server call', async () => {
    render(<MemoryRouter><StudentDashboard /></MemoryRouter>)
    expect(await screen.findByText('Lecture Two')).toBeInTheDocument()
    expect(screen.getByText('40%')).toBeInTheDocument()
    expect(screen.getAllByText('Seerah Basics').length).toBeGreaterThan(0)
    expect(screen.getByText('Ustad Ali')).toBeInTheDocument()
    expect(screen.getByText('HC-001')).toBeInTheDocument()
    expect(screen.getByText('Lecture One')).toBeInTheDocument()
    expect(screen.queryByText(/invalid date/i)).toBeNull()
  })
})
