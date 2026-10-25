import { useState, useEffect, useRef, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useRole } from '../../app/RoleProvider'
import { Button, Input, Label, Spinner, Modal } from '../../shared/ui'
import { Helmet } from 'react-helmet-async'
import { WhatsAppButton } from '../../shared/WhatsAppButton'
import { generateCourseSchema } from '../fatwa-platform/utils/structuredData'
import { getCourseQuizzes, getStudentAttempts } from './services/quizService'
import { QuizTaker } from './components/QuizTaker'
import { QuizAttemptHistory } from './components/QuizAttemptHistory'
import { CourseAnnouncements } from './components/CourseAnnouncements'
import { CourseResources } from './components/CourseResources'
import { CourseDiscussion } from './components/CourseDiscussion'
import { LectureResources } from './components/LectureResources'
import { LectureProgressButton } from './components/LectureProgressButton'
import { personalBrandingCourse } from './data/personalBrandingCourse'
import { FileText, CheckCircle, XCircle, PlayCircle, Download, Megaphone, FolderOpen, MessageSquare, BookOpen, Quote, Sparkles, Video } from 'lucide-react'

function getYouTubeId(url) {
  if (!url || typeof url !== 'string') return null
  const trimmed = url.trim()

  // Direct 11-character video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed
  }

  for (const p of [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/watch\?.*v=([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
  ]) {
    const m = trimmed.match(p)
    if (m && m[1]) return m[1]
  }

  // Fallback for searchParams in URLs with query parameters
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`)
    const v = parsed.searchParams.get('v')
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v
  } catch {}

  return null
}

// ─── Protected Video Player (YouTube IFrame API) ─────────────
// Uses the official YouTube IFrame API to track:
// - Current playback position
// - Total duration
// - Auto-marks lecture complete when ≥90% watched
function ProtectedVideoPlayer({ url, title, isEnrolled, courseId, lectureId, studentId, onComplete }) {
  const [playing, setPlaying] = useState(false)
  const [watchPercent, setWatchPercent] = useState(0)
  const [autoCompleted, setAutoCompleted] = useState(false)
  const playerRef = useRef(null)
  const containerRef = useRef(null)
  const intervalRef = useRef(null)
  const id = getYouTubeId(url)

  // Load saved watch progress on mount
  useEffect(() => {
    if (lectureId && studentId) {
      import('./services/progressService.js').then(({ getLectureWatchPercent }) => {
        getLectureWatchPercent(lectureId, studentId).then(({ watchPercent: saved, isCompleted }) => {
          if (saved > 0) setWatchPercent(saved)
          if (isCompleted) setAutoCompleted(true)
        })
      })
    }
  }, [lectureId, studentId])

  // 1. Enrollment check: Only show enrollment lock if user is NOT enrolled
  if (!isEnrolled) {
    return (
      <div className="aspect-video bg-gray-900 rounded-xl flex items-center justify-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary-900/80 to-gray-900/90" />
        <div className="relative z-10 text-center px-6">
          <div className="text-5xl mb-4">🔒</div>
          <p className="text-white font-semibold text-lg mb-2">Enroll to Watch</p>
          <p className="text-white/60 text-sm max-w-sm">This lecture is only available to enrolled students.</p>
        </div>
      </div>
    )
  }

  // 2. Format / Availability check for enrolled users
  if (!id) {
    const isDirectVideo = url && (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url.trim()) || url.includes('/storage/'))

    if (isDirectVideo) {
      return (
        <div className="aspect-video bg-black rounded-xl overflow-hidden shadow-lg relative">
          <video
            controls
            src={url.trim()}
            className="w-full h-full"
            controlsList="nodownload"
            onEnded={() => {
              if (courseId && lectureId && studentId) {
                import('./services/progressService.js').then(({ markLectureComplete }) => {
                  markLectureComplete(courseId, lectureId, studentId)
                  onComplete?.()
                })
              }
            }}
          />
        </div>
      )
    }

    return (
      <div className="aspect-video bg-neutral-900 rounded-xl flex items-center justify-center relative overflow-hidden border border-neutral-800">
        <div className="text-center px-6 space-y-2">
          <div className="text-4xl mb-2">🎬</div>
          <p className="text-white font-semibold text-base">Video Lecture in Production</p>
          <p className="text-neutral-400 text-xs sm:text-sm max-w-md">
            The video for this lecture is currently being prepared. You have full access to study the complete masterclass notes and script below.
          </p>
        </div>
      </div>
    )
  }

  // Load YouTube IFrame API
  useEffect(() => {
    if (!playing || !id) return

    // Load the API script if not already loaded
    if (!window.YT) {
      const tag = document.createElement('script')
      tag.src = 'https://www.youtube.com/iframe_api'
      document.head.appendChild(tag)
    }

    const initPlayer = () => {
      if (!containerRef.current) return
      playerRef.current = new window.YT.Player(containerRef.current, {
        videoId: id,
        playerVars: {
          autoplay: 1,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          playsinline: 1,
          enablejsapi: 1,
        },
        events: {
          onReady: (e) => {
            e.target.playVideo()
            startTracking()
          },
          onStateChange: (e) => {
            if (e.data === window.YT.PlayerState.ENDED) {
              handleWatchComplete()
            }
          },
        },
      })
    }

    if (window.YT && window.YT.Player) {
      initPlayer()
    } else {
      window.onYouTubeIframeAPIReady = initPlayer
    }

    return () => {
      stopTracking()
      if (playerRef.current && playerRef.current.destroy) {
        try { playerRef.current.destroy() } catch {}
      }
      playerRef.current = null
    }
  }, [playing, id])

  const startTracking = () => {
    stopTracking()
    intervalRef.current = setInterval(async () => {
      if (!playerRef.current || !playerRef.current.getCurrentTime) return
      try {
        const current = playerRef.current.getCurrentTime()
        const duration = playerRef.current.getDuration()
        if (duration > 0) {
          const pct = Math.round((current / duration) * 100)
          setWatchPercent(pct)

          // Save progress to DB every 15 seconds
          if (courseId && lectureId && studentId && pct > 0) {
            const { saveWatchProgress } = await import('./services/progressService.js')
            await saveWatchProgress(courseId, lectureId, studentId, pct)
          }

          // Auto-complete at 90% watched
          if (pct >= 90 && !autoCompleted && courseId && lectureId && studentId) {
            setAutoCompleted(true)
            handleWatchComplete()
          }
        }
      } catch {}
    }, 15000) // Save every 15 seconds
  }

  const stopTracking = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }

  const handleWatchComplete = async () => {
    if (!courseId || !lectureId || !studentId) return
    // Import dynamically to avoid issues
    const { markLectureComplete } = await import('./services/progressService.js')
    await markLectureComplete(courseId, lectureId, studentId)
    onComplete?.()
  }

  return (
    <div className="aspect-video rounded-xl overflow-hidden shadow-lg relative group select-none bg-black">
      {playing ? (
        <>
          <div ref={containerRef} className="w-full h-full" />
          {/* Watch progress indicator */}
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/30 z-30">
            <div
              className="h-full bg-green-500 transition-all duration-1000"
              style={{ width: `${watchPercent}%` }}
            />
          </div>
          {/* Watermark */}
          <div className="absolute top-3 left-3 z-20 pointer-events-none opacity-40">
            <span className="text-white text-[10px] font-bold tracking-wider bg-black/30 px-2 py-0.5 rounded">
              HIDAYAT
            </span>
          </div>
          {/* Auto-complete badge */}
          {autoCompleted && (
            <div className="absolute top-3 right-3 z-20 bg-green-500/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
              ✓ Completed
            </div>
          )}
        </>
      ) : (
        <>
          <div className="w-full h-full absolute inset-0 z-0">
            <img
              src={`https://img.youtube.com/vi/${id}/maxresdefault.jpg`}
              alt={title}
              className="w-full h-full object-cover opacity-80"
              onError={(e) => { e.target.src = `https://img.youtube.com/vi/${id}/hqdefault.jpg` }}
            />
          </div>
          <div
            className="absolute inset-0 z-10 flex items-center justify-center cursor-pointer bg-black/20 hover:bg-black/30 transition-colors"
            onClick={() => setPlaying(true)}
          >
            <div className="w-20 h-20 rounded-full bg-white/90 shadow-2xl flex items-center justify-center hover:scale-110 transition-transform">
              <svg className="w-8 h-8 text-primary ml-1" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </div>
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2">
              <span className="bg-black/60 text-white text-xs px-3 py-1.5 rounded-full backdrop-blur-sm">
                ▶ Click to Play
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function YouTubeEmbed({ url, title }) {
  const id = getYouTubeId(url)
  if (!id) return (
    <div className="aspect-video bg-gray-900 rounded-xl flex items-center justify-center">
      <div className="text-center text-gray-400"><div className="text-4xl mb-2">▶️</div><p className="text-sm">Video unavailable</p></div>
    </div>
  )
  return (
    <div className="aspect-video rounded-xl overflow-hidden shadow-lg">
      <iframe className="w-full h-full" src={`https://www.youtube.com/embed/${id}?rel=0&modestbranding=1`}
        title={title || 'Video'} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
    </div>
  )
}

const LEVEL_COLORS = {
  Beginner: 'bg-green-100 text-green-700',
  Intermediate: 'bg-yellow-100 text-yellow-700',
  Advanced: 'bg-red-100 text-red-700',
  'All levels': 'bg-blue-100 text-blue-700',
}


// ─── Payment Paywall Modal ───────────────────────────────────
function PaymentPaywall({ course, onSubmit, submitting, error, onClose }) {
  const [transactionId, setTransactionId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('easypaisa')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!transactionId.trim()) return
    onSubmit({ transactionId: transactionId.trim(), paymentMethod })
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      size="md"
      title="Payment Required"
      description="Complete payment to enroll in this course"
    >
      <div className="space-y-5">
        {/* Course & Amount */}
        <div className="bg-neutral-50 dark:bg-neutral-800/60 rounded-xl p-4 border border-neutral-200 dark:border-neutral-700">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Course</p>
          <p className="font-semibold text-neutral-800 dark:text-neutral-200 text-sm mt-0.5">{course.title}</p>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">Rs. {course.fee}</span>
            <span className="text-xs text-neutral-400">one-time payment</span>
          </div>
        </div>

        {/* Payment Details */}
        <div className="bg-emerald-50 dark:bg-emerald-950/40 rounded-xl p-4 border border-emerald-200 dark:border-emerald-800">
          <h3 className="font-semibold text-emerald-800 dark:text-emerald-300 text-sm mb-3 flex items-center gap-2">
            <span>📱</span> Send Payment To
          </h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-white dark:bg-neutral-900 rounded-lg p-3 border border-emerald-100 dark:border-emerald-900/60">
              <div>
                <p className="text-xs text-neutral-500">NayaPay / EasyPaisa</p>
                <p className="font-mono font-bold text-neutral-800 dark:text-neutral-100 text-lg">0334 3121986</p>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText('03343121986')}
                className="text-xs bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 rounded-lg hover:bg-emerald-200 transition-colors font-medium"
              >
                Copy
              </button>
            </div>
            <p className="text-xs text-emerald-700 dark:text-emerald-300">
              Send exactly <strong>Rs. {course.fee}</strong> to the above number via NayaPay or EasyPaisa, then enter your transaction ID below.
            </p>
          </div>
        </div>

        {/* Payment Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label className="mb-1.5">Payment Method</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('easypaisa')}
                className={`py-2 px-4 rounded-lg text-sm font-medium border-2 transition-all ${
                  paymentMethod === 'easypaisa'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-neutral-300'
                }`}
              >
                EasyPaisa
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('nayapay')}
                className={`py-2 px-4 rounded-lg text-sm font-medium border-2 transition-all ${
                  paymentMethod === 'nayapay'
                    ? 'border-purple-500 bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300'
                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-neutral-300'
                }`}
              >
                NayaPay
              </button>
            </div>
          </div>

          <div>
            <Label htmlFor="txnId" className="mb-1.5">
              Transaction ID / Reference Number
            </Label>
            <Input
              id="txnId"
              type="text"
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
              placeholder="e.g. 1234567890"
              required
            />
            <p className="text-xs text-neutral-400 mt-1">You'll find this in your payment confirmation SMS or app notification.</p>
          </div>

          {error && <div className="bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300 rounded-lg p-3 text-xs">{error}</div>}

          <Button
            type="submit"
            variant="primary"
            disabled={submitting || !transactionId.trim()}
            loading={submitting}
            className="w-full py-2.5 font-bold"
          >
            {submitting ? 'Submitting Payment…' : 'Submit Payment Proof'}
          </Button>

          <p className="text-[11px] text-neutral-400 text-center">
            Your enrollment will be activated once an admin verifies your payment.
          </p>
        </form>
      </div>
    </Modal>
  )
}

// ─── Invoice Display ─────────────────────────────────────────
function InvoiceCard({ invoice }) {
  const invoiceRef = useRef(null)

  const statusColors = {
    pending: 'bg-yellow-100 text-yellow-700 border-yellow-200',
    verified: 'bg-green-100 text-green-700 border-green-200',
    rejected: 'bg-red-100 text-red-700 border-red-200',
  }

  const statusLabels = {
    pending: '⏳ Pending Verification',
    verified: '✓ Payment Verified',
    rejected: '✗ Payment Rejected',
  }

  return (
    <div ref={invoiceRef} className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
      <div className="bg-primary p-4 flex items-center justify-between">
        <div>
          <h3 className="text-white font-bold text-sm">Payment Invoice</h3>
          <p className="text-white/60 text-xs mt-0.5">{invoice.invoice_number}</p>
        </div>
        <span className={`text-xs font-bold px-3 py-1 rounded-full border ${statusColors[invoice.status]}`}>
          {statusLabels[invoice.status]}
        </span>
      </div>

      <div className="p-4 space-y-3">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-gray-400 text-xs">Amount</p>
            <p className="font-bold text-gray-800">Rs. {invoice.amount}</p>
          </div>
          <div>
            <p className="text-gray-400 text-xs">Payment Method</p>
            <p className="font-medium text-gray-800 capitalize">{invoice.payment_method}</p>
          </div>
          <div>
            <p className="text-gray-400 text-xs">Transaction ID</p>
            <p className="font-mono text-gray-800 text-xs">{invoice.transaction_id}</p>
          </div>
          <div>
            <p className="text-gray-400 text-xs">Submitted</p>
            <p className="text-gray-800 text-xs">{new Date(invoice.submitted_at).toLocaleDateString()}</p>
          </div>
        </div>

        {invoice.status === 'rejected' && invoice.rejection_reason && (
          <div className="bg-red-50 border border-red-100 rounded-lg p-3">
            <p className="text-xs text-red-700"><strong>Reason:</strong> {invoice.rejection_reason}</p>
          </div>
        )}
      </div>
    </div>
  )
}


// ─── Masterclass Lecture Script & Study Reader ────────────────
function LectureScriptReader({ lecture, courseId, studentId, enrolled, hasVideo }) {
  if (!lecture) return null

  const text = lecture.content_text || ''

  const parsePart = (pattern, nextPatterns = []) => {
    const idx = text.indexOf(pattern)
    if (idx === -1) return null
    const start = idx + pattern.length
    let end = text.length
    for (const np of nextPatterns) {
      const nIdx = text.indexOf(np, start)
      if (nIdx !== -1 && nIdx < end) {
        end = nIdx
      }
    }
    return text.substring(start, end).trim()
  }

  const hook = parsePart('🎯 HOOK', ['📌 INTRODUCTION', '📖 STORY', '💡 CORE LESSON'])
  const intro = parsePart('📌 INTRODUCTION', ['📖 STORY', '⚡ PATTERN INTERRUPT', '💡 CORE LESSON', '💎 POWER STATEMENT'])
  const story = parsePart('📖 STORY', ['⚡ PATTERN INTERRUPT', '💡 CORE LESSON', '💎 POWER STATEMENT'])
  const patternInterrupt = parsePart('⚡ PATTERN INTERRUPT', ['💡 CORE LESSON', '💎 POWER STATEMENT'])
  const coreLesson = parsePart('💡 CORE LESSON', ['💎 POWER STATEMENT', '🚀 ACTION STEP'])
  const powerStatement = parsePart('💎 POWER STATEMENT', ['🚀 ACTION STEP'])
  const actionStep = parsePart('🚀 ACTION STEP', [])

  const isStructured = hook || intro || coreLesson || powerStatement || actionStep

  return (
    <div className="bg-white dark:bg-[#0f1a14] rounded-2xl border border-neutral-200/90 dark:border-[#1a2e23] p-5 sm:p-7 shadow-xs space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-neutral-100 dark:border-[#1a2e23]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40">
              <BookOpen className="w-3.5 h-3.5" />
              {hasVideo ? 'Video + Masterclass Script' : 'Masterclass Script & Study Guide'}
            </span>
            {lecture.duration_minutes && (
              <span className="text-xs text-neutral-400 dark:text-neutral-500 font-medium">
                ⏱️ {lecture.duration_minutes} min read/watch
              </span>
            )}
            {lecture.is_free_preview && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/60">
                Free Preview
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-display font-bold text-neutral-900 dark:text-white tracking-tight">
            {lecture.title}
          </h2>
        </div>

        {enrolled && studentId && (
          <div className="self-start sm:self-center flex-shrink-0">
            <LectureProgressButton
              courseId={courseId}
              lectureId={lecture.id}
              studentId={studentId}
            />
          </div>
        )}
      </div>

      {/* Production Notice when video is in production */}
      {!hasVideo && (
        <div className="bg-emerald-50/70 dark:bg-[#14261c] border border-emerald-200/70 dark:border-emerald-800/60 rounded-xl p-4 flex items-start gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 leading-relaxed">
            <span className="font-semibold">🎬 Video Lecture in Production:</span> Master this lesson using the complete script, scroll-stopping hook breakdown, core principles, and daily action assignment below.
          </div>
        </div>
      )}

      {/* Structured Content or Fallback raw content */}
      {isStructured ? (
        <div className="space-y-6 text-neutral-800 dark:text-neutral-200 text-sm sm:text-base leading-relaxed">
          {/* Hook */}
          {hook && (
            <div className="bg-neutral-50 dark:bg-[#14221b] border-l-4 border-emerald-500 rounded-r-xl p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-1 flex items-center gap-1.5">
                <span>🎯 The Scroll-Stopping Hook</span>
              </div>
              <p className="font-semibold text-neutral-900 dark:text-neutral-100 text-base sm:text-lg italic">
                {hook.replace(/^:\s*/, '')}
              </p>
            </div>
          )}

          {/* Introduction */}
          {intro && (
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                📌 Introduction & Context
              </h3>
              <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">
                {intro.replace(/^:\s*/, '')}
              </p>
            </div>
          )}

          {/* Story / Pattern Interrupt */}
          {story && (
            <div className="space-y-1.5 bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 rounded-xl p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                📖 Case Study / Real-World Story
              </h3>
              <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">
                {story.replace(/^:\s*/, '')}
              </p>
            </div>
          )}

          {patternInterrupt && (
            <div className="space-y-1.5 bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40 rounded-xl p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                ⚡ Pattern Interrupt
              </h3>
              <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">
                {patternInterrupt.replace(/^:\s*/, '')}
              </p>
            </div>
          )}

          {/* Core Lesson */}
          {coreLesson && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                💡 Core Framework & Teachings
              </h3>
              <div className="whitespace-pre-line text-neutral-800 dark:text-neutral-200 bg-white dark:bg-[#0f1a14] border border-neutral-200/80 dark:border-[#1a2e23] rounded-xl p-4 sm:p-5">
                {coreLesson.replace(/^:\s*/, '')}
              </div>
            </div>
          )}

          {/* Power Statement Callout */}
          {powerStatement && (
            <div className="bg-gradient-to-r from-emerald-500 to-teal-600 dark:from-emerald-600 dark:to-teal-700 text-white rounded-2xl p-5 sm:p-6 shadow-md relative overflow-hidden">
              <Quote className="w-16 h-16 text-white/15 absolute -right-2 -bottom-2 pointer-events-none" />
              <div className="relative z-10 space-y-1.5">
                <span className="inline-block text-[11px] font-bold tracking-widest uppercase bg-white/20 px-2.5 py-0.5 rounded-full">
                  💎 Power Statement
                </span>
                <p className="text-lg sm:text-xl font-bold font-serif leading-snug">
                  {powerStatement.replace(/^:\s*/, '')}
                </p>
              </div>
            </div>
          )}

          {/* Action Step / CTA */}
          {actionStep && (
            <div className="bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/40 rounded-xl p-4 sm:p-5 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <span>🚀 Today's Action Step / Challenge</span>
              </div>
              <p className="text-neutral-800 dark:text-neutral-200 whitespace-pre-line font-medium text-sm sm:text-base">
                {actionStep.replace(/^:\s*/, '')}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="whitespace-pre-line text-neutral-700 dark:text-neutral-300 text-sm sm:text-base leading-relaxed bg-neutral-50 dark:bg-[#14221b] border border-neutral-200/70 dark:border-[#1a2e23] rounded-xl p-4 sm:p-5">
          {text || 'No lesson script provided for this lecture.'}
        </div>
      )}

      {/* Completion footer */}
      {enrolled && studentId && (
        <div className="pt-4 border-t border-neutral-100 dark:border-[#1a2e23] flex items-center justify-between">
          <p className="text-xs text-neutral-400 dark:text-neutral-500">
            Have you completed reading and taking notes on this lesson?
          </p>
          <LectureProgressButton
            courseId={courseId}
            lectureId={lecture.id}
            studentId={studentId}
          />
        </div>
      )}

      {/* Lecture Resources */}
      {enrolled && <LectureResources lectureId={lecture.id} isTeacher={false} />}
    </div>
  )
}

// ─── Main Component ──────────────────────────────────────────
export function StudentCourseView({ course, onBack }) {
  const { userId, role } = useRole()
  const isAdmin = role === 'admin'
  const [sections, setSections] = useState([])
  const [activeLecture, setActiveLecture] = useState(null)
  const [loading, setLoading] = useState(true)
  const [openSections, setOpenSections] = useState({})

  // Enrollment state
  const [enrolled, setEnrolled] = useState(false)
  const [pendingEnrollment, setPendingEnrollment] = useState(false)
  const [enrolling, setEnrolling] = useState(false)
  const [enrollError, setEnrollError] = useState(null)
  const [enrollSuccess, setEnrollSuccess] = useState(false)
  const [checkingEnrollment, setCheckingEnrollment] = useState(true)

  // Payment state
  const [showPaywall, setShowPaywall] = useState(false)
  const [paymentSubmitting, setPaymentSubmitting] = useState(false)
  const [paymentError, setPaymentError] = useState(null)
  const [invoice, setInvoice] = useState(null)
  const [studentId, setStudentId] = useState(null)

  // Check enrollment + load curriculum
  useEffect(() => {
    const init = async () => {
      setLoading(true)
      setCheckingEnrollment(true)
      try {
        if (userId) {
          const { data: studentRow } = await supabase
            .from('students')
            .select('id')
            .eq('profile_id', userId)
            .maybeSingle()

          if (studentRow) {
            setStudentId(studentRow.id)

            const { data: enrollment } = await supabase
              .from('short_course_enrollments')
              .select('id, status')
              .eq('course_id', course.id)
              .eq('student_id', studentRow.id)
              .in('status', ['pending', 'active', 'completed'])
              .limit(1)
              .maybeSingle()

            if (enrollment) {
              if (enrollment.status === 'pending') {
                setPendingEnrollment(true)
                const { data: existingInvoice } = await supabase
                  .from('payment_invoices')
                  .select('*')
                  .eq('enrollment_id', enrollment.id)
                  .order('submitted_at', { ascending: false })
                  .limit(1)
                  .maybeSingle()
                if (existingInvoice) setInvoice(existingInvoice)
              } else {
                setEnrolled(true)
              }
            }
          }
        }
      } catch {
        // No enrollment found
      } finally {
        setCheckingEnrollment(false)
      }

      // Load curriculum
      try {
        const { data: sectionData } = await supabase
          .from('course_sections')
          .select('id, title, position')
          .eq('course_id', course.id)
          .order('position')

        if (sectionData?.length) {
          const { data: lectureData } = await supabase
            .from('course_lectures')
            .select('id, section_id, title, position, content_text, video_url, duration_minutes, is_free_preview')
            .eq('course_id', course.id)
            .order('position')

          const enriched = sectionData.map(s => ({
            ...s,
            lectures: (lectureData || []).filter(l => l.section_id === s.id),
          }))
          setSections(enriched)

          if (enriched[0]) {
            setOpenSections({ [enriched[0].id]: true })
            if (enriched[0].lectures[0]) setActiveLecture(enriched[0].lectures[0])
          }
        } else if (course.id === personalBrandingCourse.id || course.title?.includes('Personal Branding')) {
          setSections(personalBrandingCourse.sections)
          setOpenSections({ [personalBrandingCourse.sections[0].id]: true })
          if (personalBrandingCourse.sections[0]?.lectures[0]) {
            setActiveLecture(personalBrandingCourse.sections[0].lectures[0])
          }
        }
      } catch (err) {
        console.error(err)
        if (course.id === personalBrandingCourse.id || course.title?.includes('Personal Branding')) {
          setSections(personalBrandingCourse.sections)
          setOpenSections({ [personalBrandingCourse.sections[0].id]: true })
          if (personalBrandingCourse.sections[0]?.lectures[0]) {
            setActiveLecture(personalBrandingCourse.sections[0].lectures[0])
          }
        }
      }
      finally { setLoading(false) }
    }
    init()
  }, [course.id, userId])

  const handleEnroll = () => {
    if (enrolling || pendingEnrollment || enrolled) return
    if (!course.is_free && course.fee) {
      setShowPaywall(true)
    } else {
      enrollFree()
    }
  }

  const enrollFree = async () => {
    setEnrolling(true); setEnrollError(null)
    try {
      const { data: studentRow, error: sErr } = await supabase
        .from('students')
        .select('id')
        .eq('profile_id', userId)
        .single()

      if (sErr || !studentRow) {
        throw new Error('No student record found for your account. Please contact an administrator.')
      }

      const { data: existing } = await supabase
        .from('short_course_enrollments')
        .select('id, status')
        .eq('course_id', course.id)
        .eq('student_id', studentRow.id)
        .limit(1)
        .maybeSingle()

      if (existing) {
        if (existing.status === 'pending') setPendingEnrollment(true)
        else setEnrolled(true)
        return
      }

      const { error: eErr } = await supabase.from('short_course_enrollments').insert({
        course_id: course.id,
        student_id: studentRow.id,
        enrolled_at: new Date().toISOString().split('T')[0],
        status: 'pending',
      })

      if (eErr) {
        if (eErr.code === '23505' || eErr.message?.includes('duplicate')) {
          setPendingEnrollment(true)
          return
        }
        throw eErr
      }

      setPendingEnrollment(true)
      setEnrollSuccess(true)
      setTimeout(() => setEnrollSuccess(false), 5000)
    } catch (err) {
      setEnrollError(err.message)
    } finally {
      setEnrolling(false)
    }
  }

  const handlePaymentSubmit = async ({ transactionId, paymentMethod }) => {
    setPaymentSubmitting(true); setPaymentError(null)
    try {
      const sid = studentId || (await supabase.from('students').select('id').eq('profile_id', userId).single()).data?.id
      if (!sid) throw new Error('No student record found.')

      let enrollmentId
      const { data: existing } = await supabase
        .from('short_course_enrollments')
        .select('id, status')
        .eq('course_id', course.id)
        .eq('student_id', sid)
        .limit(1)
        .maybeSingle()

      if (existing) {
        enrollmentId = existing.id
        if (existing.status === 'active' || existing.status === 'completed') {
          setEnrolled(true)
          setShowPaywall(false)
          return
        }
      } else {
        const { data: newEnrollment, error: eErr } = await supabase
          .from('short_course_enrollments')
          .insert({
            course_id: course.id,
            student_id: sid,
            enrolled_at: new Date().toISOString().split('T')[0],
            status: 'pending',
            payment_ref: transactionId,
          })
          .select('id')
          .single()

        if (eErr) {
          if (eErr.code === '23505' || eErr.message?.includes('duplicate')) {
            const { data: refetch } = await supabase
              .from('short_course_enrollments')
              .select('id')
              .eq('course_id', course.id)
              .eq('student_id', sid)
              .single()
            enrollmentId = refetch?.id
          } else {
            throw eErr
          }
        } else {
          enrollmentId = newEnrollment.id
        }
      }

      if (!enrollmentId) throw new Error('Failed to create enrollment.')

      const invoiceNumber = 'INV-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.floor(Math.random() * 9000 + 1000)

      const { data: newInvoice, error: invErr } = await supabase
        .from('payment_invoices')
        .insert({
          enrollment_id: enrollmentId,
          student_id: sid,
          course_id: course.id,
          amount: course.fee,
          transaction_id: transactionId,
          payment_method: paymentMethod,
          status: 'pending',
          invoice_number: invoiceNumber,
        })
        .select('*')
        .single()

      if (invErr) throw invErr

      await supabase.from('admin_notifications').insert({
        type: 'payment_submitted',
        title: 'New Payment Submission',
        message: `A student has submitted payment of Rs. ${course.fee} for "${course.title}" (TXN: ${transactionId})`,
        metadata: {
          invoice_id: newInvoice.id,
          invoice_number: invoiceNumber,
          course_id: course.id,
          course_title: course.title,
          student_id: sid,
          amount: course.fee,
          transaction_id: transactionId,
          payment_method: paymentMethod,
        },
      })

      setInvoice(newInvoice)
      setPendingEnrollment(true)
      setShowPaywall(false)
      setEnrollSuccess(true)
      setTimeout(() => setEnrollSuccess(false), 5000)
    } catch (err) {
      setPaymentError(err.message)
    } finally {
      setPaymentSubmitting(false)
    }
  }

  const toggleSection = (id) => setOpenSections(s => ({ ...s, [id]: !s[id] }))

  const totalLectures = sections.reduce((sum, s) => sum + s.lectures.length, 0)
  const totalMinutes = sections.reduce((sum, s) =>
    sum + s.lectures.reduce((ls, l) => ls + (parseInt(l.duration_minutes) || 0), 0), 0)

  const courseSchema = useMemo(() => {
    if (!course) return null
    return generateCourseSchema({
      title: course.title,
      description: course.description,
      duration: course.level || 'Self-paced',
      schedule: 'Weekly',
      url: `https://hidayat.pk/short-courses`
    })
  }, [course])

  const canAccessLecture = (lecture) => {
    if (isAdmin) return true
    if (enrolled) return true
    if (lecture?.is_free_preview) return true
    return false
  }

  const handleLectureClick = (lecture) => {
    setActiveLecture(lecture)
  }


  return (
    <div className="min-h-screen bg-gray-50">
      <Helmet>
        {courseSchema && (
          <script type="application/ld+json">
            {JSON.stringify(courseSchema)}
          </script>
        )}
      </Helmet>
      {/* Paywall Modal */}
      {showPaywall && (
        <PaymentPaywall
          course={course}
          onSubmit={handlePaymentSubmit}
          submitting={paymentSubmitting}
          error={paymentError}
          onClose={() => { setShowPaywall(false); setPaymentError(null) }}
        />
      )}

      {/* Back bar */}
      <div className="bg-white border-b border-neutral-200 px-4 sm:px-6 py-2 sm:py-3 flex items-center gap-2 sm:gap-3 overflow-x-auto">
        <Button variant="ghost" size="sm" onClick={onBack}>← Back to Courses</Button>
        <span className="text-gray-300">|</span>
        <span className="text-xs sm:text-sm text-gray-600 font-medium truncate max-w-[150px] sm:max-w-none">{course.title}</span>
        {(enrolled || isAdmin) && (
          <span className="ml-auto text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-green-100 text-green-700">
            {isAdmin && !enrolled ? '🛡️ Admin Access' : '✓ Enrolled'}
          </span>
        )}
        {pendingEnrollment && !enrolled && !isAdmin && (
          <span className="ml-auto text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-yellow-100 text-yellow-700">⏳ Pending Approval</span>
        )}
      </div>

      <div className="max-w-screen-xl mx-auto px-4 sm:px-6 py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-8">

        {/* ── Left: video + details ── */}
        <div className="lg:col-span-2 space-y-6">

          {/* Enrollment banner — not enrolled and not pending */}
          {!checkingEnrollment && !enrolled && !pendingEnrollment && !isAdmin && (
            <div className="bg-primary rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-white font-semibold text-lg mb-1">Enroll in this Course</h3>
                <p className="text-white/70 text-sm">
                  {course.is_free
                    ? 'This course is free. Enroll to access all lectures and materials.'
                    : `Pay Rs. ${course.fee} to enroll and access all lectures and materials.`}
                </p>
              </div>
              <button onClick={handleEnroll} disabled={enrolling || pendingEnrollment}
                className="bg-secondary text-white px-6 py-3 rounded-xl font-bold hover:bg-secondary-600 transition-colors flex-shrink-0 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed">
                {enrolling ? 'Enrolling…' : course.is_free ? 'Enroll for Free' : `Enroll — Rs. ${course.fee}`}
              </button>
            </div>
          )}

          {/* Pending approval banner with invoice */}
          {!checkingEnrollment && pendingEnrollment && !enrolled && (
            <div className="space-y-4">
              <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-6 flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-yellow-100 flex items-center justify-center flex-shrink-0">
                  <span className="text-yellow-600 text-lg">⏳</span>
                </div>
                <div>
                  <h3 className="font-semibold text-yellow-800 text-lg mb-1">Enrollment Pending Approval</h3>
                  <p className="text-yellow-700 text-sm">
                    {invoice
                      ? 'Your payment has been submitted. An admin will verify it and activate your access.'
                      : 'Your request has been submitted. An admin will review and approve your access shortly.'}
                  </p>
                </div>
              </div>
              {invoice && <InvoiceCard invoice={invoice} />}
            </div>
          )}

          {enrollError && <div className="bg-error-light text-error-dark rounded-lg p-4 text-sm">{enrollError}</div>}
          {enrollSuccess && (
            <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-sm text-green-700">
              {invoice
                ? 'Payment submitted successfully! Your invoice has been generated. An admin will verify your payment shortly.'
                : 'Enrollment request submitted! An admin will approve your access shortly.'}
            </div>
          )}

          {/* Certificate banner — shown when course is completed */}
          {(enrolled || isAdmin) && <CertificateBanner courseId={course.id} studentId={studentId} />}

          {/* Lecture Viewer: Video Player + Script Reader */}
          {activeLecture && canAccessLecture(activeLecture) && activeLecture.video_url ? (
            <div className="space-y-4">
              <ProtectedVideoPlayer
                url={activeLecture.video_url}
                title={activeLecture.title}
                isEnrolled={isAdmin || enrolled || activeLecture.is_free_preview}
                courseId={course.id}
                lectureId={activeLecture.id}
                studentId={studentId}
                onComplete={() => {/* progress updated automatically */}}
              />
              <LectureScriptReader
                lecture={activeLecture}
                courseId={course.id}
                studentId={studentId}
                enrolled={enrolled || isAdmin}
                hasVideo={true}
              />
            </div>
          ) : activeLecture && canAccessLecture(activeLecture) && !activeLecture.video_url ? (
            <LectureScriptReader
              lecture={activeLecture}
              courseId={course.id}
              studentId={studentId}
              enrolled={enrolled || isAdmin}
              hasVideo={false}
            />
          ) : activeLecture && !canAccessLecture(activeLecture) ? (
            <div className="aspect-video bg-neutral-900 rounded-2xl flex items-center justify-center relative overflow-hidden border border-neutral-800">
              <div className="text-center px-6 space-y-3">
                <div className="text-5xl">🔒</div>
                <h3 className="text-white font-bold text-lg">Enroll to Unlock this Masterclass</h3>
                <p className="text-neutral-400 text-xs sm:text-sm max-w-md">
                  This 30-day personal branding video script and action assignment is accessible to enrolled students.
                </p>
                {!enrolled && !pendingEnrollment && !isAdmin && (
                  <Button variant="primary" size="sm" onClick={handleEnroll}>
                    {course.is_free ? 'Enroll for Free' : `Enroll for Rs. ${course.fee}`}
                  </Button>
                )}
              </div>
            </div>
          ) : course.promo_video_url ? (
            <div>
              <YouTubeEmbed url={course.promo_video_url} title={course.title} />
              <p className="text-xs text-gray-400 mt-2">Promotional preview — enroll to access all 30 lectures and scripts.</p>
            </div>
          ) : (
            <div className="aspect-video bg-primary-900/90 dark:bg-[#0c1811] rounded-2xl flex items-center justify-center border border-primary-800/40">
              <div className="text-center text-white/70 space-y-2">
                <div className="text-5xl">🎓</div>
                <p className="text-sm font-medium">Select a lecture from the curriculum sidebar to start reading or watching</p>
              </div>
            </div>
          )}

          {/* Course header */}
          <div className="bg-white rounded-xl border border-neutral-200 p-6">
            <div className="flex flex-wrap gap-2 mb-3">
              {course.level && (
                <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${LEVEL_COLORS[course.level] || 'bg-gray-100 text-gray-600'}`}>
                  {course.level}
                </span>
              )}
              {course.category && <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-neutral-100 text-primary-700">{course.category}</span>}
              {course.language && <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600">{course.language}</span>}
              <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${course.is_free ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>
                {course.is_free ? 'Free' : `Rs. ${course.fee}`}
              </span>
            </div>

            <h1 className="font-serif text-2xl text-primary font-bold mb-1">{course.title}</h1>
            {course.subtitle && <p className="text-gray-500 text-sm mb-4">{course.subtitle}</p>}

            <div className="flex flex-wrap gap-6 text-sm text-gray-500 py-4 border-y border-gray-100 mb-4">
              <span>📚 {sections.length} section{sections.length !== 1 ? 's' : ''}</span>
              <span>🎬 {totalLectures} lecture{totalLectures !== 1 ? 's' : ''}</span>
              {totalMinutes > 0 && <span>⏱ {Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m total</span>}
            </div>

            {course.description && (
              <p className="text-gray-600 text-sm leading-relaxed">{course.description}</p>
            )}
          </div>

          {/* Learning objectives */}
          {course.learning_objectives?.length > 0 && (
            <div className="bg-white rounded-xl border border-neutral-200 p-6">
              <h3 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
                <span className="text-secondary">✓</span> What You'll Learn
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {course.learning_objectives.map((obj, i) => (
                  <div key={i} className="flex items-start gap-2 text-sm text-gray-600">
                    <span className="text-secondary mt-0.5 flex-shrink-0">✓</span><span>{obj}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {course.requirements?.length > 0 && (
            <div className="bg-white rounded-xl border border-neutral-200 p-6">
              <h3 className="font-semibold text-gray-800 mb-4">Requirements</h3>
              <ul className="space-y-2">
                {course.requirements.map((req, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-600">
                    <span className="text-gray-400 mt-0.5">•</span><span>{req}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* ── Announcements & Resources (enrolled students & admins) ── */}
          {(enrolled || isAdmin) && (
            <CourseInfoTabs courseId={course.id} userId={userId} />
          )}

          {/* ── Course Quizzes (enrolled students & admins) ── */}
          {(enrolled || isAdmin) && <StudentQuizSection courseId={course.id} studentId={studentId} />}
        </div>


        {/* ── Right: curriculum sidebar ── */}
        <div className="lg:col-span-1">
          {/* Enroll CTA card */}
          {!checkingEnrollment && !enrolled && !pendingEnrollment && !isAdmin && (
            <div className="bg-white rounded-xl border border-neutral-200 shadow-sm p-4 sm:p-5 mb-4 lg:sticky lg:top-6 z-10">
              <div className="text-center mb-3">
                <span className="font-serif text-2xl font-bold text-primary">
                  {course.is_free ? 'Free' : `Rs. ${course.fee}`}
                </span>
              </div>
              <Button variant="primary" className="w-full py-3 font-bold" onClick={handleEnroll} disabled={enrolling || pendingEnrollment}>
                {enrolling ? 'Enrolling…' : 'Enroll Now'}
              </Button>
              <div className="mt-3">
                <WhatsAppButton
                  message={`Hi, I'm interested in enrolling in ${course.title}`}
                  label="Enroll via WhatsApp"
                  className="w-full justify-center text-sm py-2.5 px-4 font-bold shadow-none"
                />
              </div>
              <p className="text-[10px] text-gray-400 text-center mt-2">Full access to all lectures and materials</p>
            </div>
          )}

          <div className="bg-white rounded-xl border border-neutral-200 lg:sticky lg:top-6 overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 bg-primary">
              <h3 className="font-semibold text-white text-sm">Course Curriculum</h3>
              <p className="text-primary-200 text-xs mt-0.5">{totalLectures} lectures · {Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m</p>
            </div>

            {loading ? (
              <div className="p-6 flex items-center justify-center">
                <Spinner size="md" />
              </div>
            ) : sections.length === 0 ? (
              <div className="p-6 text-center text-gray-400 text-sm">No curriculum added yet.</div>
            ) : (
              <div className="max-h-[70vh] overflow-y-auto divide-y divide-gray-100">
                {sections.map((section, si) => (
                  <div key={section.id}>
                    <button
                      onClick={() => toggleSection(section.id)}
                      className="w-full flex items-center justify-between px-5 py-3 bg-gray-50 hover:bg-neutral-50 transition-colors text-left"
                    >
                      <div>
                        <span className="text-xs font-bold text-primary-600 uppercase tracking-wide">Section {si + 1}</span>
                        <p className="text-sm font-medium text-gray-700 mt-0.5">{section.title}</p>
                      </div>
                      <span className="text-gray-400 text-xs ml-2 flex-shrink-0">
                        {openSections[section.id] ? '▲' : '▼'}
                      </span>
                    </button>

                    {openSections[section.id] && (
                      <div className="divide-y divide-gray-50">
                        {section.lectures.length === 0 ? (
                          <p className="px-5 py-3 text-xs text-gray-400">No lectures in this section.</p>
                        ) : (
                          section.lectures.map((lecture, li) => {
                            const isActive = activeLecture?.id === lecture.id
                            const accessible = canAccessLecture(lecture)
                            const locked = !accessible

                            return (
                              <button
                                key={lecture.id}
                                onClick={() => handleLectureClick(lecture)}
                                className={`w-full flex items-start gap-3 px-5 py-3 text-left transition-colors ${
                                  isActive
                                    ? 'bg-neutral-100 border-l-4 border-secondary'
                                    : 'hover:bg-gray-50 border-l-4 border-transparent'
                                }`}
                              >
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 text-xs ${
                                  locked ? 'bg-gray-100 text-gray-400'
                                    : isActive ? 'bg-secondary text-white'
                                    : 'bg-gray-200 text-gray-500'
                                }`}>
                                  {locked ? '🔒' : isActive ? '▶' : li + 1}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className={`text-xs font-medium leading-snug ${
                                    locked ? 'text-gray-400' : isActive ? 'text-primary' : 'text-gray-700'
                                  }`}>
                                    {lecture.title}
                                  </p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    {lecture.duration_minutes && (
                                      <span className="text-[10px] text-gray-400">{lecture.duration_minutes}m</span>
                                    )}
                                    {lecture.is_free_preview && (
                                      <span className="text-[10px] text-secondary font-medium">Free Preview</span>
                                    )}
                                    {locked && !lecture.is_free_preview && (
                                      <span className="text-[10px] text-gray-400">Enroll to access</span>
                                    )}
                                    {!locked && lecture.video_url && (
                                      <span className="text-[10px] text-gray-400">▶ Video</span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Course Info Tabs (Announcements + Resources) ────────────
// Shown to enrolled students inside the course view.
function CourseInfoTabs({ courseId, userId }) {
  const [tab, setTab] = useState('announcements')

  const tabs = [
    { key: 'announcements', label: 'Announcements', icon: Megaphone },
    { key: 'discussion', label: 'Discussion', icon: MessageSquare },
    { key: 'resources', label: 'Resources', icon: FolderOpen },
  ]

  return (
    <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
      {/* Tab bar */}
      <div className="flex border-b border-gray-100">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 px-5 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
              tab === key
                ? 'text-primary-600 border-primary-500'
                : 'text-gray-500 hover:text-gray-700 border-transparent'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="p-5">
        {tab === 'announcements' && (
          <CourseAnnouncements courseId={courseId} isTeacher={false} userId={userId} />
        )}
        {tab === 'discussion' && (
          <CourseDiscussion courseId={courseId} userId={userId} isModerator={false} />
        )}
        {tab === 'resources' && (
          <CourseResources courseId={courseId} isTeacher={false} userId={userId} />
        )}
      </div>
    </div>
  )
}

// ─── Certificate Banner ──────────────────────────────────────
// Shows when student has a certificate (course completed).
function CertificateBanner({ courseId, studentId }) {
  const [cert, setCert] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (courseId && studentId) loadCert()
  }, [courseId, studentId])

  const loadCert = async () => {
    const { data } = await supabase
      .from('certificates')
      .select('id, certificate_number, verification_code, issued_at')
      .eq('student_id', studentId)
      .eq('course_id', courseId)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle()

    setCert(data)
    setLoading(false)
  }

  if (loading || !cert) return null

  const verifyUrl = `${window.location.origin}/certificate/verify/${cert.verification_code}`

  return (
    <div className="bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-2xl p-6 flex flex-col sm:flex-row items-center gap-4">
      <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
        <span className="text-2xl">🎓</span>
      </div>
      <div className="flex-1 text-center sm:text-left">
        <h3 className="text-lg font-bold text-green-800 mb-0.5">Course Completed! 🎉</h3>
        <p className="text-sm text-green-700">
          Certificate: <span className="font-mono font-bold">{cert.certificate_number}</span>
        </p>
        <p className="text-xs text-green-600 mt-1">
          Issued: {new Date(cert.issued_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
        </p>
        {/* Primary action: view & download the certificate */}
        <Link
          to={`/certificate/${cert.id}`}
          className="inline-flex items-center gap-2 mt-3 bg-green-600 hover:bg-green-700 text-white text-sm font-bold px-4 py-2.5 rounded-xl shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          View &amp; Download Certificate
        </Link>
      </div>
      <div className="flex flex-col items-center gap-2 flex-shrink-0">
        {/* QR Code linking to public verification */}
        <div className="w-20 h-20 bg-white rounded-lg border border-green-200 flex items-center justify-center p-1">
          <img
            src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(verifyUrl)}`}
            alt="Certificate QR Code"
            className="w-full h-full"
          />
        </div>
        <a
          href={verifyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-green-600 hover:text-green-800 font-medium underline"
        >
          Verify Certificate
        </a>
      </div>
    </div>
  )
}

// ─── Student Quiz Section ────────────────────────────────────
// Shows published quizzes for the course with attempt history.
function StudentQuizSection({ courseId, studentId }) {
  const [quizzes, setQuizzes] = useState([])
  const [attempts, setAttempts] = useState({})
  const [loading, setLoading] = useState(true)
  const [activeQuiz, setActiveQuiz] = useState(null)

  useEffect(() => { loadQuizzes() }, [courseId])

  const loadQuizzes = async () => {
    setLoading(true)
    try {
      let published = data.filter(q => q.is_published)
      if (published.length === 0 && (courseId === personalBrandingCourse.id || courseId === 'a1000000-0000-0000-0000-000000000001')) {
        published = (personalBrandingCourse.quizzes || []).map(q => ({
          ...q,
          is_published: true,
        }))
      }
      setQuizzes(published)

      // Load attempts for each quiz
      if (studentId && published.length > 0) {
        const attemptsMap = {}
        for (const quiz of published) {
          const a = await getStudentAttempts(quiz.id, studentId)
          attemptsMap[quiz.id] = a
        }
        setAttempts(attemptsMap)
      }
    } catch (err) { console.error(err) }
    finally { setLoading(false) }
  }

  if (loading) return null
  if (quizzes.length === 0) return null

  // If student is taking a quiz, show the QuizTaker
  if (activeQuiz) {
    return (
      <QuizTaker
        quizId={activeQuiz}
        studentId={studentId}
        onComplete={() => { setActiveQuiz(null); loadQuizzes() }}
      />
    )
  }

  return (
    <div className="bg-white rounded-xl border border-neutral-200 p-6">
      <h3 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
        <FileText className="w-5 h-5 text-primary-500" />
        Course Quizzes
      </h3>
      <div className="space-y-3">
        {quizzes.map(quiz => {
          const quizAttempts = attempts[quiz.id] || []
          const bestAttempt = quizAttempts.length > 0
            ? quizAttempts.reduce((best, a) => (a.percentage || 0) > (best.percentage || 0) ? a : best, quizAttempts[0])
            : null

          return (
            <div key={quiz.id} className="border border-gray-100 rounded-lg hover:border-primary-200 transition-colors">
              <div className="flex items-center justify-between p-3">
                <div>
                  <p className="text-sm font-medium text-gray-800">{quiz.title}</p>
                  <p className="text-xs text-gray-400">Passing: {quiz.passing_score}%</p>
                  {bestAttempt && (
                    <div className="flex items-center gap-1.5 mt-1">
                      {bestAttempt.passed
                        ? <CheckCircle className="w-3.5 h-3.5 text-green-500" />
                        : <XCircle className="w-3.5 h-3.5 text-red-400" />
                      }
                      <span className={`text-xs font-medium ${bestAttempt.passed ? 'text-green-600' : 'text-red-500'}`}>
                        Best: {bestAttempt.percentage}%
                      </span>
                      <span className="text-xs text-gray-400">({quizAttempts.length} attempt{quizAttempts.length !== 1 ? 's' : ''})</span>
                    </div>
                  )}
                </div>
                <Button
                  variant={bestAttempt?.passed ? 'outline' : 'primary'}
                  size="sm"
                  onClick={() => setActiveQuiz(quiz.id)}
                >
                  <PlayCircle className="w-3.5 h-3.5 mr-1.5" />
                  {bestAttempt ? (bestAttempt.passed ? 'Retake' : 'Try Again') : 'Start Quiz'}
                </Button>
              </div>
              {/* Detailed attempt history with answer breakdown */}
              {quizAttempts.length > 0 && (
                <div className="px-3 pb-3">
                  <QuizAttemptHistory
                    quizId={quiz.id}
                    studentId={studentId}
                    quizTitle={quiz.title}
                    passingScore={quiz.passing_score}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
