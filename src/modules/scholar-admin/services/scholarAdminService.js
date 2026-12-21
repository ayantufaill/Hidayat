import { createClient } from '@supabase/supabase-js'
import { supabase } from '../../../lib/supabase'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../../lib/env'

// Adding a scholar runs on the server (admin_add_scholar in
// sql/lms_screens_2026-12-21.sql). The browser only creates the login when
// the email has no account yet.

const READABLE_CODES = new Set(['42501', '22023'])
const GENERIC_ERROR = 'Something went wrong. Please try again.'

/**
 * @typedef {object} ScholarDetails
 * @property {string} email
 * @property {string} fullName
 * @property {'scholar'|'mufti'} role
 * @property {string} [title]
 * @property {string} [bio]
 * @property {string[]} [qualifications]
 * @property {string[]} [specializations]
 * @property {{email?: string, phone?: string, address?: string}} [contact]
 * @property {'active'|'inactive'} [employmentStatus]
 */

function toArgs(d) {
  return {
    p_email: d.email.trim(),
    p_full_name: d.fullName.trim(),
    p_role: d.role,
    p_title: d.title?.trim() || null,
    p_bio: d.bio?.trim() || null,
    p_qualifications: d.qualifications ?? [],
    p_specializations: d.specializations ?? [],
    p_contact: d.contact ?? {},
    p_employment_status: d.employmentStatus ?? 'active',
  }
}

async function callAddScholar(args) {
  try {
    const { data, error } = await supabase.rpc('admin_add_scholar', args)
    if (error) return { ok: false, error: READABLE_CODES.has(error.code) ? error.message : GENERIC_ERROR }
    return { ok: true, data }
  } catch {
    return { ok: false, error: GENERIC_ERROR }
  }
}

// A second client that keeps nothing in storage, so signing up the scholar
// never replaces the admin's own session in this browser.
function makeSignupClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'hidayat-scholar-signup' },
  })
}

async function createLogin(email, fullName, client) {
  try {
    const { error } = await client.auth.signUp({
      email,
      password: `${crypto.randomUUID()}Aa1!`,
      options: { data: { full_name: fullName } },
    })
    return error ? { ok: false, error: `Could not create the login: ${error.message}` } : { ok: true }
  } catch {
    return { ok: false, error: 'Could not create the login. Please try again.' }
  }
}

async function sendPasswordLink(email) {
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?type=recovery`,
    })
    return !error
  } catch {
    return false
  }
}

/**
 * Make an account a scholar or mufti, creating the login first if needed.
 * @param {ScholarDetails} details
 * @param {{ signupClient?: object }} [deps] for tests
 * @returns {Promise<{ok: true, data: {status: 'created'|'updated', newAccount: boolean, linkSent: boolean}} | {ok: false, error: string}>}
 */
export async function addScholar(details, { signupClient } = {}) {
  const args = toArgs(details)
  const first = await callAddScholar(args)
  if (!first.ok) return first
  if (first.data?.status !== 'no_account') {
    return { ok: true, data: { status: first.data.status, newAccount: false, linkSent: false } }
  }

  const login = await createLogin(args.p_email, args.p_full_name, signupClient ?? makeSignupClient())
  if (!login.ok) return login

  const second = await callAddScholar(args)
  if (!second.ok) return second
  if (second.data?.status === 'no_account') {
    return { ok: false, error: 'The login was created but is not ready yet. Please press Save again in a minute.' }
  }
  const linkSent = await sendPasswordLink(args.p_email)
  return { ok: true, data: { status: second.data.status, newAccount: true, linkSent } }
}
