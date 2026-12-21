import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../lib/supabase'
import { useRole } from '../../app/RoleProvider'
import {
  Button, Input, Label, Textarea, Spinner, EmptyState, SearchInput, Pagination,
  Table, TableHeader, TableBody, TableRow, TableHead, Modal, ConfirmDialog,
} from '../../shared/ui'
import { ClipboardList } from 'lucide-react'
import { listEnrollments, approveEnrollments, searchStudents, PAGE_SIZE } from './services/adminEnrollmentService'
import { EnrollmentTableRow } from './components/EnrollmentTableRow'

const STATUS_TABS = [
  { key: '', label: 'All', count: 'total' },
  { key: 'pending', label: 'Pending', count: 'pending' },
  { key: 'active', label: 'Active', count: 'active' },
  { key: 'completed', label: 'Completed', count: 'completed' },
]
const SEARCH_DELAY_MS = 300
const MESSAGE_MS = 4000
const EMPTY_COUNTS = { total: 0, pending: 0, active: 0, completed: 0 }

function today() {
  return new Date().toISOString().split('T')[0]
}

function approvalMessage({ approved, skipped_duplicates: skipped }) {
  const parts = [`${approved} enrolment${approved === 1 ? '' : 's'} approved and payment verified.`]
  if (skipped > 0) {
    parts.push(`${skipped} skipped: the transaction ID is also on another payment. Check those by hand.`)
  }
  return parts.join(' ')
}

/** Admin view of one course's enrolments: filter, search, page, approve in bulk. */
export function EnrollmentView({ course, onBack }) {
  const { userId } = useRole()
  const [rows, setRows] = useState([])
  const [counts, setCounts] = useState(EMPTY_COUNTS)
  const [matching, setMatching] = useState(0)
  const [status, setStatus] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(() => new Set())
  const [loading, setLoading] = useState(true)
  const [approving, setApproving] = useState(false)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)

  // Enrol-by-hand form
  const [showForm, setShowForm] = useState(false)
  const [studentQuery, setStudentQuery] = useState('')
  const [studentResults, setStudentResults] = useState([])
  const [selectedStudent, setSelectedStudent] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [enrolling, setEnrolling] = useState(false)

  // Rejection and confirmation dialogs
  const [rejectingInvoice, setRejectingInvoice] = useState(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)

  const flash = (text) => {
    setMsg(text)
    setTimeout(() => setMsg(null), MESSAGE_MS)
  }

  const loadPage = useCallback(async () => {
    setLoading(true)
    const res = await listEnrollments({ courseId: course.id, status, search, page })
    if (res.ok) {
      setRows(res.data.rows)
      setCounts(res.data.counts)
      setMatching(res.data.matching)
      setError(null)
    } else {
      setError(res.error)
    }
    setSelected(new Set())
    setLoading(false)
  }, [course.id, status, search, page])

  useEffect(() => { loadPage() }, [loadPage])

  // Wait for the admin to stop typing before searching.
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(0) }, SEARCH_DELAY_MS)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    if (!showForm) return undefined
    let cancelled = false
    const t = setTimeout(async () => {
      const res = await searchStudents(course.id, studentQuery)
      if (!cancelled) setStudentResults(res.ok ? res.data : [])
    }, SEARCH_DELAY_MS)
    return () => { cancelled = true; clearTimeout(t) }
  }, [studentQuery, showForm, course.id])

  const changeStatus = (key) => { setStatus(key); setPage(0) }

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const pendingOnPage = rows.filter((r) => r.status === 'pending').map((r) => r.id)
  const allPendingSelected = pendingOnPage.length > 0 && pendingOnPage.every((id) => selected.has(id))
  const toggleAll = () => setSelected(allPendingSelected ? new Set() : new Set(pendingOnPage))

  const approve = async (ids) => {
    setApproving(true); setError(null)
    const res = await approveEnrollments(ids)
    setApproving(false)
    if (!res.ok) { setError(res.error); return }
    flash(approvalMessage(res.data))
    await loadPage()
  }

  const handleEnroll = async (e) => {
    e.preventDefault()
    if (!selectedStudent) return
    setEnrolling(true); setError(null)
    const { error: err } = await supabase.from('short_course_enrollments').insert({
      course_id: course.id,
      student_id: selectedStudent,
      enrolled_at: today(),
      payment_ref: paymentRef || null,
      status: 'active',
    })
    setEnrolling(false)
    if (err) { setError(err.message); return }
    setSelectedStudent(''); setPaymentRef(''); setStudentQuery(''); setShowForm(false)
    flash('Student enrolled successfully.')
    await loadPage()
  }

  const handleMarkComplete = async (id) => {
    const { error: err } = await supabase.from('short_course_enrollments')
      .update({ status: 'completed', completed_at: today() })
      .eq('id', id)
    if (err) { setError(err.message); return }
    await loadPage()
  }

  const handleReject = (row) => {
    if (row.invoice) {
      setRejectingInvoice(row.invoice)
      setRejectionReason('')
      return
    }
    setConfirmAction({
      id: row.id,
      title: 'Reject Enrollment',
      message: `Reject enrollment request for ${row.students?.profiles?.full_name || 'this student'}?`,
    })
  }

  const handleRemove = (row) => setConfirmAction({
    id: row.id,
    title: 'Remove Enrollment',
    message: `Remove enrollment record for ${row.students?.profiles?.full_name || 'this student'}?`,
  })

  const handleRejectPayment = async () => {
    if (!rejectingInvoice) return
    const { error: invErr } = await supabase.from('payment_invoices')
      .update({
        status: 'rejected',
        reviewed_at: new Date().toISOString(),
        reviewed_by: userId,
        rejection_reason: rejectionReason || 'Payment could not be verified.',
      })
      .eq('id', rejectingInvoice.id)
    if (invErr) { setError(invErr.message); return }

    // Delete the enrolment so the student can submit again.
    const { error: delErr } = await supabase.from('short_course_enrollments')
      .delete()
      .eq('id', rejectingInvoice.enrollment_id)
    setRejectingInvoice(null)
    setRejectionReason('')
    if (delErr) { setError(delErr.message); return }
    flash('Payment rejected. Student can resubmit.')
    await loadPage()
  }

  const executeConfirmAction = async () => {
    if (!confirmAction) return
    const { error: err } = await supabase.from('short_course_enrollments').delete().eq('id', confirmAction.id)
    setConfirmAction(null)
    if (err) { setError(err.message); return }
    await loadPage()
  }

  const totalPages = Math.max(1, Math.ceil(matching / PAGE_SIZE))

  return (
    <div className="max-w-[1280px] mx-auto px-4 py-6 md:px-6 md:py-8">
      <Button variant="ghost" size="sm" onClick={onBack} className="mb-4">← Back to Courses</Button>

      {/* Course header */}
      <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-serif text-xl text-primary font-semibold mb-1">{course.title}</h1>
            <p className="text-sm text-gray-500">{course.subtitle || course.description?.slice(0, 100)}</p>
          </div>
          <div className="flex gap-3 text-center flex-shrink-0">
            <div className="bg-neutral-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-primary">{counts.total}</div>
              <div className="text-xs text-gray-400">Total</div>
            </div>
            <div className="bg-yellow-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-yellow-700">{counts.pending}</div>
              <div className="text-xs text-gray-400">Pending</div>
            </div>
            <div className="bg-green-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-green-700">{counts.active}</div>
              <div className="text-xs text-gray-400">Active</div>
            </div>
            <div className="bg-blue-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-blue-700">{counts.completed}</div>
              <div className="text-xs text-gray-400">Completed</div>
            </div>
          </div>
        </div>
      </div>

      {error && <div role="alert" className="bg-error-light text-error-dark rounded-lg p-4 text-sm mb-4">{error}</div>}
      {msg && <div role="status" className="bg-success-light text-success-dark rounded-lg p-4 text-sm mb-4">{msg}</div>}

      {/* Enrol a student by hand */}
      {!showForm ? (
        <Button variant="primary" onClick={() => setShowForm(true)} className="mb-6">+ Enroll Student</Button>
      ) : (
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 mb-6">
          <h3 className="font-semibold text-neutral-700 mb-4">Enroll a Student</h3>
          <form onSubmit={handleEnroll} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="student-search">Student</Label>
              <SearchInput
                id="student-search"
                value={studentQuery}
                onChange={(e) => { setStudentQuery(e.target.value); setSelectedStudent('') }}
                placeholder="Type a name or enrolment number"
              />
            </div>
            {studentResults.length > 0 && (
              <ul className="max-h-56 overflow-y-auto rounded-lg border border-neutral-200 divide-y divide-neutral-100" aria-label="Matching students">
                {studentResults.map((s) => (
                  <li key={s.id}>
                    <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-neutral-50">
                      <input type="radio" name="student" value={s.id} checked={selectedStudent === s.id} onChange={() => setSelectedStudent(s.id)} />
                      <span className="font-medium">{s.profiles?.full_name || '—'}</span>
                      <span className="text-xs text-gray-500 font-mono">{s.enrollment_number}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {studentQuery.trim().length >= 2 && studentResults.length === 0 && (
              <p className="text-xs text-gray-500">No active student matches who is not already in this course.</p>
            )}
            <div className="flex flex-col sm:flex-row gap-3">
              <Input className="sm:w-56" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="Payment ref (optional)" />
              <Button type="submit" variant="primary" disabled={enrolling || !selectedStudent} className="flex-shrink-0">
                {enrolling ? 'Enrolling…' : 'Enroll'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)} className="flex-shrink-0">Cancel</Button>
            </div>
          </form>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter by status">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key || 'all'}
              type="button"
              role="tab"
              aria-selected={status === t.key}
              onClick={() => changeStatus(t.key)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${status === t.key ? 'bg-primary-600 text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}
            >
              {t.label} <span className="opacity-70">({counts[t.count] ?? 0})</span>
            </button>
          ))}
        </div>
        <SearchInput
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search name or enrolment number"
          containerClassName="md:w-72"
        />
      </div>

      {selected.size > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-primary-200 bg-primary-50 px-4 py-2.5 mb-3">
          <span className="text-sm text-primary-800">{selected.size} selected</span>
          <Button variant="primary" size="sm" disabled={approving} onClick={() => approve([...selected])}>
            {approving ? 'Approving…' : `Approve ${selected.size} and verify payments`}
          </Button>
        </div>
      )}

      {/* Enrolments table */}
      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner size="lg" /></div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={counts.total === 0 ? 'No students enrolled yet' : 'No enrolments match'}
          description={counts.total === 0 ? 'Use the button above to enroll students in this course.' : 'Try another filter or search.'}
        />
      ) : (
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  {pendingOnPage.length > 0 && (
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-neutral-300"
                      checked={allPendingSelected}
                      onChange={toggleAll}
                      aria-label="Select all pending on this page"
                    />
                  )}
                </TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Enrollment #</TableHead>
                <TableHead>Enrolled</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Certificate</TableHead>
                <TableHead>Completed</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <EnrollmentTableRow
                  key={row.id}
                  row={row}
                  selected={selected.has(row.id)}
                  onToggle={toggle}
                  onApprove={(id) => approve([id])}
                  onReject={handleReject}
                  onComplete={handleMarkComplete}
                  onRemove={handleRemove}
                />
              ))}
            </TableBody>
          </Table>
          <div className="px-4">
            <Pagination
              currentPage={page + 1}
              totalPages={totalPages}
              totalItems={matching}
              pageSize={PAGE_SIZE}
              onPageChange={(p) => setPage(p - 1)}
            />
          </div>
        </div>
      )}

      {/* Rejection reason modal */}
      <Modal
        open={!!rejectingInvoice}
        onClose={() => setRejectingInvoice(null)}
        size="sm"
        title="Reject Payment"
        description={rejectingInvoice ? `Invoice: ${rejectingInvoice.invoice_number} · Rs. ${rejectingInvoice.amount}` : ''}
        footer={
          <div className="flex gap-2 justify-end w-full">
            <Button variant="ghost" size="sm" onClick={() => setRejectingInvoice(null)}>Cancel</Button>
            <Button variant="destructive" size="sm" onClick={handleRejectPayment}>Reject Payment</Button>
          </div>
        }
      >
        <div className="space-y-3">
          {rejectingInvoice && (
            <p className="text-xs text-neutral-500">
              TXN: <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200">{rejectingInvoice.transaction_id}</span>
            </p>
          )}
          <div className="space-y-1.5">
            <Label>Reason for rejection</Label>
            <Textarea
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g. Transaction ID not found, amount mismatch…"
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!confirmAction}
        onClose={() => setConfirmAction(null)}
        onConfirm={executeConfirmAction}
        title={confirmAction?.title || 'Confirm Action'}
        message={confirmAction?.message || 'Are you sure you want to proceed?'}
        confirmText="Confirm"
        variant="danger"
      />
    </div>
  )
}
