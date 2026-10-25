import { useState, useEffect } from 'react'
import { Routes, Route, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ScholarSearch } from './ScholarSearch'
import { ScholarProfile } from './ScholarProfile'
import { ScholarForm } from './ScholarForm'
import { Tabs, PageWrapper, PageHeader, Button, Spinner } from '../../shared/ui'

function ScholarAdminHome() {
  const navigate = useNavigate()

  const tabItems = [
    {
      label: 'Search & Manage',
      content: <ScholarSearch onSelectScholar={s => navigate(`/scholar-admin/${s.id}`)} />,
    },
    {
      label: 'Add Scholar',
      content: <ScholarForm onComplete={() => navigate('/scholar-admin')} />,
    },
  ]

  return (
    <PageWrapper>
      <PageHeader title="Scholar & Teacher Management" subtitle="Manage faculty profiles and assignments" />
      <Tabs items={tabItems} />
    </PageWrapper>
  )
}

function ScholarProfileRoute() {
  const { scholarId } = useParams()
  const navigate = useNavigate()
  const [scholar, setScholar] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    const loadScholar = async () => {
      setLoading(true)
      try {
        const { data } = await supabase
          .from('scholars')
          .select('*, profiles(full_name)')
          .eq('id', scholarId)
          .maybeSingle()

        if (mounted) {
          setScholar(data)
          setLoading(false)
        }
      } catch (err) {
        console.error('Failed to load scholar:', err)
        if (mounted) setLoading(false)
      }
    }
    loadScholar()
    return () => { mounted = false }
  }, [scholarId])

  if (loading) {
    return (
      <PageWrapper>
        <div className="flex items-center justify-center py-24">
          <Spinner size="lg" />
        </div>
      </PageWrapper>
    )
  }

  if (!scholar) {
    return (
      <PageWrapper>
        <div className="bg-red-50 text-red-700 p-8 rounded-2xl text-center space-y-4 max-w-lg mx-auto">
          <p className="font-semibold text-base">Scholar profile not found</p>
          <Button variant="outline" size="sm" onClick={() => navigate('/scholar-admin')}>
            ← Back to Scholar Directory
          </Button>
        </div>
      </PageWrapper>
    )
  }

  return (
    <PageWrapper>
      <PageHeader
        title="Scholar & Teacher Profile"
        subtitle={`Faculty profile and assignment details for ${scholar.profiles?.full_name || 'Scholar'}`}
      />
      <ScholarProfile
        scholar={scholar}
        onBack={() => navigate('/scholar-admin')}
        onDeactivate={() => navigate('/scholar-admin')}
      />
    </PageWrapper>
  )
}

export default function ScholarAdminModule() {
  return (
    <Routes>
      <Route path=":scholarId" element={<ScholarProfileRoute />} />
      <Route index element={<ScholarAdminHome />} />
    </Routes>
  )
}
