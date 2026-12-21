import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { addScholar } from './services/scholarAdminService'
import { Button, Input, Label, Textarea, Badge, Spinner } from '../../shared/ui'

/**
 * Reusable tag list editor (qualifications, specializations)
 */
function TagListEditor({ label, placeholder, items, onChange }) {
  const [input, setInput] = useState('')

  const add = () => {
    const v = input.trim()
    if (v && !items.includes(v)) { onChange([...items, v]); setInput('') }
  }

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="flex gap-2 mb-2">
        <Input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), add())}
          placeholder={placeholder}
        />
        <Button type="button" variant="secondary" size="sm" onClick={add} className="flex-shrink-0">Add</Button>
      </div>
      {items.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {items.map((item, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 bg-neutral-100 text-primary-700 text-xs font-medium px-3 py-1 rounded-full">
              {item}
              <button type="button" onClick={() => onChange(items.filter((_, idx) => idx !== i))}
                className="text-gray-400 hover:text-red-600 leading-none">✕</button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * ScholarForm — Admin adds a scholar or mufti.
 *
 * The server function admin_add_scholar finds the account by email, sets its
 * role and saves the scholar details in one step (admin only). If the email
 * has no account yet, a login is created first and the scholar is emailed a
 * link to set their password. See services/scholarAdminService.js.
 */
export function ScholarForm({ onComplete }) {
  // Identity
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('scholar')   // scholar or mufti

  // Scholar-specific
  const [title, setTitle] = useState('')
  const [bio, setBio] = useState('')
  const [qualifications, setQualifications] = useState([])
  const [specializations, setSpecializations] = useState([])
  const [employmentStatus, setEmploymentStatus] = useState('active')

  // Contact
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [created, setCreated] = useState(null)   // { name, email, ref }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!fullName.trim() || !email.trim()) return
    setSaving(true); setError(null)

    const contact = {}
    if (email.trim()) contact.email = email.trim()
    if (phone.trim()) contact.phone = phone.trim()
    if (address.trim()) contact.address = address.trim()

    const res = await addScholar({
      email, fullName, role, title, bio, qualifications, specializations, contact, employmentStatus,
    })
    setSaving(false)
    if (!res.ok) { setError(res.error); return }
    setCreated({ name: fullName.trim(), email: email.trim(), ...res.data })
  }

  // ── Success screen ────────────────────────────────────────
  if (created) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-6 md:px-6 md:py-8 max-w-lg">
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6 text-center py-10">
          <CheckCircle2 className="w-10 h-10 mx-auto mb-4 text-primary-600" strokeWidth={1.5} />
          <h2 className="font-serif text-xl text-primary mb-2">{created.status === 'updated' ? 'Scholar Updated' : 'Scholar Added'}</h2>
          <p className="text-sm text-gray-600 mb-1">
            <span className="font-semibold">{created.name}</span> is now a {role === 'mufti' ? 'mufti' : 'scholar'}.
          </p>
          <p className="text-xs text-gray-400 mb-6">
            {!created.newAccount && <>They can sign in with their existing account (<span className="font-mono">{created.email}</span>).</>}
            {created.newAccount && created.linkSent && <>A link to set their password was sent to <span className="font-mono">{created.email}</span>.</>}
            {created.newAccount && !created.linkSent && <>Their login was created, but the password email could not be sent. Ask them to use "Forgot Password" on the login page with <span className="font-mono">{created.email}</span>.</>}
          </p>
          <div className="flex gap-3 justify-center">
            <Button variant="outline" onClick={() => { setCreated(null); setFullName(''); setEmail(''); setTitle(''); setBio(''); setQualifications([]); setSpecializations([]); setPhone(''); setAddress('') }}>Add Another</Button>
            <Button variant="primary" onClick={onComplete}>Done</Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-[1280px] mx-auto px-4 py-6 md:px-6 md:py-8 max-w-2xl">
      <div className="page-header">
        <h1 className="page-title">Add New Scholar</h1>
        <p className="page-subtitle">Create a scholar account. They will receive an email to set their password.</p>
      </div>

      {error && <div className="bg-red-50 text-red-700 rounded-lg p-4 text-sm mb-4">{error}</div>}

      <form onSubmit={handleSubmit} className="space-y-6">

        {/* ── Identity ── */}
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6">
          <h3 className="mb-4">Identity</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2 sm:col-span-2">
              <Label>Full Name <span className="text-red-600">*</span></Label>
              <Input value={fullName} onChange={e => setFullName(e.target.value)}
                placeholder="e.g. Sheikh Abdullah Al-Farouqi" required />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Email Address <span className="text-red-600">*</span></Label>
              <Input type="email" value={email} onChange={e => setEmail(e.target.value)}
                placeholder="scholar@institution.edu" required />
              <p className="text-xs text-gray-400 mt-1">Used for login. Scholar will receive a password-reset email.</p>
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <select className="h-10 w-full rounded-lg border border-neutral-200 px-3 text-sm shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500" value={role} onChange={e => setRole(e.target.value)}>
                <option value="scholar">Scholar</option>
                <option value="mufti">Mufti</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label>Employment Status</Label>
              <select className="h-10 w-full rounded-lg border border-neutral-200 px-3 text-sm shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500" value={employmentStatus} onChange={e => setEmploymentStatus(e.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
        </div>

        {/* ── Academic profile ── */}
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6">
          <h3 className="mb-4">Academic Profile</h3>
          <div className="space-y-2">
            <Label>Title / Honorific</Label>
            <Input value={title} onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Sheikh, Dr., Ustadh, Mufti" />
          </div>
          <div className="space-y-2 mt-4">
            <Label>Biography</Label>
            <Textarea rows={4} value={bio} onChange={e => setBio(e.target.value)}
              placeholder="A brief biography of the scholar's background and expertise…" />
          </div>
          <div className="mt-4">
            <TagListEditor
              label="Qualifications"
              placeholder="e.g. PhD Islamic Studies, Ijazah in Hadith — press Enter or Add"
              items={qualifications}
              onChange={setQualifications}
            />
          </div>
          <div className="mt-4">
            <TagListEditor
              label="Specializations"
              placeholder="e.g. Fiqh, Tafsir, Hadith, Aqeedah — press Enter or Add"
              items={specializations}
              onChange={setSpecializations}
            />
          </div>
        </div>

        {/* ── Contact ── */}
        <div className="bg-white border border-neutral-200 rounded-xl shadow-sm p-6">
          <h3 className="mb-4">Contact Information</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Phone</Label>
              <Input type="tel" value={phone} onChange={e => setPhone(e.target.value)}
                placeholder="+1 555 000 0000" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Address</Label>
              <Textarea rows={2} value={address} onChange={e => setAddress(e.target.value)}
                placeholder="Office or mailing address" />
            </div>
          </div>
        </div>

        {/* ── Actions ── */}
        <div className="flex gap-3">
          <Button type="submit" variant="primary" disabled={saving || !fullName.trim() || !email.trim()}>
            {saving ? 'Creating Scholar…' : 'Create Scholar'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onComplete}>Cancel</Button>
        </div>
      </form>
    </div>
  )
}
