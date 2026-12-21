import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../../app/RoleProvider', () => ({ useRole: () => ({ userId: 'admin1' }) }))
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }))

import { supabase } from '../../lib/supabase'
import { EnrollmentView } from './EnrollmentView'

const course = { id: 'course1', title: 'Islamic Studies 101', description: 'Intro' }

const activeRow = {
  id: 'enroll1', enrolled_at: '2024-01-01', payment_ref: 'PAY001', status: 'active', completed_at: null,
  students: { id: 'student1', enrollment_number: 'ENR001', profiles: { full_name: 'Ahmed Ali' } },
  invoice: null, duplicate_txn: false, certificate: null,
}

const pendingRow = (id, name, extra = {}) => ({
  id, enrolled_at: '2024-01-02', payment_ref: null, status: 'pending', completed_at: null,
  students: { id: `s-${id}`, enrollment_number: `ENR-${id}`, profiles: { full_name: name } },
  invoice: { id: `inv-${id}`, enrollment_id: id, status: 'pending', payment_method: 'jazzcash', transaction_id: `TX${id}`, amount: 500, invoice_number: `INV-${id}` },
  duplicate_txn: false, certificate: null, ...extra,
})

function listResult(rows, counts = { total: rows.length, pending: 0, active: rows.length, completed: 0 }, matching = rows.length) {
  return { data: { rows, counts, matching }, error: null }
}

let listResponse
const update = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  listResponse = listResult([activeRow])
  supabase.rpc.mockImplementation((fn) => {
    if (fn === 'admin_list_enrollments') return Promise.resolve(listResponse)
    if (fn === 'admin_approve_enrollments') return Promise.resolve({ data: { approved: 1, skipped_duplicates: 1 }, error: null })
    if (fn === 'admin_search_students') return Promise.resolve({ data: [{ id: 's9', enrollment_number: 'STD-9', profiles: { full_name: 'Bilal' } }], error: null })
    return Promise.resolve({ data: null, error: null })
  })
  update.mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
  supabase.from.mockReturnValue({ update, insert: vi.fn().mockResolvedValue({ error: null }), delete: vi.fn() })
})

describe('EnrollmentView', () => {
  it('shows the course and the first page of enrolments', async () => {
    render(<EnrollmentView course={course} onBack={vi.fn()} />)
    expect(await screen.findByText('Ahmed Ali')).toBeInTheDocument()
    expect(screen.getByText('ENR001')).toBeInTheDocument()
    expect(screen.getByText(/Islamic Studies 101/)).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_enrollments', expect.objectContaining({ p_course_id: 'course1', p_offset: 0, p_limit: 50 }))
  })

  it('filters by status from the tabs', async () => {
    render(<EnrollmentView course={course} onBack={vi.fn()} />)
    await screen.findByText('Ahmed Ali')
    fireEvent.click(screen.getByRole('tab', { name: /Pending/ }))
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_list_enrollments', expect.objectContaining({ p_status: 'pending' })))
  })

  it('approves selected pending enrolments in one call and reports skipped duplicates', async () => {
    listResponse = listResult([pendingRow('p1', 'Zaid'), pendingRow('p2', 'Umar', { duplicate_txn: true })], { total: 2, pending: 2, active: 0, completed: 0 })
    render(<EnrollmentView course={course} onBack={vi.fn()} />)
    await screen.findByText('Zaid')
    expect(screen.getByText(/also used on another payment/)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Select all pending on this page'))
    fireEvent.click(screen.getByRole('button', { name: /Approve 2 and verify payments/ }))

    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_approve_enrollments', { p_enrollment_ids: ['p1', 'p2'] }))
    expect(await screen.findByText(/1 skipped/)).toBeInTheDocument()
  })

  it('shows the server error when the list cannot load', async () => {
    listResponse = { data: null, error: { code: '42501', message: 'Only staff can view enrolments' } }
    render(<EnrollmentView course={course} onBack={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Only staff can view enrolments')
  })

  it('searches students on the server when enrolling by hand', async () => {
    render(<EnrollmentView course={course} onBack={vi.fn()} />)
    await screen.findByText('Ahmed Ali')
    fireEvent.click(screen.getByRole('button', { name: /Enroll Student/i }))
    fireEvent.change(screen.getByPlaceholderText(/Type a name or enrolment number/), { target: { value: 'bil' } })
    expect(await screen.findByText('Bilal')).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledWith('admin_search_students', { p_course_id: 'course1', p_query: 'bil' })
  })

  it('marks an active enrolment completed', async () => {
    render(<EnrollmentView course={course} onBack={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /Complete/i }))
    await waitFor(() => expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' })))
  })

  it('calls onBack', async () => {
    const onBack = vi.fn()
    render(<EnrollmentView course={course} onBack={onBack} />)
    fireEvent.click(await screen.findByText(/Back to Courses/i))
    expect(onBack).toHaveBeenCalled()
  })
})
