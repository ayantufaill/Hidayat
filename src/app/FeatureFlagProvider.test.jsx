import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { FeatureFlagProvider, useFeatureFlags } from './FeatureFlagProvider'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => {
  const mockSubscription = { unsubscribe: vi.fn() }
  return {
    supabase: {
      from: vi.fn(() => ({
        select: vi.fn().mockResolvedValue({ data: [] }),
      })),
      channel: vi.fn(() => ({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn().mockReturnValue({}),
      })),
      removeChannel: vi.fn(),
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: mockSubscription } })),
        signInWithPassword: vi.fn(),
        signOut: vi.fn(),
      },
    },
  }
})

// Test component that uses the feature flags context
function TestComponent() {
  const { flags, loading } = useFeatureFlags()
  return (
    <div>
      <div data-testid="loading">{loading ? 'loading' : 'loaded'}</div>
      <div data-testid="dars_e_nizami">{flags.dars_e_nizami ? 'enabled' : 'disabled'}</div>
      <div data-testid="hifz">{flags.hifz ? 'enabled' : 'disabled'}</div>
      <div data-testid="nazra">{flags.nazra ? 'enabled' : 'disabled'}</div>
      <div data-testid="short_courses">{flags.short_courses ? 'enabled' : 'disabled'}</div>
      <div data-testid="darul_ifta">{flags.darul_ifta ? 'enabled' : 'disabled'}</div>
      <div data-testid="research_center">{flags.research_center ? 'enabled' : 'disabled'}</div>
      <div data-testid="wazifa">{flags.wazifa ? 'enabled' : 'disabled'}</div>
      <div data-testid="student_reports">{flags.student_reports ? 'enabled' : 'disabled'}</div>
    </div>
  )
}

describe('FeatureFlagProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should fetch all feature flags on initialization', async () => {
    // Mock the select query
    const mockSelect = vi.fn().mockResolvedValue({
      data: [
        { module: 'dars_e_nizami', enabled: true },
        { module: 'hifz', enabled: false },
        { module: 'nazra', enabled: true },
        { module: 'short_courses', enabled: true },
        { module: 'darul_ifta', enabled: false },
        { module: 'research_center', enabled: true },
        { module: 'wazifa', enabled: true },
        { module: 'student_reports', enabled: false },
      ],
    })

    vi.mocked(supabase.from).mockReturnValue({
      select: mockSelect,
    })

    // Mock the channel subscription
    const mockOn = vi.fn().mockReturnThis()
    const mockSubscribe = vi.fn().mockReturnValue({})
    const mockChannel = {
      on: mockOn,
      subscribe: mockSubscribe,
    }

    vi.mocked(supabase.channel).mockReturnValue(mockChannel)

    render(
      <FeatureFlagProvider>
        <TestComponent />
      </FeatureFlagProvider>
    )

    // Wait for flags to be loaded
    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('loaded')
    })

    // Verify flags are set correctly
    expect(screen.getByTestId('dars_e_nizami')).toHaveTextContent('enabled')
    expect(screen.getByTestId('hifz')).toHaveTextContent('disabled')
    expect(screen.getByTestId('nazra')).toHaveTextContent('enabled')
    expect(screen.getByTestId('short_courses')).toHaveTextContent('enabled')
    expect(screen.getByTestId('darul_ifta')).toHaveTextContent('disabled')
    expect(screen.getByTestId('research_center')).toHaveTextContent('enabled')
    expect(screen.getByTestId('wazifa')).toHaveTextContent('enabled')
    expect(screen.getByTestId('student_reports')).toHaveTextContent('disabled')
  })

  it('should keep every module enabled when no flag rows are returned', async () => {
    // Mock the select query to return empty data
    const mockSelect = vi.fn().mockResolvedValue({
      data: [],
    })

    vi.mocked(supabase.from).mockReturnValue({
      select: mockSelect,
    })

    // Mock the channel subscription
    const mockOn = vi.fn().mockReturnThis()
    const mockSubscribe = vi.fn().mockReturnValue({})
    const mockChannel = {
      on: mockOn,
      subscribe: mockSubscribe,
    }

    vi.mocked(supabase.channel).mockReturnValue(mockChannel)

    render(
      <FeatureFlagProvider>
        <TestComponent />
      </FeatureFlagProvider>
    )

    // Wait for flags to be loaded
    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('loaded')
    })

    // With no rows in feature_flags, every module stays on: the defaults were
    // switched to enabled on 2026-10-07 (commit 282c9fd) so the site works without flag rows.
    expect(screen.getByTestId('dars_e_nizami')).toHaveTextContent('enabled')
    expect(screen.getByTestId('hifz')).toHaveTextContent('enabled')
    expect(screen.getByTestId('nazra')).toHaveTextContent('enabled')
    expect(screen.getByTestId('short_courses')).toHaveTextContent('enabled')
    expect(screen.getByTestId('darul_ifta')).toHaveTextContent('enabled')
    expect(screen.getByTestId('research_center')).toHaveTextContent('enabled')
    expect(screen.getByTestId('wazifa')).toHaveTextContent('enabled')
    expect(screen.getByTestId('student_reports')).toHaveTextContent('enabled')
  })
})
