import { useEffect, useRef, useState, useMemo } from 'react'
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Clock, ChevronDown, ChevronUp, ArrowLeft } from 'lucide-react'
import SEOHead from '../components/SEOHead'
import BreadcrumbNav from '../components/BreadcrumbNav'
import ReadingProgress from '../components/ReadingProgress'
import ShareButtons from '../components/ShareButtons'
import { RelatedFatwas } from '../components/RelatedFatwas'
import { FatwaCard } from '../components/FatwaCard'
import SaveFatwaButton from '../components/SaveFatwaButton'
import FatwaAnswerContent from '../components/FatwaAnswerContent'
import { useFatwaStore } from '../stores/fatwaStore'
import { useCategories, getCategoryPath } from '../hooks/useCategories'
import { useLocalSavedFatwas } from '../hooks/useLocalSavedFatwas'
import { calculateReadingTime } from '../utils/readingTime'
import { detectDirection } from '../utils/rtlDetection'
import { getRelatedFatwas } from '../utils/relatedFatwas'
import { prepareFatwaAnswer } from '../utils/answerContent'
import { fatwaPathSegment, idFromGeneratedSlug } from '../utils/slugGenerator'
import {
  generateFAQPageSchema,
  generateQAPageSchema,
  generateArticleSchema,
  generateBreadcrumbSchema,
  generateSEOTitle,
  truncateDescription,
} from '../utils/structuredData'
import { WhatsAppButton } from '../../../shared/WhatsAppButton'

const BASE_URL = 'https://hidayat.org'

/**
 * Extract headings from answer text for table of contents.
 * Looks for markdown-style headings (## Heading) or lines that appear to be headings.
 * @param {string} text
 * @returns {Array<{ id: string, text: string, level: number }>}
 */
function extractHeadings(text) {
  if (!text) return []
  const headings = []
  const lines = text.split('\n')
  for (const line of lines) {
    const match = line.match(/^(#{2,4})\s+(.+)$/)
    if (match) {
      const level = match[1].length
      const headingText = match[2].trim()
      const id = headingText
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
      headings.push({ id, text: headingText, level })
    }
  }
  return headings
}

/**
 * FatwaDetailPage — Full fatwa reading experience.
 *
 * Features:
 * - Reading progress bar (fixed top)
 * - Breadcrumb navigation
 * - Header: title, fatwa number, dar_ul_ifta badge
 * - Question section (visually distinct card)
 * - Answer section with "Read More" if >500 words
 * - Estimated reading time display
 * - Sticky sidebar with TOC on desktop (≥1024px), hidden on mobile
 * - Share buttons
 * - Related Fatwas section
 * - "More from this category" section
 * - SEOHead with fatwa-specific meta, OG, Twitter, JSON-LD
 * - RTL detection for Arabic/Urdu content
 * - Increment view count on page load
 * - 404 page for non-existent or unpublished slugs
 * - Semantic HTML with proper heading hierarchy
 */
export default function FatwaDetailPage() {
  const { slug, id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const contentRef = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [fatwa, setFatwa] = useState(null)

  const fetchFatwas = useFatwaStore((state) => state.fetchFatwas)
  const fatwas = useFatwaStore((state) => state.fatwas)
  const getFatwasByCategory = useFatwaStore((state) => state.getFatwasByCategory)
  const incrementView = useFatwaStore((state) => state.incrementView)
  const loading = useFatwaStore((state) => state.loading)

  const { tree } = useCategories()
  const localSaved = useLocalSavedFatwas()
  const fetchAttempted = useRef(false)

  // Fetch home data (for categories tree)
  useEffect(() => {
    fetchFatwas()
  }, [fetchFatwas])

  // Try to find fatwa from local state or fetch on-demand (runs once per slug/id)
  useEffect(() => {
    if (!slug && !id) return

    // Reset state for new param
    fetchAttempted.current = false
    setFatwa(null)
    setNotFound(false)

    const state = useFatwaStore.getState()

    // Old shared links of the form /fatwas/fatwa-<32 hex> carry the uuid.
    const lookupId = id || idFromGeneratedSlug(slug)

    // Exact ID lookup path (reliable — no title collisions)
    if (lookupId) {
      // List rows carry no answer; only reuse a fully loaded fatwa.
      const local = state.fatwas.find(f => String(f.id) === String(lookupId) && typeof f.response_text === 'string')
      if (local) { setFatwa(local); return }
      fetchAttempted.current = true
      state.fetchFatwaById(lookupId).then(result => {
        if (result) setFatwa(result)
        else setNotFound(true)
      })
      return
    }

    // Slug lookup path
    const found = state.getFatwaBySlug(slug)
    if (found) {
      setFatwa(found)
      return
    }

    fetchAttempted.current = true
    state.fetchFatwaBySlug(slug).then(result => {
      if (result) {
        setFatwa(result)
      } else {
        setNotFound(true)
      }
    })
  }, [slug, id])

  // Increment view count once when fatwa is found
  useEffect(() => {
    if (fatwa && fatwa.id) {
      incrementView(fatwa.id)
    }
    // Only run once when fatwa is first resolved
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fatwa?.id])

  // Sanitize, structure, and classify the answer once per fatwa.
  const answerContent = useMemo(
    () => prepareFatwaAnswer(fatwa?.response_text, 500),
    [fatwa?.response_text]
  )
  const showReadMore = answerContent.wordCount > 500
  const readingTime = useMemo(
    () =>
      calculateReadingTime(
        `${fatwa?.question_text || ''} ${answerContent.text}`
      ),
    [fatwa?.question_text, answerContent.text]
  )

  const questionDir = useMemo(
    () => detectDirection(fatwa?.question_text),
    [fatwa?.question_text]
  )

  const relatedFatwas = useMemo(
    () => (fatwa ? getRelatedFatwas(fatwa, fatwas, 6) : []),
    [fatwa, fatwas]
  )

  const moreFatwas = useMemo(() => {
    if (!fatwa || !fatwa.category_1) return []
    return getFatwasByCategory(fatwa.category_1)
      .filter((f) => f.id !== fatwa.id)
      .slice(0, 6)
  }, [fatwa, getFatwasByCategory])

  const headings = useMemo(
    () => extractHeadings(answerContent.text),
    [answerContent.text]
  )

  // Breadcrumb items
  const breadcrumbItems = useMemo(() => {
    if (!fatwa) return []
    const items = [{ name: 'Home', url: '/fatwas' }]
    const categoryPath = getCategoryPath(
      tree,
      fatwa.category_1,
      fatwa.category_2,
      fatwa.category_3
    )
    for (const cat of categoryPath) {
      items.push({ name: cat.name, url: cat.path })
    }
    items.push({ name: fatwa.title, url: `/fatwas/${fatwaPathSegment(fatwa)}` })
    return items
  }, [fatwa, tree])

  // SEO structured data
  const structuredData = useMemo(() => {
    if (!fatwa) return []
    const schemas = []
    
    const lang = detectDirection(fatwa.question_text || fatwa.title) === 'rtl' ? 'ur' : 'en'

    schemas.push(
      generateQAPageSchema(fatwa.title, fatwa.question_text || '', fatwa.response_text || '', lang)
    )

    schemas.push(
      generateFAQPageSchema(fatwa.question_text || '', fatwa.response_text || '', lang)
    )

    schemas.push(
      generateArticleSchema({
        title: fatwa.title,
        datePublished: fatwa.published_at || fatwa.created_at,
        author: fatwa.dar_ul_ifta || 'Hidayat Darul Ifta',
        url: `${BASE_URL}/fatwas/${fatwaPathSegment(fatwa)}`,
        description: truncateDescription(fatwa.question_text || ''),
      })
    )

    schemas.push(
      generateBreadcrumbSchema(
        breadcrumbItems.map((item) => ({
          name: item.name,
          url: `${BASE_URL}${item.url}`,
        }))
      )
    )

    return schemas
  }, [fatwa, breadcrumbItems])

  // 404 page
  if (notFound) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
        <SEOHead
          title="Fatwa Not Found | Hidayat Darul Ifta"
          description="The fatwa you are looking for does not exist or has not been published."
          canonicalUrl={`${BASE_URL}/fatwas/${slug}`}
        />
        <div className="text-center max-w-md">
          <h1 className="text-6xl font-semibold text-gray-300 mb-4">404</h1>
          <h2 className="text-xl font-semibold text-gray-700 mb-2">
            Fatwa Not Found
          </h2>
          <p className="text-gray-600 mb-6">
            The fatwa you are looking for does not exist or has not been published yet.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to="/fatwas"
              className="inline-block px-5 py-2.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
            >
              Browse All Fatwas
            </Link>
            <Link
              to="/fatwas/search"
              className="inline-block px-5 py-2.5 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2"
            >
              Search Fatwas
            </Link>
          </div>
        </div>
      </main>
    )
  }

  // Loading state
  if (loading || !fatwa) {
    return (
      <main className="min-h-screen bg-gray-50">
        <div className="max-w-7xl mx-auto px-4 py-6">
          {/* Back button skeleton */}
          <div className="h-5 w-32 bg-gray-200 rounded animate-pulse mb-4" />
          {/* Breadcrumb skeleton */}
          <div className="h-4 w-64 bg-gray-100 rounded animate-pulse mb-6" />
          {/* Title skeleton */}
          <div className="h-8 w-3/4 bg-gray-200 rounded animate-pulse mb-3" />
          <div className="flex gap-2 mb-6">
            <div className="h-6 w-20 bg-green-100 rounded-full animate-pulse" />
            <div className="h-6 w-24 bg-blue-100 rounded-full animate-pulse" />
            <div className="h-6 w-16 bg-gray-100 rounded-full animate-pulse" />
          </div>
          {/* Question skeleton */}
          <div className="h-5 w-24 bg-gray-200 rounded animate-pulse mb-3" />
          <div className="bg-white border border-gray-200 rounded-lg p-5">
            <div className="h-4 w-full bg-gray-100 rounded animate-pulse mb-2" />
            <div className="h-4 w-5/6 bg-gray-100 rounded animate-pulse mb-2" />
            <div className="h-4 w-2/3 bg-gray-100 rounded animate-pulse" />
          </div>
          {/* Answer skeleton */}
          <div className="h-5 w-20 bg-gray-200 rounded animate-pulse mt-8 mb-3" />
          <div className="space-y-2">
            <div className="h-4 w-full bg-gray-100 rounded animate-pulse" />
            <div className="h-4 w-full bg-gray-100 rounded animate-pulse" />
            <div className="h-4 w-4/5 bg-gray-100 rounded animate-pulse" />
            <div className="h-4 w-full bg-gray-100 rounded animate-pulse" />
            <div className="h-4 w-3/4 bg-gray-100 rounded animate-pulse" />
          </div>
        </div>
      </main>
    )
  }

  const canonicalUrl = `${BASE_URL}/fatwas/${fatwaPathSegment(fatwa)}`
  const seoTitle = generateSEOTitle(fatwa.title)
  const seoDescription = truncateDescription(fatwa.question_text || '')

  return (
    <>
      <ReadingProgress contentRef={contentRef} />

      <main className="space-y-6">
        <SEOHead
          title={seoTitle}
          description={seoDescription}
          canonicalUrl={canonicalUrl}
          ogType="article"
          structuredData={structuredData}
          lang={detectDirection(fatwa?.question_text || fatwa?.title) === 'rtl' ? 'ur' : 'en'}
        />

        <div className="max-w-7xl mx-auto space-y-6">
          {/* Back to Results / Search link */}
          <div>
            <button
              onClick={() => {
                if (location.state?.fromSearch) {
                  navigate(-1)
                } else {
                  navigate('/fatwas/search')
                }
              }}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-primary-600 dark:text-emerald-400 hover:underline font-semibold transition-colors cursor-pointer"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {location.state?.fromSearch ? 'Back to Results' : 'Back to Search'}
            </button>
          </div>

          {/* Breadcrumb */}
          <BreadcrumbNav items={breadcrumbItems} />

          <div className="lg:flex lg:gap-8 items-start">
            {/* Main Content */}
            <article
              ref={contentRef}
              className="flex-1 max-w-4xl"
              aria-labelledby="fatwa-title"
            >
              {/* Header */}
              <header className="mb-6 bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-2xl p-6 shadow-xs">
                <div className="flex items-start gap-3">
                  <h1
                    id="fatwa-title"
                    className="text-xl sm:text-2xl lg:text-3xl font-display font-medium text-neutral-900 dark:text-white leading-tight mb-3 flex-1"
                  >
                    {fatwa.title}
                  </h1>
                  <SaveFatwaButton
                    isSaved={localSaved.isSaved(fatwa.id)}
                    onToggle={() => localSaved.toggleSave(fatwa)}
                    size="lg"
                    className="mt-1 flex-shrink-0"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  {fatwa.category_1 && (
                    <span className="inline-block font-semibold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/50 dark:border-emerald-800/40">
                      {fatwa.category_1}
                    </span>
                  )}
                  {fatwa.dar_ul_ifta && (
                    <span className="inline-block font-medium px-2.5 py-1 rounded-full bg-neutral-100 dark:bg-[#14221b] text-neutral-600 dark:text-neutral-300 border border-neutral-200/60 dark:border-[#1a2e23]">
                      {fatwa.dar_ul_ifta}
                    </span>
                  )}
                  <span className="flex items-center gap-1 text-neutral-400 dark:text-neutral-500 ml-auto">
                    <Clock size={14} aria-hidden="true" />
                    {readingTime} min read
                  </span>
                </div>
              </header>

              {/* Question Section */}
              <section aria-labelledby="question-heading" className="mb-8">
                <h2
                  id="question-heading"
                  className="text-base sm:text-lg font-display font-medium text-neutral-800 dark:text-neutral-200 mb-3"
                >
                  Question
                </h2>
                <div
                  className="bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-2xl shadow-xs p-6"
                  dir={questionDir}
                  lang={questionDir === 'rtl' ? 'ar' : undefined}
                >
                  <p
                    className="text-neutral-800 dark:text-neutral-200 leading-relaxed whitespace-pre-wrap text-sm sm:text-base"
                    style={{ lineHeight: '1.8' }}
                  >
                    {fatwa.question_text}
                  </p>
                </div>
              </section>

              {/* Answer Section */}
              <section aria-labelledby="answer-heading" className="mb-8">
                <h2
                  id="answer-heading"
                  className="text-base sm:text-lg font-display font-medium text-neutral-800 dark:text-neutral-200 mb-3"
                >
                  Answer
                </h2>
                <div className="bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-2xl shadow-xs p-6">
                  <FatwaAnswerContent
                    id="fatwa-answer-content"
                    prepared={answerContent}
                    expanded={!showReadMore || expanded}
                  />
                </div>
                {showReadMore && (
                  <button
                    onClick={() => setExpanded(!expanded)}
                    className="mt-4 flex items-center gap-1 text-green-600 hover:text-green-700 font-medium text-sm transition-colors min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:rounded-sm"
                    aria-expanded={expanded}
                    aria-controls="fatwa-answer-content"
                  >
                    {expanded ? (
                      <>
                        Show Less <ChevronUp size={16} aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        Read More <ChevronDown size={16} aria-hidden="true" />
                      </>
                    )}
                  </button>
                )}
              </section>

              {/* Share Buttons */}
              <section className="mb-8" aria-label="Share this fatwa">
                <h2 className="text-sm font-semibold text-gray-600 mb-3">
                  Share
                </h2>
                <ShareButtons url={canonicalUrl} title={fatwa.title} />
              </section>

              {/* WhatsApp Inquiry Button */}
              <section className="mb-8" aria-label="Inquire via WhatsApp">
                <h2 className="text-sm font-semibold text-gray-600 mb-3">
                  Spiritual Guidance
                </h2>
                <WhatsAppButton
                  message={`Assalamu Alaikum, I am interested in seeking further clarification regarding Fatwa: ${fatwa.title} (${canonicalUrl})`}
                  label="Inquire via WhatsApp"
                  className="w-full sm:w-auto justify-center text-sm py-2.5 px-5"
                />
              </section>

              {/* Related Fatwas */}
              {relatedFatwas.length > 0 && (
                <motion.section
                  className="mb-8"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.1 }}
                >
                  <RelatedFatwas fatwas={relatedFatwas} />
                </motion.section>
              )}

              {/* More from this Category */}
              {moreFatwas.length > 0 && (
                <motion.section
                  className="mb-8"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.2 }}
                  aria-labelledby="more-category-heading"
                >
                  <h2
                    id="more-category-heading"
                    className="text-xl font-semibold text-gray-800 mb-4"
                  >
                    More from {fatwa.category_1}
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {moreFatwas.map((f) => (
                      <FatwaCard key={f.id} fatwa={f} />
                    ))}
                  </div>
                </motion.section>
              )}
            </article>

            {/* Sticky Sidebar — Desktop only (≥1024px) */}
            <aside
              className="hidden lg:block w-64 shrink-0"
              aria-label="Table of contents and navigation"
            >
              <div className="sticky top-16 space-y-6">
                {/* Table of Contents */}
                {headings.length > 0 && (
                  <nav aria-label="Table of contents">
                    <h2 className="text-sm font-semibold text-gray-600 mb-3">
                      Contents
                    </h2>
                    <ul className="space-y-1.5">
                      {headings.map((heading) => (
                        <li
                          key={heading.id}
                          style={{
                            paddingLeft: `${(heading.level - 2) * 12}px`,
                          }}
                        >
                          <a
                            href={`#${heading.id}`}
                            className="text-sm text-gray-600 hover:text-green-600 transition-colors block py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:rounded-sm"
                          >
                            {heading.text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                )}

                {/* Sidebar Share */}
                <div>
                  <h2 className="text-sm font-semibold text-gray-600 mb-3">
                    Share
                  </h2>
                  <ShareButtons url={canonicalUrl} title={fatwa.title} />
                </div>

                {/* Category Links */}
                {fatwa.category_1 && (
                  <nav aria-label="Category navigation">
                    <h2 className="text-sm font-semibold text-gray-600 mb-3">
                      Category
                    </h2>
                    <ul className="space-y-1.5 text-sm">
                      {breadcrumbItems
                        .filter(
                          (item) =>
                            item.url !== '/fatwas' &&
                            item.url !== `/fatwas/${fatwaPathSegment(fatwa)}`
                        )
                        .map((item) => (
                          <li key={item.url}>
                            <Link
                              to={item.url}
                              className="text-gray-600 hover:text-green-600 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:rounded-sm"
                            >
                              {item.name}
                            </Link>
                          </li>
                        ))}
                    </ul>
                  </nav>
                )}
              </div>
            </aside>
          </div>
        </div>
      </main>
    </>
  )
}
