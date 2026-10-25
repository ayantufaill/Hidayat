import { createContext, useContext, useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'

const RoleContext = createContext({
  role: null,
  userId: null,
  loading: true,
  signOut: async () => {},
})

export function RoleProvider({ children }) {
  const [role, setRole] = useState(null)
  const [userId, setUserId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [initialized, setInitialized] = useState(false)

  useEffect(() => {
    // Purge any lingering test keys from localStorage to prevent privilege tampering
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem('hidayat_test_role')
      }
    } catch {
      // ignore
    }

    // Load role from current Supabase session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        loadRole(session.user.id, true)
      } else {
        setRole(null)
        setUserId(null)
        setLoading(false)
        setInitialized(true)
      }
    }).catch(() => {
      setRole(null)
      setUserId(null)
      setLoading(false)
      setInitialized(true)
    })

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user) {
        setRole(null)
        setUserId(null)
        setLoading(false)
        return
      }
      if (session?.user) {
        // On token refresh or re-auth, reload role silently
        loadRole(session.user.id, !initialized)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function loadRole(uid, showLoading = false) {
    if (showLoading) setLoading(true)
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', uid)
        .single()

      if (error || !data?.role) {
        setRole(null)
        setUserId(uid)
      } else {
        setRole(data.role)
        setUserId(uid)
      }
    } catch {
      setRole(null)
      setUserId(null)
    } finally {
      setLoading(false)
      setInitialized(true)
    }
  }

  async function signOut() {
    await supabase.auth.signOut()
    setRole(null)
    setUserId(null)
  }

  return (
    <RoleContext.Provider value={{ role, userId, loading, signOut }}>
      {children}
    </RoleContext.Provider>
  )
}

export function useRole() {
  return useContext(RoleContext)
}
