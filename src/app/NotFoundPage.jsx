import { Link, useLocation } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'

const LINKS = [
  { to: '/', label: 'Home' },
  { to: '/darul-ifta', label: 'Fatwas' },
  { to: '/short-courses', label: 'Courses' },
  { to: '/contact', label: 'Contact us' },
]

/** Shown for any address the site does not have, instead of jumping home. */
export default function NotFoundPage() {
  const { pathname } = useLocation()

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4 py-16">
      <Helmet>
        <title>Page not found | Hidayat</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="max-w-md text-center">
        <p className="text-sm font-medium text-primary-700 dark:text-primary-400">404</p>
        <h1 className="mt-2 text-2xl font-semibold text-neutral-900 dark:text-neutral-100">Page not found</h1>
        <p className="mt-3 text-neutral-600 dark:text-neutral-400">
          We could not find <code className="break-all rounded bg-neutral-100 px-1.5 py-0.5 text-sm dark:bg-neutral-800">{pathname}</code>.
          It may have moved, or the link may be mistyped.
        </p>
        <nav aria-label="Main sections" className="mt-8 flex flex-wrap justify-center gap-3">
          {LINKS.map(({ to, label }, i) => (
            <Link
              key={to}
              to={to}
              className={
                i === 0
                  ? 'rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2'
                  : 'rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800'
              }
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  )
}
