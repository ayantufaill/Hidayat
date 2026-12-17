/**
 * Certificate Service
 * Handles certificate generation, retrieval, and verification.
 */

import { supabase } from '../../../lib/supabase'

/**
 * Check if student is eligible for a certificate.
 */
export async function checkEligibility(studentId, courseId) {
  const { data } = await supabase.rpc('check_certificate_eligibility', {
    p_student_id: studentId,
    p_course_id: courseId,
  })
  return data === true
}

/**
 * Get (or issue) the caller's certificate for a completed course.
 * The server checks completion and fills in the name; the browser cannot
 * create certificates directly. Extra arguments are kept for older callers.
 */
export async function generateCertificate(_studentId, courseId) {
  const { data, error } = await supabase.rpc('issue_my_certificate', { p_course_id: courseId })
  if (error) throw error
  return data
}

/**
 * Get all certificates for a student.
 */
export async function getStudentCertificates(studentId) {
  const { data } = await supabase
    .from('certificates')
    .select('*')
    .eq('student_id', studentId)
    .eq('is_active', true)
    .order('issued_at', { ascending: false })

  return data || []
}

/**
 * Verify a certificate by its verification code (public).
 * Uses the secure HMAC-based verification RPC when available,
 * falls back to the legacy RPC otherwise.
 */
export async function verifyCertificate(verificationCode) {
  // Try the hardened HMAC-based verification first
  const { data: secureData, error: secureErr } = await supabase.rpc('verify_certificate_secure', {
    p_code: verificationCode,
  })

  if (!secureErr && secureData && secureData.length > 0) {
    const cert = secureData[0]
    return {
      valid: cert.valid,
      certificate_number: cert.certificate_number,
      student_name: cert.student_name,
      course_title: cert.course_title,
      instructor_name: cert.instructor_name,
      issued_at: cert.issued_at,
      is_active: cert.is_active,
      signature_valid: cert.signature_valid,
    }
  }

  // Fallback to legacy verification
  const { data } = await supabase.rpc('verify_certificate', {
    p_code: verificationCode,
  })

  if (data && data.length > 0) {
    return { valid: true, ...data[0] }
  }
  return { valid: false }
}

/**
 * Get a certificate by ID.
 */
export async function getCertificateById(certId) {
  const { data } = await supabase
    .from('certificates')
    .select('*')
    .eq('id', certId)
    .single()

  return data
}
