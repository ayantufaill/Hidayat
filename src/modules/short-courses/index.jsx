import { useState, useEffect } from 'react'
import { Routes, Route, useNavigate, useParams, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { GraduationCap, Clock, PlusCircle, BarChart3, LayoutDashboard, Compass, ArrowLeft } from 'lucide-react'
import { useRole } from '../../app/RoleProvider'
import { supabase } from '../../lib/supabase'
import { CourseList } from './CourseList'
import { CourseForm } from './CourseForm'
import { EnrollmentView } from './EnrollmentView'
import { RevenueView } from './RevenueView'
import { AdminCourseReview } from './AdminCourseReview'
import { StudentCourseList } from './StudentCourseList'
import { StudentCourseView } from './StudentCourseView'
import { StudentDashboard } from './StudentDashboard'
import { AdminCourseManager } from './components/AdminCourseManager'
import { Button, Spinner, cn } from '../../shared/ui'

// ─── Student Home (Dashboard & Browse) ───────────────────────
function StudentShortCourses({ defaultTab }) {
  const { role } = useRole()
  const navigate = useNavigate()
  const [tab, setTab] = useState(defaultTab || (role ? 'dashboard' : 'browse'))

  useEffect(() => {
    if (defaultTab) setTab(defaultTab)
  }, [defaultTab])

  const tabs = role ? [
    { key: 'dashboard', label: 'My Dashboard', icon: LayoutDashboard },
    { key: 'browse', label: 'Browse Courses', icon: Compass },
  ] : [
    { key: 'browse', label: 'Browse Courses', icon: Compass },
  ]

  const handleTabChange = (key) => {
    setTab(key)
    navigate(`/short-courses/${key}`)
  }

  return (
    <div className="space-y-6">
      {/* Header with modern tab navigation */}
      <div className="bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-2xl p-4 sm:p-6 shadow-xs transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-medium text-neutral-900 dark:text-white tracking-tight flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-emerald-400 flex items-center justify-center border border-primary-100 dark:border-emerald-900/30">
                <GraduationCap className="w-4 h-4" />
              </span>
              Short Courses & LMS
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
              Explore online modules, track your study progress, and obtain verified certificates
            </p>
          </div>

          {/* Tab Switcher */}
          {tabs.length > 1 && (
            <div className="flex items-center gap-1.5 p-1 bg-neutral-100/80 dark:bg-[#14221b] rounded-xl border border-neutral-200/60 dark:border-[#1a2e23] self-start sm:self-auto">
              {tabs.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => handleTabChange(key)}
                  className={cn(
                    'flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-ui duration-150 cursor-pointer',
                    tab === key
                      ? 'bg-white dark:bg-primary-600 text-neutral-900 dark:text-white shadow-xs font-semibold'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                  )}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {tab === 'dashboard' ? (
        <StudentDashboard
          onSelectCourse={(course) => navigate(`/short-courses/${course.id}`)}
          onBrowseCourses={() => handleTabChange('browse')}
        />
      ) : (
        <StudentCourseList
          onSelectCourse={(course) => navigate(`/short-courses/${course.id}`)}
        />
      )}
    </div>
  )
}

// ─── Admin Home ──────────────────────────────────────────────
function AdminShortCourses() {
  const navigate = useNavigate()

  const tabs = [
    { key: 'courses', label: 'All Courses', icon: GraduationCap, path: '/short-courses' },
    { key: 'pending', label: 'Pending Approval', icon: Clock, path: '/short-courses/pending' },
    { key: 'create', label: 'Create Course', icon: PlusCircle, path: '/short-courses/create' },
    { key: 'revenue', label: 'Revenue & Analytics', icon: BarChart3, path: '/short-courses/revenue' },
  ]

  return (
    <div className="space-y-6">
      {/* Header Container */}
      <div className="bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-2xl p-4 sm:p-6 shadow-xs transition-colors">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-medium text-neutral-900 dark:text-white tracking-tight flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-emerald-400 flex items-center justify-center border border-primary-100 dark:border-emerald-900/30">
                <GraduationCap className="w-4 h-4" />
              </span>
              Short Courses Management
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
              Curate, review, approve and monitor interactive Islamic courses and student progress
            </p>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-1 p-1 bg-neutral-100/80 dark:bg-[#14221b] rounded-xl border border-neutral-200/60 dark:border-[#1a2e23] overflow-x-auto custom-scrollbar">
            {tabs.map(({ key, label, icon: Icon, path }) => (
              <button
                key={key}
                onClick={() => navigate(path)}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-ui duration-150 whitespace-nowrap cursor-pointer',
                  key === 'courses'
                    ? 'bg-white dark:bg-primary-600 text-neutral-900 dark:text-white shadow-xs font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <CourseList
        onSelectCourse={(course) => navigate(`/short-courses/manage/${course.id}`)}
        onEditCourse={(course) => navigate(`/short-courses/edit/${course.id}`)}
      />
    </div>
  )
}

// ─── Scholar Home ────────────────────────────────────────────
function ScholarShortCourses() {
  const navigate = useNavigate()

  const tabs = [
    { key: 'courses', label: 'My Courses', icon: GraduationCap, path: '/short-courses' },
    { key: 'create', label: 'Create Course', icon: PlusCircle, path: '/short-courses/create' },
  ]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-2xl p-4 sm:p-6 shadow-xs transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-medium text-neutral-900 dark:text-white tracking-tight flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-emerald-400 flex items-center justify-center border border-primary-100 dark:border-emerald-900/30">
                <GraduationCap className="w-4 h-4" />
              </span>
              Scholar Course Portal
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
              Create curriculum, upload lessons, manage enrolled students, and publish quizzes
            </p>
          </div>

          <div className="flex items-center gap-1.5 p-1 bg-neutral-100/80 dark:bg-[#14221b] rounded-xl border border-neutral-200/60 dark:border-[#1a2e23] self-start sm:self-auto">
            {tabs.map(({ key, label, icon: Icon, path }) => (
              <button
                key={key}
                onClick={() => navigate(path)}
                className={cn(
                  'flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-ui duration-150 cursor-pointer',
                  key === 'courses'
                    ? 'bg-white dark:bg-primary-600 text-neutral-900 dark:text-white shadow-xs font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                )}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <CourseList
        onSelectCourse={(course) => navigate(`/short-courses/enrollment/${course.id}`)}
        onEditCourse={(course) => navigate(`/short-courses/edit/${course.id}`)}
      />
    </div>
  )
}

// ─── Sub-route Component Wrappers ─────────────────────────────
function CourseManageRoute() {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const { userId } = useRole()
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    const load = async () => {
      setLoading(true)
      const { data } = await supabase.from('short_courses').select('*').eq('id', courseId).maybeSingle()
      if (mounted) {
        setCourse(data)
        setLoading(false)
      }
    }
    load()
    return () => { mounted = false }
  }, [courseId])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size="lg" />
      </div>
    )
  }

  if (!course) {
    return (
      <div className="bg-red-50 text-red-700 p-8 rounded-2xl text-center space-y-4 max-w-lg mx-auto">
        <p className="font-semibold text-base">Course not found</p>
        <Button variant="outline" size="sm" onClick={() => navigate('/short-courses')}>
          ← Back to Courses
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AdminCourseManager
        course={course}
        userId={userId}
        onBack={() => navigate('/short-courses')}
        onEditCourse={(c) => navigate(`/short-courses/edit/${c.id}`)}
      />
    </div>
  )
}

function CourseEditRoute() {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    const load = async () => {
      setLoading(true)
      const { data } = await supabase.from('short_courses').select('*').eq('id', courseId).maybeSingle()
      if (mounted) {
        setCourse(data)
        setLoading(false)
      }
    }
    load()
    return () => { mounted = false }
  }, [courseId])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size="lg" />
      </div>
    )
  }

  if (!course) {
    return (
      <div className="bg-red-50 text-red-700 p-8 rounded-2xl text-center space-y-4 max-w-lg mx-auto">
        <p className="font-semibold text-base">Course not found</p>
        <Button variant="outline" size="sm" onClick={() => navigate('/short-courses')}>
          ← Back to Courses
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/short-courses')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Back to Courses
        </Button>
      </div>
      <CourseForm
        editCourse={course}
        onComplete={() => navigate('/short-courses')}
      />
    </div>
  )
}

function CourseEnrollmentRoute() {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    const load = async () => {
      setLoading(true)
      const { data } = await supabase.from('short_courses').select('*').eq('id', courseId).maybeSingle()
      if (mounted) {
        setCourse(data)
        setLoading(false)
      }
    }
    load()
    return () => { mounted = false }
  }, [courseId])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size="lg" />
      </div>
    )
  }

  if (!course) {
    return (
      <div className="bg-red-50 text-red-700 p-8 rounded-2xl text-center space-y-4 max-w-lg mx-auto">
        <p className="font-semibold text-base">Course not found</p>
        <Button variant="outline" size="sm" onClick={() => navigate('/short-courses')}>
          ← Back to Courses
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <EnrollmentView
        course={course}
        onBack={() => navigate('/short-courses')}
      />
    </div>
  )
}

function CourseCreateRoute() {
  const navigate = useNavigate()
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/short-courses')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Back to Courses
        </Button>
      </div>
      <CourseForm onComplete={() => navigate('/short-courses')} />
    </div>
  )
}

function AdminPendingRoute() {
  const navigate = useNavigate()
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/short-courses')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Back to Courses
        </Button>
      </div>
      <AdminCourseReview />
    </div>
  )
}

function AdminRevenueRoute() {
  const navigate = useNavigate()
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/short-courses')}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          Back to Courses
        </Button>
      </div>
      <RevenueView />
    </div>
  )
}

function ShortCoursesHome({ defaultTab }) {
  const { role } = useRole()
  if (role === 'admin') return <AdminShortCourses />
  if (role === 'scholar' || role === 'teacher' || role === 'mufti') return <ScholarShortCourses />
  return <StudentShortCourses defaultTab={defaultTab} />
}

// ─── Root Short Courses Router ────────────────────────────────
export default function ShortCoursesModule() {
  return (
    <Routes>
      {/* Management / Action sub-routes */}
      <Route path="manage/:courseId" element={<CourseManageRoute />} />
      <Route path="edit/:courseId" element={<CourseEditRoute />} />
      <Route path="enrollment/:courseId" element={<CourseEnrollmentRoute />} />
      <Route path="create" element={<CourseCreateRoute />} />
      <Route path="pending" element={<AdminPendingRoute />} />
      <Route path="revenue" element={<AdminRevenueRoute />} />

      {/* Course Viewing Sub-Routes (URL: /short-courses/:courseId and /short-courses/:courseId/:lectureId) */}
      <Route path=":courseId/:lectureId" element={<StudentCourseView />} />
      <Route path=":courseId" element={<StudentCourseView />} />

      {/* Catalog & Dashboard routes */}
      <Route path="browse" element={<ShortCoursesHome defaultTab="browse" />} />
      <Route path="dashboard" element={<ShortCoursesHome defaultTab="dashboard" />} />
      <Route index element={<ShortCoursesHome />} />
    </Routes>
  )
}
