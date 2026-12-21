import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../lib/supabase', () => ({
  supabase: { rpc: vi.fn(), auth: { resetPasswordForEmail: vi.fn(), signUp: vi.fn() } },
}))
vi.mock('../../../lib/env', () => ({ SUPABASE_URL: 'http://x', SUPABASE_ANON_KEY: 'k' }))

import { supabase } from '../../../lib/supabase'
import { addScholar } from './scholarAdminService'

const details = {
  email: ' Mufti@Example.pk ', fullName: ' Mufti Ahmad ', role: 'mufti', title: 'Mufti',
  qualifications: ['Takhassus'], specializations: ['Fiqh'], contact: { phone: '0300' }, employmentStatus: 'active',
}
const signupClient = { auth: { signUp: vi.fn() } }

beforeEach(() => {
  vi.clearAllMocks()
  supabase.auth.resetPasswordForEmail.mockResolvedValue({ error: null })
  signupClient.auth.signUp.mockResolvedValue({ data: {}, error: null })
})

describe('addScholar', () => {
  it('promotes an existing account without creating a login', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'created' }, error: null })
    const res = await addScholar(details, { signupClient })
    expect(supabase.rpc).toHaveBeenCalledWith('admin_add_scholar', expect.objectContaining({
      p_email: 'Mufti@Example.pk', p_full_name: 'Mufti Ahmad', p_role: 'mufti', p_specializations: ['Fiqh'],
    }))
    expect(signupClient.auth.signUp).not.toHaveBeenCalled()
    expect(res).toEqual({ ok: true, data: { status: 'created', newAccount: false, linkSent: false } })
  })

  it('creates the login on the separate client, never with a role, then retries', async () => {
    supabase.rpc
      .mockResolvedValueOnce({ data: { status: 'no_account' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'created' }, error: null })
    const res = await addScholar(details, { signupClient })
    expect(supabase.auth.signUp).not.toHaveBeenCalled()
    const signUpArgs = signupClient.auth.signUp.mock.calls[0][0]
    expect(signUpArgs.email).toBe('Mufti@Example.pk')
    expect(signUpArgs.options.data).toEqual({ full_name: 'Mufti Ahmad' })
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('Mufti@Example.pk', expect.any(Object))
    expect(res).toEqual({ ok: true, data: { status: 'created', newAccount: true, linkSent: true } })
  })

  it('reports when the password email could not be sent', async () => {
    supabase.rpc
      .mockResolvedValueOnce({ data: { status: 'no_account' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'created' }, error: null })
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ error: { message: 'rate limit' } })
    const res = await addScholar(details, { signupClient })
    expect(res.data.linkSent).toBe(false)
  })

  it('stops if the login cannot be created', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: { status: 'no_account' }, error: null })
    signupClient.auth.signUp.mockResolvedValue({ data: null, error: { message: 'Password too weak' } })
    const res = await addScholar(details, { signupClient })
    expect(res).toEqual({ ok: false, error: 'Could not create the login: Password too weak' })
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  it('shows readable server refusals and hides others', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'This email belongs to an admin account. Its role was not changed.' } })
    expect((await addScholar(details, { signupClient })).error).toMatch(/admin account/)
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'internal detail' } })
    expect((await addScholar(details, { signupClient })).error).not.toMatch(/internal/)
  })

  it('asks to retry if the new login is still not found', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'no_account' }, error: null })
    const res = await addScholar(details, { signupClient })
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/Save again/)
  })
})
