import { lazy, Suspense } from 'react'
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom'
import { Heart } from 'lucide-react'
import { useLocalSavedFatwas } from './hooks/useLocalSavedFatwas'
import { useRole } from '../../app/RoleProvider'

// Code-split page components with React.lazy
const PlatformHomePage = lazy(() => import('./pages/PlatformHomePage'))
const SearchPage = lazy(() => import('./pages/EnterpriseSearchPage'))
const LegacySearchPage = lazy(() => import('./pages/SearchPage'))
const AllCategoriesPage = lazy(() => import('./pages/AllCategoriesPage'))
const CategoryPage = lazy(() => import('./pages/CategoryPage'))
const FatwaDetailPage = lazy(() => import('./pages/FatwaDetailPage'))
const BookmarksPage = lazy(() => import('./pages/BookmarksPage'))
const SavedFatwasPage = lazy(() => import('./pages/SavedFatwasPage'))
const SavedSearches = lazy(() => import('./pages/SavedSearches'))
const ModerationQueue = lazy(() => import('./pages/ModerationQueue'))
const SearchAnalytics = lazy(() => import('./pages/SearchAnalytics'))
const BulkImport = lazy(() => import('./pages/BulkImport'))

// Loading fallback shown while lazy chunks load — skeleton instead of blank
function PageLoader() {
  return (
    <div className="min-h-[60vh] px-4 py-8 max-w-6xl mx-auto">
      {/* Header skeleton */}
      <div className="h-8 w-64 bg-gray-200 rounded animate-pulse mb-4" />
      <div className="h-4 w-96 bg-gray-100 rounded animate-pulse mb-8" />
      {/* Content skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="bg-white rounded-xl border border-gray-200 p-5">
            <div className="h-4 bg-gray-200 rounded animate-pulse mb-3 w-3/4" />
            <div className="h-3 bg-gray-100 rounded animate-pulse mb-2 w-full" />
            <div className="h-3 bg-gray-100 rounded animate-pulse w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Fatwa Knowledge Platform module.
 * All routes are public (no auth wrapper needed).
 *
 * Route structure:
 *   /fatwas              → PlatformHomePage
 *   /fatwas/search       → SearchPage
 *   /fatwas/bookmarks    → BookmarksPage (requires auth)
 *   /fatwas/alerts       → SavedSearches (requires auth)
 *   /fatwas/moderation   → ModerationQueue (admin/mufti)
 *   /fatwas/analytics    → SearchAnalytics (admin)
 *   /fatwas/import       → BulkImport (admin)
 *   /fatwas/category/:cat1            → CategoryPage (level 1)
 *   /fatwas/category/:cat1/:cat2      → CategoryPage (level 2)
 *   /fatwas/category/:cat1/:cat2/:cat3 → CategoryPage (level 3)
 *   /fatwas/:slug        → FatwaDetailPage
 */
export default function FatwaPlatformModule() {
  return (
    <div className="fatwa-platform max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8">
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route index element={<PlatformHomePage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="search/legacy" element={<LegacySearchPage />} />
          <Route path="bookmarks" element={<BookmarksPage />} />
          <Route path="saved" element={<SavedFatwasPage />} />
          <Route path="alerts" element={<SavedSearches />} />
          <Route path="moderation" element={<RequireRole roles={['admin', 'mufti']}><ModerationQueue /></RequireRole>} />
          <Route path="analytics" element={<RequireRole roles={['admin']}><SearchAnalytics /></RequireRole>} />
          <Route path="import" element={<RequireRole roles={['admin']}><BulkImport /></RequireRole>} />
          <Route path="categories" element={<AllCategoriesPage />} />
          {/* Old address still linked from outside the site */}
          <Route path="browse" element={<Navigate to="../categories" replace />} />
          <Route path="category/:cat1" element={<CategoryPage />} />
          <Route path="category/:cat1/:cat2" element={<CategoryPage />} />
          <Route path="category/:cat1/:cat2/:cat3" element={<CategoryPage />} />
          <Route path="id/:id" element={<FatwaDetailPage />} />
          <Route path=":slug" element={<FatwaDetailPage />} />
        </Routes>
      </Suspense>
      <FloatingSavedButton />
    </div>
  )
}

/**
 * Shows staff pages only to the listed roles. The database policies are the
 * real protection; this keeps visitors from landing on a broken admin screen.
 */
function RequireRole({ roles, children }) {
  const { role, loading } = useRole() || {}
  if (loading) return <PageLoader />
  if (!roles.includes(role)) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center text-center px-4">
        <p className="text-base text-neutral-700 mb-2">This page is for Darul Ifta staff.</p>
        <Link to="/fatwas" className="text-sm text-primary-600 hover:underline">Back to fatwas</Link>
      </div>
    )
  }
  return children
}

/**
 * Floating "Saved" pill — shows in the bottom-left corner on all fatwa pages
 * when the user has at least one saved fatwa. Tapping it navigates to /saved.
 * Hidden when already on the saved page.
 */
function FloatingSavedButton() {
  const { count } = useLocalSavedFatwas()
  const location = useLocation()

  // Hide on the saved page itself
  if (count === 0 || location.pathname.endsWith('/saved')) return null

  // Determine the correct base path from the current URL
  const basePath = location.pathname.startsWith('/darul-iftaa') ? '/darul-iftaa'
    : location.pathname.startsWith('/darul-ifta') ? '/darul-ifta'
    : '/fatwas'

  return (
    <Link
      to={`${basePath}/saved`}
      className="fixed bottom-6 left-6 z-50 flex items-center gap-2 bg-white border border-red-200 text-red-600 px-4 py-2.5 rounded-full shadow-lg hover:shadow-xl hover:bg-red-50 transition-ui group"
      title="View saved fatwas"
    >
      <Heart size={18} fill="currentColor" className="transition-transform" />
      <span className="text-sm font-semibold">{count}</span>
      <span className="text-xs text-gray-500 hidden sm:inline">Saved</span>
    </Link>
  )
}
