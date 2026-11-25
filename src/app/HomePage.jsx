import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useRole } from './RoleProvider'
import PublicTopNav from './PublicTopNav'
import SiteFooter from './SiteFooter'
import SEOHead from '../modules/fatwa-platform/components/SEOHead'
import FlashcardSlider from './FlashcardSlider'
import { supabase } from '../lib/supabase'
import { Button, Input, cn } from '../shared/ui'
import {
  BookOpen,
  GraduationCap,
  Heart,
  ArrowRight,
  CheckCircle,
  PlayCircle,
  History,
  Scale,
  Lightbulb,
  ChevronRight,
  ChevronLeft,
  Verified,
} from 'lucide-react'

// Quiet Urdu section label: the page's signature detail
function SectionLabel({ ur, en, className = '' }) {
  return (
    <p className={cn('font-urdu text-2xl leading-none text-primary-600', className)} dir="rtl" lang="ur" title={en}>
      {ur}
      <span className="sr-only"> {en}</span>
    </p>
  )
}

// ─── Hero ────────────────────────────────────────────────────
function Hero() {
  const navigate = useNavigate()
  const { role } = useRole()
  return (
    <section className="relative overflow-hidden bg-white py-12 sm:py-16 lg:py-20">
      {/* Mobile background */}
      <div className="absolute inset-0 lg:hidden pointer-events-none">
        <img src="/assets/open.webp" alt="" className="absolute inset-0 w-full h-full object-cover opacity-10" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-8 w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center relative">
        {/* LEFT CONTENT */}
        <div className="lg:col-span-6 text-center lg:text-left">
          <p className="inline-flex items-center gap-2 text-sm text-neutral-600">
            <span className="w-2 h-2 rounded-full bg-primary-500" />
            Enrollment open for 2026
          </p>

          <h1 className="mt-4 font-display font-medium text-3xl sm:text-4xl lg:text-5xl text-neutral-900 leading-tight">
            Cultivating spiritual clarity &{" "}
            <span className="text-primary-600">scholarly excellence</span>
          </h1>

          <p className="mt-6 text-base sm:text-lg text-neutral-600 max-w-xl mx-auto lg:mx-0 leading-relaxed">
            Darse Nizami, Hifz, short courses and fatwa guidance for students, with Shariah advisory and corporate training for institutions across Pakistan.
          </p>

          {/* Dual Pathways */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-8 text-left">
            {[
              {
                title: 'For students & seekers',
                desc: 'Traditional and specialized academic pathways for personal and spiritual growth.',
                tags: ['Darse Nizami', 'Short courses', 'Fatwa'],
                cta: 'Explore academy',
                variant: 'primary',
                to: role ? '/short-courses' : '/login',
              },
              {
                title: 'For businesses & institutions',
                desc: 'Shariah compliance solutions, corporate training programs and institutional consultancy.',
                tags: ['Shariah advisory', 'Corporate training'],
                cta: 'Consultancy & training',
                variant: 'outline',
                to: '/services',
              },
            ].map((path) => (
              <div key={path.title} className="p-5 rounded-xl border border-neutral-200 bg-neutral-50 hover:bg-white hover:border-neutral-300 transition-colors duration-200 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display font-medium text-base text-neutral-900">{path.title}</h3>
                  <p className="text-sm text-neutral-500 mt-2 leading-relaxed">{path.desc}</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    {path.tags.map((tag) => (
                      <span key={tag} className="text-xs text-neutral-600 bg-white px-2 py-0.5 rounded-md border border-neutral-200">{tag}</span>
                    ))}
                  </div>
                </div>
                <Button
                  variant={path.variant}
                  size="sm"
                  onClick={() => navigate(path.to)}
                  className="w-full justify-center text-sm font-medium"
                >
                  <span>{path.cta}</span>
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT IMAGE */}
        <div className="hidden lg:block lg:col-span-6">
          <figure className="relative rounded-2xl overflow-hidden shadow-lg border border-neutral-200 bg-neutral-800 aspect-[4/3]">
            <img
              src="https://lh3.googleusercontent.com/aida-public/AB6AXuCVyIumR3cEwDm2nAkUwl9GiaqyYdFPZXH5ngcwRNI3P6DwEPdNH8dVXFIc1atFf9dKXuEDggXaSAU5fPhDMJcA7Amr4_QoAD6GD5ye3R8Y3_KM9Ec2T_kG-niClN5__EKORM8wMF15m9R_7ZviZPVLMonZOzHeMD1Jls1QqxTE2DKm519SRQxcEX7iJpuGVIpoZkifTUESDQYPTh5UxJThKoMjiQu9yCl5Nowa9kUYqaugENuMeFvgGeuj628lf9kh37ddmuOLIng"
              alt="Arches of a mosque prayer hall"
              className="absolute inset-0 w-full h-full object-cover"
              onError={(e) => { e.target.style.display = "none" }}
            />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/60 to-transparent" />
            <figcaption className="absolute bottom-6 left-6 right-6">
              <p className="font-display font-medium text-lg text-white">Traditional wisdom</p>
              <p className="text-sm text-white/80 mt-1">Reviving the legacy of Islamic scholarship</p>
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  )
}


// ─── Vision Section ──────────────────────────────────────────
function Vision() {
  const cards = [
    { icon: GraduationCap, title: 'Educational Excellence', desc: 'Maintaining the highest standards in teaching, training, learning, and research to ensure quality education and professional development.' },
    { icon: Lightbulb, title: 'Lifelong Learning', desc: 'Learning is a continuous journey — we encourage personal, professional, and spiritual growth at every stage of life.' },
    { icon: Heart, title: 'Service to Humanity', desc: 'Committed to serving society through beneficial knowledge, ethical guidance, welfare initiatives, and community development.' },
  ]

  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: 0.15,
      },
    },
  }

  const cardVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.5,
        ease: [0, 0, 0.2, 1],
      },
    },
  }

  return (
    <section className="py-16 sm:py-24 bg-neutral-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between mb-10 sm:mb-16 gap-4 sm:gap-6">
          <div className="max-w-2xl">
            <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900 mb-3 sm:mb-4">Our core values</h2>
            <p className="text-sm sm:text-lg text-neutral-500">At Hidayat, our work is guided by a strong set of values that define our mission, culture, and commitment to excellence.</p>
          </div>
          <div className="h-px flex-grow bg-neutral-200 mx-8 hidden md:block" />
        </div>
        <motion.div
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 sm:gap-8"
          variants={containerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-50px' }}
        >
          {cards.map(({ icon: Icon, title, desc }) => (
            <motion.div
              key={title}
              variants={cardVariants}
              className="p-6 sm:p-8 rounded-xl bg-white border border-neutral-200 hover:border-neutral-300 transition-colors duration-200 group"
            >
              <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-6 bg-primary-50 group-hover:bg-primary-500 transition-colors duration-200">
                <Icon className="w-6 h-6 text-primary-600 group-hover:text-white transition-colors duration-200" />
              </div>
              <h3 className="font-display font-semibold text-lg sm:text-xl text-neutral-900 mb-2 sm:mb-4">{title}</h3>
              <p className="text-sm sm:text-base text-neutral-500 leading-relaxed">{desc}</p>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </section>
  )
}

// ─── Upcoming Course Video Section ───────────────────────────
function UpcomingCourseVideo() {
  return (
    <section className="py-16 sm:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-16 items-center">
          {/* Left — Video */}
          <div className="rounded-xl overflow-hidden shadow-lg border border-neutral-200 aspect-video">
            <iframe
              src="https://www.youtube.com/embed/7isIOkZx36E"
              title="Upcoming Course — Hidayat"
              className="w-full h-full"
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>

          {/* Right — Text */}
          <div className="space-y-5 sm:space-y-6 text-center lg:text-left">
            <p className="inline-flex items-center gap-2 text-sm text-neutral-600">
              <PlayCircle className="w-4 h-4 text-primary-600" />
              Coming soon
            </p>
            <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900 leading-tight">
              Our upcoming course
            </h2>
            <p className="text-sm sm:text-lg text-neutral-500 max-w-lg mx-auto lg:mx-0 leading-relaxed">
              A new journey into the depths of Islamic knowledge. Stay tuned for our latest course designed to nurture both the mind and the soul with authentic scholarship.
            </p>
            <ul className="space-y-3 text-left max-w-md mx-auto lg:mx-0">
              <li className="flex items-start gap-3">
                <CheckCircle className="w-4 h-4 text-primary-600 mt-1 flex-shrink-0" />
                <span className="text-sm sm:text-base text-neutral-600">Expert scholars with decades of teaching experience</span>
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle className="w-4 h-4 text-primary-600 mt-1 flex-shrink-0" />
                <span className="text-sm sm:text-base text-neutral-600">Structured curriculum rooted in classical texts</span>
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle className="w-4 h-4 text-primary-600 mt-1 flex-shrink-0" />
                <span className="text-sm sm:text-base text-neutral-600">Certificate upon completion</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}


// ─── Featured Courses Bento Grid ─────────────────────────────
function Courses() {
  const navigate = useNavigate()
  return (
    <section id="programs" className="py-16 sm:py-24 bg-white overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="text-center mb-10 sm:mb-16">
          <SectionLabel ur="نصاب" en="Academic Paths" />
          <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900 mt-3">Discover our curriculum</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 sm:gap-6">
          {/* Main featured card */}
          <div className="sm:col-span-2 lg:col-span-7 group relative rounded-xl overflow-hidden bg-primary-800 border border-neutral-200 shadow-sm hover:border-neutral-300 transition-colors duration-200 h-[280px] sm:h-[400px]">
            <p className="absolute top-6 right-6 sm:top-10 sm:right-10 font-urdu text-5xl sm:text-7xl leading-none text-white/15 select-none" dir="rtl" lang="ur" aria-hidden="true">درس نظامی</p>
            <div className="relative h-full p-6 sm:p-10 flex flex-col justify-end max-w-lg">
              <span className="text-sm text-white/70 mb-3">8-year program</span>
              <h3 className="font-display font-medium text-xl sm:text-3xl text-white mb-2 sm:mb-4">Darse Nizami (Alim Course)</h3>
              <p className="text-white/80 text-sm sm:text-base mb-4 sm:mb-8 line-clamp-2 sm:line-clamp-none">Comprehensive study of Arabic linguistics, Fiqh, Usul, Hadith, and Tafsir.</p>
              <button
                onClick={() => navigate('/dars-e-nizami')}
                className="text-white font-medium flex items-center gap-2"
              >
                <span>Learn more</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Hifz card */}
          <div className="lg:col-span-5 bg-white rounded-xl p-6 sm:p-8 border border-neutral-200 shadow-sm hover:border-neutral-300 transition-colors duration-200 flex flex-col h-auto sm:h-[400px]">
            <div className="w-12 h-12 sm:w-14 sm:h-14 bg-primary-50 rounded-xl flex items-center justify-center mb-4 sm:mb-6">
              <BookOpen className="w-6 h-6 sm:w-7 sm:h-7 text-primary-500" />
            </div>
            <h3 className="font-display font-semibold text-lg sm:text-xl text-neutral-900 mb-2 sm:mb-3">Hifz-ul-Qur'an</h3>
            <p className="text-sm sm:text-base text-neutral-500 mb-4 sm:mb-auto leading-relaxed">Dedicated environment for the memorization of the Holy Qur'an with focus on Tajweed.</p>
            <div className="pt-4 sm:pt-6 border-t border-neutral-200 mt-4 sm:mt-6 flex justify-between items-center">
              <span className="text-sm text-neutral-600">Limited seats</span>
              <Link to="/hifz" className="text-primary-500 font-medium text-sm underline underline-offset-4">Enroll now</Link>
            </div>
          </div>

          {/* Smaller course cards */}
          {[
            { icon: History, title: 'Arabic Language', desc: 'Master classical Arabic grammar and morphology.', badge: '3 Months' },
            { icon: Scale, title: 'Islamic Finance', desc: "Modern financial transactions according to Shari'ah.", badge: 'Weekend' },
            { icon: Lightbulb, title: 'Foundations of Belief', desc: 'Strengthening the Aqeedah of Ahlus-Sunnah.', badge: 'Open now' },
          ].map(({ icon: Icon, title, desc, badge }) => (
            <div key={title} className="lg:col-span-4 bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 shadow-sm hover:border-neutral-300 transition-colors duration-200">
              <div className="flex justify-between items-start mb-4 sm:mb-6">
                <Icon className="w-6 h-6 text-primary-600" />
                <span className="text-xs text-neutral-500">{badge}</span>
              </div>
              <h3 className="font-display font-semibold text-lg sm:text-xl text-neutral-900 mb-2 sm:mb-3">{title}</h3>
              <p className="text-sm sm:text-base text-neutral-500">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}


// ─── Darul Ifta / Fatwas Section ─────────────────────────────
function FatwaSection() {
  const navigate = useNavigate()
  const [fatwas, setFatwas] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const loadFatwas = async () => {
      try {
        const { data } = await supabase
          .from('fatwas')
          .select('id, title, question, category_1, created_at, slug')
          .order('created_at', { ascending: false })
          .limit(4)

        if (data) setFatwas(data)
      } catch (err) {
        console.error('Failed to load fatwas for homepage:', err)
      } finally {
        setLoading(false)
      }
    }
    loadFatwas()
  }, [])

  const fmt = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <section className="py-16 sm:py-24 bg-neutral-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-12 items-start">
          <div className="lg:col-span-4">
            <div className="lg:sticky lg:top-28 space-y-4 sm:space-y-6 text-center lg:text-left">
              <SectionLabel ur="دار الافتاء" en="Darul Ifta Guidance" />
              <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900">Recent fatwas</h2>
              <p className="text-sm sm:text-base text-neutral-500 leading-relaxed max-w-md mx-auto lg:mx-0">
                Our Darul Ifta provides scholarly answers to your personal and communal questions.
              </p>
              <Button
                variant="primary"
                size="md"
                onClick={() => navigate('/darul-ifta')}
              >
                Browse all fatwas
              </Button>
            </div>
          </div>
          <div className="lg:col-span-8 space-y-4 sm:space-y-6">
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-8 h-8 border-[3px] border-primary-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : fatwas.length === 0 ? (
              <p className="text-neutral-400 text-center py-12">No fatwas available yet.</p>
            ) : (
              fatwas.map((fatwa) => {
                // Titles are Urdu, which the ASCII slugify turned into an empty
                // string. Use the stored slug, or the exact id route.
                const href = fatwa.slug ? `/darul-ifta/${fatwa.slug}` : `/darul-ifta/id/${fatwa.id}`
                return (
                  <div
                    key={fatwa.id}
                    onClick={() => navigate(href)}
                    className="bg-white p-5 sm:p-8 rounded-xl border border-neutral-200 shadow-sm hover:shadow-md transition-shadow duration-200 group cursor-pointer"
                  >
                    <div className="flex items-center justify-between mb-3 sm:mb-4 flex-wrap gap-2">
                      {fatwa.category_1 && (
                        <span className="text-sm text-primary-700 bg-primary-50 px-2 py-0.5 rounded-md font-urdu">
                          {fatwa.category_1}
                        </span>
                      )}
                      <span className="text-xs text-neutral-400">{fmt(fatwa.created_at)}</span>
                    </div>
                    <h4
                      className="font-semibold text-lg sm:text-xl text-neutral-900 mb-2 sm:mb-3 group-hover:text-primary-500 transition-colors font-urdu leading-relaxed"
                      dir="rtl"
                    >
                      {fatwa.title || fatwa.question}
                    </h4>
                    {fatwa.question && fatwa.title && (
                      <p className="text-sm sm:text-base text-neutral-500 line-clamp-2 font-urdu" dir="rtl">
                        {fatwa.question}
                      </p>
                    )}
                    <div className="mt-4 flex items-center gap-1 text-primary-600 font-medium text-sm">
                      <span>Read full fatwa</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

// ─── Gallery Auto-Slider ─────────────────────────────────────
const GALLERY_IMAGES = [
  '/gallery/20230520_194340.webp',
  '/gallery/IMG-20181213-WA0023.webp',
  '/gallery/IMG-20181223-WA0019.webp',
  '/gallery/IMG-20181223-WA0022.webp',
  '/gallery/PicsArt_10-08-09.25.32.webp',
  '/gallery/Workshop-Nov.-2017-Highlights-006.webp',
  '/gallery/Workshop-Nov.-2017-Highlights-008.webp',
]

function GallerySlider() {
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrent((prev) => (prev + 1) % GALLERY_IMAGES.length)
    }, 4000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section className="py-16 sm:py-24 bg-neutral-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        <div className="text-center mb-10">
          <SectionLabel ur="جھلکیاں" en="Gallery" />
          <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900 mt-3">Moments at Hidayat</h2>
        </div>

        {/* Slider */}
        <div className="relative rounded-2xl overflow-hidden shadow-lg border border-neutral-200 aspect-[16/7] bg-neutral-900">
          {GALLERY_IMAGES.map((src, i) => (
            <img
              key={src}
              src={src}
              alt={`Hidayat gallery ${i + 1}`}
              loading="lazy"
              width={1200}
              height={525}
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${i === current ? 'opacity-100' : 'opacity-0'}`}
            />
          ))}

          {/* Overlay gradient */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent pointer-events-none" />

          {/* Dots */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2">
            {GALLERY_IMAGES.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrent(i)}
                className={`w-2.5 h-2.5 rounded-full transition-colors ${i === current ? 'bg-white w-6' : 'bg-white/50 hover:bg-white/80'}`}
                aria-label={`Go to image ${i + 1}`}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

// ─── Trainers Carousel ───────────────────────────────────────
const TRAINER_CATEGORIES = [
  {
    title: 'Islamic Studies',
    icon: GraduationCap,
    trainers: [
      { name: 'Dr. Molana Khalil Ahmad Thanvi', role: 'Islamic Scholar & Author', desc: 'PhD from University of Karachi. Author of 20+ books. Muhaddith and Head of Research at Jamia Darul Uloom Islamia Lahore. Expert in Islamic Banking, Shariah advisory, and financial engineering.' },
      { name: 'Dr. Muhammad Saad Siddiqui', role: 'Professor & Chairman, Islamic Studies', desc: 'Post-Doctorate from Malaysia, PhD from University of the Punjab. 25+ years in education. Professor and Chairman of Islamic Studies at University of the Punjab.' },
      { name: 'Mufti Muhammad Akram', role: 'Mufti & Islamic Auditor', desc: 'Serving at Jamia Darul Uloom Islamia Lahore. Specialist in Takhassus fil Fiqh, Islamic auditing, financial evaluation, and management systems.' },
      { name: 'Hafiz Muhammad Ibrahim Salik', role: 'Researcher', desc: 'Associated with Idara Ashraf-ul-Tehqiq Lahore. Pursuing M.Phil from UMT. Expert in Hadith studies, Islamic organizational management, and personal development.' },
    ],
  },
  {
    title: 'Islamic Banking, Takaful & Finance',
    icon: Scale,
    trainers: [
      { name: 'Mufti Muhammad Nadeem Ahmad', role: 'Islamic Banking Specialist', desc: 'Background from Darul Uloom Karachi and Jamia Darul Uloom Islamia Lahore. Expert in risk mitigation, Islamic financial product development, and Shariah-compliant systems.' },
      { name: 'Dr. Mufti Munib Siddiqui', role: 'Head of Research & Trainings', desc: 'Dars-e-Nizami, MBA, PhD in Management. Multiple certifications in Islamic Finance. Active in promoting Islamic Finance through research, education, conferences, and consultancy at national and international levels.' },
    ],
  },
  {
    title: 'Food Safety & Halal Assurance',
    icon: Verified,
    trainers: [
      { name: 'Dr. Muhammad Ashraf Ali Farooqui', role: 'Halal Food Researcher', desc: 'PhD scholar in genetic modification and Halal food systems. Researcher and thesis supervisor at Jamia Darul Uloom Islamia Lahore. Expert in Halal certification, food processing, and slaughtering systems.' },
      { name: 'Dr. M. Asif Iftikhar Siddiqui', role: 'Dairy & Food Scientist', desc: 'PhD in Dairy Technology from UVAS. 25+ years of industry experience. Expert in food quality systems, ISO standards, HACCP, FSSC auditing, and Halal food certification.' },
    ],
  },
  {
    title: 'Insurance & Risk Management',
    icon: CheckCircle,
    trainers: [
      { name: 'Mr. Tassawar Abbas Jaffery', role: 'VP Operations, Century Insurance', desc: 'MBA in Insurance & Risk Management from Hailey College. 15+ years in multinational insurance organizations. Author of multiple research articles and industry reports.' },
      { name: 'Mr. Zulfiqar Ali Khan', role: 'EVP, EFU General Insurance', desc: 'ACII London and ARe certifications from USA. Vice Chairman of Lahore Insurance Institute. Extensive expertise in insurance, finance, reinsurance, and risk management.' },
      { name: 'Ms. Farkhanda Jabeen', role: 'VP, EFU General Insurance', desc: 'Fellow member of Chartered Insurance Institute London. Expert in underwriting, brokerage, risk management, and reinsurance. Founding member of Hidayat.' },
    ],
  },
  {
    title: 'Entrepreneurship, Business & Research',
    icon: Lightbulb,
    trainers: [
      { name: 'Dr. Sheikh Usman Yousaf', role: 'Assistant Professor, Hailey College', desc: 'PhD in Management from Malaysia, MBA in Banking & Finance. Expert in entrepreneurship, business development, leadership, and motivational training.' },
      { name: 'Mr. Tahir Iftikhar', role: 'Director, Hidayat', desc: 'Renowned entrepreneur with diversified experience in business management, logistics, merchandising, and organizational leadership. CEO of Atlantic Logistics.' },
      { name: 'Ms. Hafsa Siddiqui', role: 'Research & Management', desc: 'M.Phil in Management Sciences from University of the Punjab. Expert in academic writing, organizational behavior, business management, and research methodology.' },
      { name: 'Muhammad Moeez Siddiqui', role: 'Finance & Banking', desc: 'Founding member of Hidayat. Business graduate with experience at Deloitte and State Bank of Pakistan. Expert in accounting, finance, banking operations, and auditing.' },
    ],
  },
]

const TITLES = /^(Dr\.|Molana|Mufti|Hafiz|Mr\.|Ms\.|M\.)$/
function initials(name) {
  const parts = name.split(/\s+/).filter((w) => !TITLES.test(w))
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

function TrainersCarousel() {
  const [activeIndex, setActiveIndex] = useState(0)
  const total = TRAINER_CATEGORIES.length
  const current = TRAINER_CATEGORIES[activeIndex]
  const Icon = current.icon

  const goNext = () => setActiveIndex((prev) => (prev + 1) % total)
  const goPrev = () => setActiveIndex((prev) => (prev - 1 + total) % total)

  return (
    <section className="py-16 sm:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        {/* Header */}
        <div className="text-center mb-10">
          <SectionLabel ur="اساتذہ" en="Our Team" />
          <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900 mt-3">Profile of trainers</h2>
          <p className="text-sm sm:text-base text-neutral-500 mt-3 max-w-2xl mx-auto">
            Our distinguished panel of scholars, researchers, trainers, and industry experts bring together academic excellence, practical experience, and deep Islamic understanding.
          </p>
        </div>

        {/* Category Navigation */}
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={goPrev}
            className="w-10 h-10 rounded-full border border-neutral-200 flex items-center justify-center hover:bg-primary-50 hover:border-primary-300 transition-colors"
            aria-label="Previous category"
          >
            <ChevronLeft className="w-5 h-5 text-neutral-600" />
          </button>

          <div className="flex-1 text-center px-4">
            <div className="flex items-center justify-center gap-2 mb-1">
              <Icon className="w-4 h-4 text-neutral-500" />
              <h3 className="font-display font-medium text-lg sm:text-xl text-neutral-900">{current.title}</h3>
            </div>
            <p className="text-xs text-neutral-400">{activeIndex + 1} / {total}</p>
          </div>

          <button
            onClick={goNext}
            className="w-10 h-10 rounded-full border border-neutral-200 flex items-center justify-center hover:bg-primary-50 hover:border-primary-300 transition-colors"
            aria-label="Next category"
          >
            <ChevronRight className="w-5 h-5 text-neutral-600" />
          </button>
        </div>

        {/* Dots */}
        <div className="flex justify-center gap-2 mb-8">
          {TRAINER_CATEGORIES.map((cat, i) => (
            <button
              key={cat.title}
              onClick={() => setActiveIndex(i)}
              className={`w-2.5 h-2.5 rounded-full transition-colors ${i === activeIndex ? 'bg-primary-500 w-6' : 'bg-neutral-300 hover:bg-neutral-400'}`}
              aria-label={`Go to ${cat.title}`}
            />
          ))}
        </div>

        {/* Trainer Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {current.trainers.map((trainer) => (
            <div key={trainer.name} className="bg-neutral-50 rounded-xl border border-neutral-200 p-6">
              <div className="w-12 h-12 bg-white border border-neutral-200 rounded-full flex items-center justify-center mb-4 font-display font-medium text-primary-700" aria-hidden="true">
                {initials(trainer.name)}
              </div>
              <h4 className="font-display font-semibold text-neutral-900 text-sm mb-1">{trainer.name}</h4>
              <p className="text-xs text-primary-600 font-medium mb-3">{trainer.role}</p>
              <p className="text-xs text-neutral-500 leading-relaxed">{trainer.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// ─── Newsletter CTA ──────────────────────────────────────────
function Newsletter() {
  return (
    <section className="py-16 sm:py-24 bg-primary-800 text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <h2 className="font-display font-medium text-2xl sm:text-3xl text-white mb-4 sm:mb-6">Join our global scholarly community</h2>
          <p className="text-sm sm:text-lg text-white/80 mb-8 sm:mb-10">Subscribe to receive monthly insights, newly published Fatwas, and updates on our upcoming short courses.</p>
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
            <Input
              className="flex-grow bg-white/10 border-white/20 rounded-lg px-4 sm:px-6 py-3 sm:py-4 h-auto text-white placeholder:text-white/50 focus:ring-2 focus:ring-white/50 focus:border-white/50 focus:bg-white/20"
              placeholder="Your email address"
              type="email"
            />
            <Button
              variant="primary"
              size="lg"
              className="bg-white text-primary-800 hover:bg-neutral-100 hover:text-primary-900"
            >
              Subscribe
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}

// ─── Page Assembly ───────────────────────────────────────────
export default function HomePage() {
  const { role } = useRole()

  const homeStructuredData = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      'name': 'Hidayat',
      'url': 'https://hidayat.org',
      'potentialAction': {
        '@type': 'SearchAction',
        'target': 'https://hidayat.org/fatwas/search?q={search_term_string}',
        'query-input': 'required name=search_term_string'
      }
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      'name': 'Hidayat',
      'url': 'https://hidayat.org',
      'logo': 'https://hidayat.org/assets/LOGO_HIDAYAT.png'
    }
  ]

  return (
    <div className="font-sans scroll-smooth bg-neutral-50 text-neutral-800 selection:bg-primary-100 selection:text-primary-900">
      <SEOHead
        title="Hidayat | Islamic Knowledge & Professional Development Platform"
        description="Hidayat is a comprehensive platform for Islamic education, traditional academic courses, research publications, and scholarly Darul Ifta fatwa guidance."
        canonicalUrl="https://hidayat.org"
        structuredData={homeStructuredData}
      />
      <PublicTopNav />
      <Hero />

      <Vision />

      {/* About Hidayat */}
      <section className="py-16 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <div className="space-y-5">
              <SectionLabel ur="تعارف" en="About Us" className="text-left" />
              <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900">About Hidayat</h2>
              <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
                Hidayat is a dynamic platform dedicated to professional excellence, intellectual development, Islamic guidance, and capacity building through modern education, training, research, and consultancy services. Established with the vision of nurturing competent individuals and progressive institutions, Hidayat serves both the public and private sectors across Pakistan.
              </p>
              <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
                At Hidayat, we believe that true success is achieved through the balanced integration of professional competence, ethical values, and continuous learning. Our programs are carefully designed to empower individuals, organizations, students, professionals, and entrepreneurs with the practical skills, strategic mindset, and Islamic guidance required to thrive in today's rapidly evolving world.
              </p>
            </div>
            <div className="space-y-4">
              <h3 className="font-display font-semibold text-lg text-neutral-800 mb-4">Our key services</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  'Banking & Finance Training',
                  'Corporate Training',
                  'Research & Gap Analysis',
                  'Shariah Consultancy',
                  'Virtual Learning Programs',
                  'Online Dar-ul-Ifta',
                  'Leadership Programs',
                  'Islamic Financial Advisory',
                ].map(service => (
                  <div key={service} className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary-600 mt-0.5 flex-shrink-0" />
                    <span className="text-sm text-neutral-600">{service}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Director's Message */}
      <section className="py-16 sm:py-24 bg-neutral-50">
        <div className="max-w-4xl mx-auto px-4 sm:px-8 text-center">
          <SectionLabel ur="پیغامِ مدیر" en="Director's Message" />
          <h2 className="font-display font-medium text-2xl sm:text-3xl text-neutral-900 mt-3 mb-8">Welcome to Hidayat</h2>
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm p-8 sm:p-12 text-left space-y-4">
            <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
              Since its inception, Hidayat has remained committed to providing quality education, professional development, and intellectual growth opportunities that prepare individuals to excel academically, personally, professionally, and spiritually. Our mission is not only to educate, but to inspire individuals to become responsible professionals, ethical leaders, and valuable contributors to society.
            </p>
            <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
              We emphasize bridging the gap between academic concepts and professional practice through active participation, industry collaboration, interactive learning methodologies, and skill-based training programs. Our objective is to equip participants with the confidence, competence, and vision required to face the challenges of an increasingly competitive global environment.
            </p>
            <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
              We pray that Allah Subhanahu Wa Ta'ala grants us wisdom, sincerity, and strength to continue fulfilling this noble mission with dedication and excellence.
            </p>
            <div className="pt-6 border-t border-neutral-200 mt-6">
              <p className="font-display font-semibold text-neutral-900">Dr. Mufti Munib Siddiqui</p>
              <p className="text-sm text-neutral-500">Director, Hidayat</p>
            </div>
          </div>
        </div>
      </section>

      {/* Gallery Auto-Slider */}
      <GallerySlider />

      {/* Profile of trainers — Sliding Carousel */}
      <TrainersCarousel />

      <FlashcardSlider />
      <UpcomingCourseVideo />
      <Courses />
      <FatwaSection />
      <Newsletter />
      <SiteFooter />
    </div>
  )
}
