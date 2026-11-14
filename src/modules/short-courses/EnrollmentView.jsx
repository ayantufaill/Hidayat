import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useRole } from '../../app/RoleProvider'
import { Button, Input, Label, Textarea, Spinner, EmptyState, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Modal, ConfirmDialog } from '../../shared/ui'
import { ClipboardList } from 'lucide-react'

const STATUS_STYLES = {
  pending:   'bg-yellow-100 text-yellow-700',
  active:    'bg-green-100 text-green-700',
  completed: 'bg-blue-100 text-blue-700',
  incomplete:'bg-red-100 text-red-700',
}

const PAYMENT_STATUS_STYLES = {
  pending:  'bg-yellow-100 text-yellow-700 border-yellow-200',
  verified: 'bg-green-100 text-green-700 border-green-200',
  rejected: 'bg-red-100 text-red-700 border-red-200',
}

export function EnrollmentView({ course, onBack }) {
  const { userId } = useRole()
  const [enrollments, setEnrollments] = useState([])
  const [students, setStudents] = useState([])
  const [invoices, setInvoices] = useState({}) // keyed by enrollment_id
  const [certificates, setCertificates] = useState({}) // keyed by student_id
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)

  // Enroll form
  const [showForm, setShowForm] = useState(false)
  const [selectedStudent, setSelectedStudent] = useState('')
  const [paymentRef, setPaymentRef] = useState('')
  const [enrolling, setEnrolling] = useState(false)

  // Rejection modal
  const [rejectingInvoice, setRejectingInvoice] = useState(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [confirmAction, setConfirmAction] = useState(null) // { type: 'reject'|'remove', id, title, message }

  useEffect(() => { loadAll() }, [course.id])

  const loadAll = async () => {
    setLoading(true)
    try {
      const [{ data: eData }, { data: sData }, { data: invData }, { data: certData }] = await Promise.all([
        supabase.from('short_course_enrollments')
          .select(`id, enrolled_at, payment_ref, status, completed_at,
                   students:student_id(id, enrollment_number, profiles:profile_id(full_name))`)
          .eq('course_id', course.id)
          .order('enrolled_at', { ascending: false }),
        supabase.from('students')
          .select('id, enrollment_number, profiles:profile_id(full_name)')
          .eq('status', 'active')
          .order('enrollment_number'),
        supabase.from('payment_invoices')
          .select('*')
          .eq('course_id', course.id)
          .order('submitted_at', { ascending: false }),
        supabase.from('certificates')
          .select('id, student_id, certificate_number, verification_code, student_name, issued_at, is_active')
          .eq('course_id', course.id)
          .order('issued_at', { ascending: false }),
      ])
      setEnrollments(eData || [])
      setStudents(sData || [])

      // Index invoices by enrollment_id (latest one per enrollment)
      const invMap = {}
      for (const inv of (invData || [])) {
        if (!invMap[inv.enrollment_id]) {
          invMap[inv.enrollment_id] = inv
        }
      }
      setInvoices(invMap)

      // Index certificates by student_id
      const certMap = {}
      for (const cert of (certData || [])) {
        if (!certMap[cert.student_id]) {
          certMap[cert.student_id] = cert
        }
      }
      setCertificates(certMap)
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }

  const handleEnroll = async (e) => {
    e.preventDefault()
    if (!selectedStudent) return
    setEnrolling(true); setError(null)
    try {
      const { error: err } = await supabase.from('short_course_enrollments').insert({
        course_id: course.id,
        student_id: selectedStudent,
        enrolled_at: new Date().toISOString().split('T')[0],
        payment_ref: paymentRef || null,
        status: 'active',
      })
      if (err) throw err
      setSelectedStudent(''); setPaymentRef(''); setShowForm(false)
      setMsg('Student enrolled successfully.')
      await loadAll()
      setTimeout(() => setMsg(null), 3000)
    } catch (err) { setError(err.message) }
    finally { setEnrolling(false) }
  }

  const handleMarkComplete = async (id) => {
    try {
      const { error: err } = await supabase.from('short_course_enrollments')
        .update({ status: 'completed', completed_at: new Date().toISOString().split('T')[0] })
        .eq('id', id)
      if (err) throw err
      await loadAll()
    } catch (err) { setError(err.message) }
  }

  const handleApprove = async (id) => {
    try {
      // Approve enrollment
      const { error: err } = await supabase.from('short_course_enrollments')
        .update({ status: 'active' })
        .eq('id', id)
      if (err) throw err

      // If there's a payment invoice, mark it as verified
      const inv = invoices[id]
      if (inv && inv.status === 'pending') {
        await supabase.from('payment_invoices')
          .update({ status: 'verified', reviewed_at: new Date().toISOString(), reviewed_by: userId })
          .eq('id', inv.id)
      }

      setMsg('Enrollment approved and payment verified.')
      await loadAll()
      setTimeout(() => setMsg(null), 3000)
    } catch (err) { setError(err.message) }
  }

  const handleRejectPayment = async () => {
    if (!rejectingInvoice) return
    try {
      // Update invoice status to rejected
      await supabase.from('payment_invoices')
        .update({
          status: 'rejected',
          reviewed_at: new Date().toISOString(),
          reviewed_by: userId,
          rejection_reason: rejectionReason || 'Payment could not be verified.',
        })
        .eq('id', rejectingInvoice.id)

      // Delete the enrollment so student can retry
      await supabase.from('short_course_enrollments')
        .delete()
        .eq('id', rejectingInvoice.enrollment_id)

      setRejectingInvoice(null)
      setRejectionReason('')
      setMsg('Payment rejected. Student can resubmit.')
      await loadAll()
      setTimeout(() => setMsg(null), 3000)
    } catch (err) { setError(err.message) }
  }

  const executeConfirmAction = async () => {
    if (!confirmAction) return
    const { id } = confirmAction
    const { error: err } = await supabase.from('short_course_enrollments').delete().eq('id', id)
    setConfirmAction(null)
    if (err) { setError(err.message); return }
    await loadAll()
  }

  // Filter out already-enrolled students from the dropdown
  const enrolledStudentIds = new Set(enrollments.map(e => e.students?.id))
  const availableStudents = students.filter(s => !enrolledStudentIds.has(s.id))

  const activeCount = enrollments.filter(e => e.status === 'active').length
  const completedCount = enrollments.filter(e => e.status === 'completed').length

  return (
    <div className="max-w-[1280px] mx-auto px-4 py-6 md:px-6 md:py-8 max-w-4xl">
      <Button variant="ghost" size="sm" onClick={onBack} className="mb-4">← Back to Courses</Button>

      {/* Course header */}
      <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 mb-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-serif text-xl text-primary font-semibold mb-1">{course.title}</h1>
            <p className="text-sm text-gray-500">{course.subtitle || course.description?.slice(0, 100)}</p>
          </div>
          <div className="flex gap-3 text-center flex-shrink-0">
            <div className="bg-neutral-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-primary">{enrollments.length}</div>
              <div className="text-xs text-gray-400">Total</div>
            </div>
            <div className="bg-green-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-green-700">{activeCount}</div>
              <div className="text-xs text-gray-400">Active</div>
            </div>
            <div className="bg-blue-50 rounded-lg px-4 py-2">
              <div className="text-lg font-semibold text-blue-700">{completedCount}</div>
              <div className="text-xs text-gray-400">Completed</div>
            </div>
          </div>
        </div>
      </div>

      {error && <div className="bg-error-light text-error-dark rounded-lg p-4 text-sm mb-4">{error}</div>}
      {msg && <div className="bg-success-light text-success-dark rounded-lg p-4 text-sm mb-4">{msg}</div>}

      {/* Enroll button / form */}
      {!showForm ? (
        <Button variant="primary" onClick={() => setShowForm(true)} className="mb-6">+ Enroll Student</Button>
      ) : (
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 mb-6">
          <h3 className="font-semibold text-neutral-700 mb-4">Enroll a Student</h3>
          <form onSubmit={handleEnroll} className="flex flex-col sm:flex-row gap-3">
            <select className="h-10 flex-1 rounded-lg border border-neutral-200 px-3 text-sm shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] transition-ui duration-150 outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500" value={selectedStudent} onChange={e => setSelectedStudent(e.target.value)} required>
              <option value="">Select student…</option>
              {availableStudents.map(s => (
                <option key={s.id} value={s.id}>{s.profiles?.full_name} ({s.enrollment_number})</option>
              ))}
            </select>
            <Input className="sm:w-48" value={paymentRef} onChange={e => setPaymentRef(e.target.value)}
              placeholder="Payment ref (optional)" />
            <Button type="submit" variant="primary" disabled={enrolling || !selectedStudent} className="flex-shrink-0">
              {enrolling ? 'Enrolling…' : 'Enroll'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setShowForm(false)} className="flex-shrink-0">Cancel</Button>
          </form>
        </div>
      )}

      {/* Enrollments table */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : enrollments.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No students enrolled yet"
          description="Use the button above to enroll students in this course."
        />
      ) : (
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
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
              {enrollments.map(e => {
                const inv = invoices[e.id]
                return (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.students?.profiles?.full_name || '—'}</TableCell>
                    <TableCell className="text-gray-500 text-xs font-mono">{e.students?.enrollment_number || '—'}</TableCell>
                    <TableCell className="text-gray-500 text-xs">{new Date(e.enrolled_at).toLocaleDateString()}</TableCell>
                    <TableCell>
                      {inv ? (
                        <div className="space-y-1">
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${PAYMENT_STATUS_STYLES[inv.status]}`}>
                            {inv.status === 'pending' ? 'Pending' : inv.status === 'verified' ? '✓ Verified' : '✗ Rejected'}
                          </span>
                          <div className="text-xs text-gray-500">
                            <span className="capitalize">{inv.payment_method}</span> · TXN: <span className="font-mono">{inv.transaction_id}</span>
                          </div>
                          <div className="text-xs text-gray-400">Rs. {inv.amount} · {inv.invoice_number}</div>
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">{e.payment_ref || '—'}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${STATUS_STYLES[e.status] || 'bg-gray-100 text-gray-600'}`}>
                        {e.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-gray-500 text-xs">
                      {(() => {
                        const cert = certificates[e.students?.id]
                        if (!cert) return <span className="text-gray-300">—</span>
                        return (
                          <div className="space-y-0.5">
                            <a
                              href={`/certificate/${cert.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-medium text-primary-600 hover:text-primary-700 underline underline-offset-2"
                            >
                              {cert.certificate_number}
                            </a>
                            <p className="text-xs text-gray-400">
                              {cert.student_name} · {new Date(cert.issued_at).toLocaleDateString()}
                            </p>
                            <span className={`text-xs font-medium ${cert.is_active ? 'text-green-600' : 'text-red-500'}`}>
                              {cert.is_active ? '✓ Active' : '✗ Revoked'}
                            </span>
                          </div>
                        )
                      })()}
                    </TableCell>
                    <TableCell className="text-gray-500 text-xs">{e.completed_at ? new Date(e.completed_at).toLocaleDateString() : '—'}</TableCell>
                    <TableCell>
                      <div className="flex gap-2 justify-end">
                        {e.status === 'pending' && (
                          <>
                            <Button variant="primary" size="sm" onClick={() => handleApprove(e.id)}>
                              ✓ Approve
                            </Button>
                            {inv ? (
                              <Button variant="destructive" size="sm" onClick={() => { setRejectingInvoice(inv); setRejectionReason('') }}>
                                Reject Payment
                              </Button>
                            ) : (
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => setConfirmAction({
                                  type: 'reject',
                                  id: e.id,
                                  title: 'Reject Enrollment',
                                  message: `Reject enrollment request for ${e.students?.full_name || 'this student'}?`
                                })}
                              >
                                Reject
                              </Button>
                            )}
                          </>
                        )}
                        {e.status === 'active' && (
                          <Button variant="outline" size="sm" onClick={() => handleMarkComplete(e.id)}>
                            ✓ Complete
                          </Button>
                        )}
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => setConfirmAction({
                            type: 'remove',
                            id: e.id,
                            title: 'Remove Enrollment',
                            message: `Remove enrollment record for ${e.students?.full_name || 'this student'}?`
                          })}
                        >
                          Remove
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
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
            <Button variant="destructive" size="sm" onClick={handleRejectPayment}>
              Reject Payment
            </Button>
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

      {/* Confirmation Dialog */}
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
