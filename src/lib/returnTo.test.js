import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { sanitizeReturnTo, rememberReturnTo, consumeReturnTo, loginUrlFor } from './returnTo'

describe('sanitizeReturnTo', () => {
  it('accepts same-site paths with query strings', () => {
    expect(sanitizeReturnTo('/short-courses/abc?enroll=1')).toBe('/short-courses/abc?enroll=1')
  })

  it.each([
    ['absolute URL', 'https://evil.com'],
    ['protocol-relative URL', '//evil.com/x'],
    ['backslash trick', '/\\evil.com'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['relative path', 'dashboard'],
    ['control characters', '/a\nb'],
    ['login loop', '/login?returnTo=/x'],
    ['auth callback', '/auth/callback'],
    ['empty', ''],
    ['non-string', 42],
  ])('rejects %s', (_label, value) => {
    expect(sanitizeReturnTo(value)).toBeNull()
  })

  it('rejects overly long paths', () => {
    expect(sanitizeReturnTo('/' + 'a'.repeat(600))).toBeNull()
  })
})

describe('remember / consume', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.useRealTimers())

  it('returns the remembered path once', () => {
    rememberReturnTo('/short-courses/abc?enroll=1')
    expect(consumeReturnTo()).toBe('/short-courses/abc?enroll=1')
    expect(consumeReturnTo()).toBeNull()
  })

  it('ignores unsafe paths', () => {
    rememberReturnTo('https://evil.com')
    expect(consumeReturnTo()).toBeNull()
  })

  it('expires after a day', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T10:00:00Z'))
    rememberReturnTo('/short-courses/abc')
    vi.setSystemTime(new Date('2026-12-19T10:00:01Z'))
    expect(consumeReturnTo()).toBeNull()
  })

  it('survives corrupt storage', () => {
    localStorage.setItem('hidayat_return_to', '{not json')
    expect(consumeReturnTo()).toBeNull()
  })
})

describe('loginUrlFor', () => {
  it('encodes the path', () => {
    expect(loginUrlFor('/short-courses/abc?enroll=1')).toBe('/login?returnTo=%2Fshort-courses%2Fabc%3Fenroll%3D1')
  })

  it('falls back to plain login for unsafe paths', () => {
    expect(loginUrlFor('//evil.com')).toBe('/login')
  })
})
