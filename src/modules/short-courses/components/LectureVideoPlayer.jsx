import { useEffect, useRef, useState } from 'react'
import { Lock, Video } from 'lucide-react'
import { useWatchProgress } from '../hooks/useWatchProgress'
import { toWatchPercent } from '../lib/watchMilestones'

// Lecture video players. Progress is saved through useWatchProgress, which
// writes at 25/50/75% and completes the lecture at 90% (or when it ends).

/** How often the on-screen progress bar reads the player position. */
const TRACK_INTERVAL_MS = 5000

/**
 * @param {string|null|undefined} url
 * @returns {string|null} 11-character YouTube video id
 */
export function getYouTubeId(url) {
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
  } catch { }

  return null
}

let youTubeApiPromise = null

/** Load the YouTube IFrame API once for the whole page. */
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (youTubeApiPromise) return youTubeApiPromise

  youTubeApiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve(window.YT)
    }
    const tag = document.createElement('script')
    tag.src = 'https://www.youtube.com/iframe_api'
    tag.onerror = () => {
      youTubeApiPromise = null
      reject(new Error('YouTube player could not load'))
    }
    document.head.appendChild(tag)
  })
  return youTubeApiPromise
}

function LockedVideo() {
  return (
    <div className="aspect-video bg-gray-900 rounded-xl flex items-center justify-center relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-primary-900/80 to-gray-900/90" />
      <div className="relative z-10 text-center px-6">
        <Lock className="w-10 h-10 mx-auto mb-4 text-white/70" strokeWidth={1.5} />
        <p className="text-white font-semibold text-lg mb-2">Enroll to Watch</p>
        <p className="text-white/60 text-sm max-w-sm">This lecture is only available to enrolled students.</p>
      </div>
    </div>
  )
}

function VideoInProduction() {
  return (
    <div className="aspect-video bg-neutral-900 rounded-xl flex items-center justify-center relative overflow-hidden border border-neutral-800">
      <div className="text-center px-6 space-y-2">
        <Video className="w-8 h-8 mx-auto mb-2 text-neutral-400" strokeWidth={1.5} />
        <p className="text-white font-semibold text-base">Video Lecture in Production</p>
        <p className="text-neutral-400 text-xs sm:text-sm max-w-md">
          The video for this lecture is currently being prepared. You have full access to study the complete masterclass notes and script below.
        </p>
      </div>
    </div>
  )
}

function DirectVideo({ src, progress }) {
  return (
    <div className="aspect-video bg-black rounded-xl overflow-hidden shadow-lg relative">
      <video
        controls
        src={src}
        className="w-full h-full"
        controlsList="nodownload"
        onTimeUpdate={(e) => progress.report(toWatchPercent(e.currentTarget.currentTime, e.currentTarget.duration))}
        onEnded={() => progress.report(100)}
      />
    </div>
  )
}

function YouTubeLecture({ videoId, title, progress }) {
  const [playing, setPlaying] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const containerRef = useRef(null)
  const { report } = progress

  useEffect(() => {
    if (!playing) return undefined
    let cancelled = false
    let player = null
    let timer = null

    const readPosition = () => {
      if (!player?.getCurrentTime) return
      report(toWatchPercent(player.getCurrentTime(), player.getDuration()))
    }

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !containerRef.current) return
        player = new YT.Player(containerRef.current, {
          videoId,
          playerVars: { autoplay: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, playsinline: 1, enablejsapi: 1 },
          events: {
            onReady: (e) => {
              e.target.playVideo()
              timer = setInterval(readPosition, TRACK_INTERVAL_MS)
            },
            onStateChange: (e) => {
              if (e.data === YT.PlayerState.ENDED) report(100)
              else if (e.data === YT.PlayerState.PAUSED) readPosition()
            },
          },
        })
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true)
      })

    return () => {
      cancelled = true
      clearInterval(timer)
      try { player?.destroy() } catch { /* player already gone */ }
    }
  }, [playing, videoId, report])

  if (loadFailed) {
    return (
      <div className="aspect-video bg-neutral-900 rounded-xl flex items-center justify-center">
        <p className="text-neutral-300 text-sm px-6 text-center">The video player could not load. Check your connection and refresh the page.</p>
      </div>
    )
  }

  return (
    <div className="aspect-video rounded-xl overflow-hidden shadow-lg relative group select-none bg-black">
      {playing ? (
        <>
          <div ref={containerRef} className="w-full h-full" />
          {/* Watch progress indicator */}
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/30 z-30">
            <div
              className="h-full bg-green-500 transition-ui duration-1000"
              style={{ width: `${progress.watchPercent}%` }}
            />
          </div>
          {/* Watermark */}
          <div className="absolute top-3 left-3 z-20 pointer-events-none opacity-40">
            <span className="text-white text-xs font-semibold tracking-wider bg-black/30 px-2 py-0.5 rounded">
              HIDAYAT
            </span>
          </div>
          {/* Auto-complete badge */}
          {progress.completed && (
            <div className="absolute top-3 right-3 z-20 bg-green-500/90 text-white text-xs font-semibold px-2 py-0.5 rounded-full">
              ✓ Completed
            </div>
          )}
        </>
      ) : (
        <>
          <div className="w-full h-full absolute inset-0 z-0">
            <img
              src={`https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`}
              alt={title}
              className="w-full h-full object-cover opacity-80"
              onError={(e) => { e.target.src = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` }}
            />
          </div>
          <div
            className="absolute inset-0 z-10 flex items-center justify-center cursor-pointer bg-black/20 hover:bg-black/30 transition-colors"
            onClick={() => setPlaying(true)}
          >
            <div className="w-20 h-20 rounded-full bg-white/90 shadow-2xl flex items-center justify-center transition-transform">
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

/**
 * Lecture video. Shows a lock when the viewer has no access; otherwise plays
 * YouTube or an uploaded file and records the student's progress.
 *
 * @param {{ url: string, title: string, isEnrolled: boolean, courseId?: string, lectureId?: string, studentId?: string|null, onComplete?: () => void }} props
 */
export function ProtectedVideoPlayer({ url, title, isEnrolled, courseId, lectureId, studentId, onComplete }) {
  const progress = useWatchProgress({
    courseId,
    lectureId,
    studentId: isEnrolled ? studentId : null,
    onComplete,
  })
  const videoId = getYouTubeId(url)

  if (!isEnrolled) return <LockedVideo />
  if (videoId) return <YouTubeLecture videoId={videoId} title={title} progress={progress} />

  const trimmed = typeof url === 'string' ? url.trim() : ''
  const isDirectVideo = /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(trimmed) || trimmed.includes('/storage/')
  if (isDirectVideo) return <DirectVideo src={trimmed} progress={progress} />
  return <VideoInProduction />
}

/** Course promo video: a plain YouTube embed, no tracking. */
export function YouTubeEmbed({ url, title }) {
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
