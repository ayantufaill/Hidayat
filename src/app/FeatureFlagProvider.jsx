import { createContext, useContext, useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

const defaultFlags = {
  dars_e_nizami: true,
  hifz: true,
  nazra: true,
  short_courses: true,
  darul_ifta: true,
  research_center: true,
  wazifa: true,
  student_reports: true,
}

const FeatureFlagContext = createContext({
  flags: defaultFlags,
  loading: true,
})

export function FeatureFlagProvider({ children }) {
  const [flags, setFlags] = useState(defaultFlags)
  const [loading, setLoading] = useState(true)
  const initializedRef = useRef(false)

  const fetchFlags = async (showLoading = false) => {
    if (showLoading) setLoading(true)
    const { data } = await supabase
      .from('feature_flags')
      .select('module, enabled')

    if (data) {
      const mapped = data.reduce((acc, row) => {
        acc[row.module] = row.enabled
        return acc
      }, {})
      setFlags((prev) => ({ ...prev, ...mapped }))
    }
    setLoading(false)
    initializedRef.current = true
  }

  useEffect(() => {
    // Initial fetch — show loading only the first time
    fetchFlags(true)

    // Re-fetch silently on login/logout only. Token refreshes (hourly for
    // every signed-in visitor) and the initial session event do not change
    // what the flags are.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (!initializedRef.current) return
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') fetchFlags(false)
    })

    // Realtime subscription for live updates
    const channel = supabase
      .channel('feature_flags_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'feature_flags' },
        (payload) => {
          const row = payload.new
          if (row?.module) {
            setFlags((prev) => ({
              ...prev,
              [row.module]: row.enabled,
            }))
          }
        },
      )
      .subscribe()

    return () => {
      subscription.unsubscribe()
      supabase.removeChannel(channel)
    }
  }, [])

  return (
    <FeatureFlagContext.Provider value={{ flags, loading }}>
      {children}
    </FeatureFlagContext.Provider>
  )
}

export function useFeatureFlags() {
  return useContext(FeatureFlagContext)
}
