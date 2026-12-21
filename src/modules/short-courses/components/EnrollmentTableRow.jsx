import { AlertTriangle } from 'lucide-react'
import { Button, TableRow, TableCell } from '../../../shared/ui'

const STATUS_STYLES = {
  pending: 'bg-yellow-100 text-yellow-700',
  active: 'bg-green-100 text-green-700',
  completed: 'bg-blue-100 text-blue-700',
  incomplete: 'bg-red-100 text-red-700',
}

const PAYMENT_STATUS_STYLES = {
  pending: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  verified: 'bg-green-100 text-green-700 border-green-200',
  rejected: 'bg-red-100 text-red-700 border-red-200',
}

const PAYMENT_LABELS = { pending: 'Pending', verified: '✓ Verified', rejected: '✗ Rejected' }

function PaymentCell({ invoice, paymentRef, duplicate }) {
  if (!invoice) return <span className="text-xs text-gray-400">{paymentRef || '—'}</span>
  return (
    <div className="space-y-1">
      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${PAYMENT_STATUS_STYLES[invoice.status]}`}>
        {PAYMENT_LABELS[invoice.status] || invoice.status}
      </span>
      <div className="text-xs text-gray-500">
        <span className="capitalize">{invoice.payment_method}</span> · TXN: <span className="font-mono">{invoice.transaction_id}</span>
      </div>
      <div className="text-xs text-gray-400">Rs. {invoice.amount} · {invoice.invoice_number}</div>
      {duplicate && (
        <div className="flex items-center gap-1 text-xs font-semibold text-red-600">
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          Transaction ID also used on another payment
        </div>
      )}
    </div>
  )
}

function CertificateCell({ certificate }) {
  if (!certificate) return <span className="text-gray-300">—</span>
  return (
    <div className="space-y-0.5">
      <a
        href={`/certificate/${certificate.id}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs font-medium text-primary-600 hover:text-primary-700 underline underline-offset-2"
      >
        {certificate.certificate_number}
      </a>
      <p className="text-xs text-gray-400">
        {certificate.student_name} · {new Date(certificate.issued_at).toLocaleDateString()}
      </p>
      <span className={`text-xs font-medium ${certificate.is_active ? 'text-green-600' : 'text-red-500'}`}>
        {certificate.is_active ? '✓ Active' : '✗ Revoked'}
      </span>
    </div>
  )
}

/**
 * One enrolment in the admin table.
 * @param {{ row: object, selected: boolean, onToggle: (id: string) => void,
 *   onApprove: (id: string) => void, onReject: (row: object) => void,
 *   onComplete: (id: string) => void, onRemove: (row: object) => void }} props
 */
export function EnrollmentTableRow({ row, selected, onToggle, onApprove, onReject, onComplete, onRemove }) {
  const name = row.students?.profiles?.full_name || '—'
  const isPending = row.status === 'pending'

  return (
    <TableRow>
      <TableCell className="w-8">
        {isPending && (
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-neutral-300 text-primary-600 focus:ring-primary-500"
            checked={selected}
            onChange={() => onToggle(row.id)}
            aria-label={`Select ${name}`}
          />
        )}
      </TableCell>
      <TableCell className="font-medium">{name}</TableCell>
      <TableCell className="text-gray-500 text-xs font-mono">{row.students?.enrollment_number || '—'}</TableCell>
      <TableCell className="text-gray-500 text-xs">{new Date(row.enrolled_at).toLocaleDateString()}</TableCell>
      <TableCell>
        <PaymentCell invoice={row.invoice} paymentRef={row.payment_ref} duplicate={row.duplicate_txn} />
      </TableCell>
      <TableCell>
        <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${STATUS_STYLES[row.status] || 'bg-gray-100 text-gray-600'}`}>
          {row.status}
        </span>
      </TableCell>
      <TableCell className="text-gray-500 text-xs"><CertificateCell certificate={row.certificate} /></TableCell>
      <TableCell className="text-gray-500 text-xs">{row.completed_at ? new Date(row.completed_at).toLocaleDateString() : '—'}</TableCell>
      <TableCell>
        <div className="flex gap-2 justify-end">
          {isPending && (
            <>
              <Button variant="primary" size="sm" onClick={() => onApprove(row.id)}>✓ Approve</Button>
              <Button variant="destructive" size="sm" onClick={() => onReject(row)}>
                {row.invoice ? 'Reject Payment' : 'Reject'}
              </Button>
            </>
          )}
          {row.status === 'active' && (
            <Button variant="outline" size="sm" onClick={() => onComplete(row.id)}>✓ Complete</Button>
          )}
          <Button variant="destructive" size="sm" onClick={() => onRemove(row)}>Remove</Button>
        </div>
      </TableCell>
    </TableRow>
  )
}
