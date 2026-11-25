import { create } from 'zustand'
import { supabase } from '../../../lib/supabase'
import { incrementFatwaView } from '../utils/incrementView'
import { generateSlug, categorySlug } from '../utils/slugGenerator'

// Cache duration: 5 minutes in milliseconds
const CACHE_DURATION = 5 * 60 * 1000

// Columns for list views (cards, category pages). The full `answer` HTML is
// deliberately left out: cards never show it and it is the largest column,
// so fetching it for every card multiplied the payload many times over.
const LIST_COLUMNS = 'id, title, question, fatwa_ref, dar_ul_ifta, category_1, category_2, category_3, created_at, slug, view_count'

// Columns for the detail page, which renders the answer.
const DETAIL_COLUMNS = 'id, title, question, answer, fatwa_ref, dar_ul_ifta, category_1, category_2, category_3, created_at, slug, view_count'

// Page size for category listings.
export const CATEGORY_PAGE_SIZE = 30

// A cached list row has no answer; only rows fetched for the detail page do.
const hasAnswer = (fatwa) => typeof fatwa?.response_text === 'string'

/**
 * Normalize a fatwa row from the `fatwas` table into the shape
 * expected by the platform components.
 */
function normalizeFatwa(row, existingSlugs) {
  const rawTitle = row.title || row.question || ''
  // Strip institution suffix from title
  const cleanTitle = rawTitle
    .replace(/C-جامعہ-علوم-اسلامیہ-علامہ-محمد-یوسف-بنوری-ٹاؤن/g, '')
    .replace(/جامعہ علوم اسلامیہ علامہ محمد یوسف بنوری ٹاؤن/g, '')
    .trim()

  const slug = row.slug || generateSlug(rawTitle, row.id, existingSlugs)
  existingSlugs.add(slug)
  return {
    id: String(row.id),
    title: cleanTitle || rawTitle,
    slug,
    // Stored slugs can be looked up again; generated ones cannot, so link by id.
    path_segment: row.slug ? row.slug : `id/${row.id}`,
    question_text: row.question,
    // undefined (not null) when the row came from a list query without the answer
    response_text: row.answer,
    fatwa_ref: row.fatwa_ref || null,
    category_1: row.category_1 || null,
    category_2: row.category_2 || null,
    category_3: row.category_3 || null,
    dar_ul_ifta: (row.dar_ul_ifta && row.dar_ul_ifta.trim() !== 'جامعہ علوم اسلامیہ علامہ محمد یوسف بنوری ٹاؤن|') ? row.dar_ul_ifta : null,
    view_count: row.view_count || 0,
    published_at: row.created_at,
    created_at: row.created_at,
    status: 'published',
  }
}

/**
 * Fetch every row of get_fatwa_category_counts. PostgREST caps a response at
 * 1,000 rows and there are more category combinations than that, so a single
 * call silently dropped categories and undercounted the rest. The RPC orders
 * by the category columns, so paging is stable.
 */
async function fetchAllCategoryCounts() {
  const PAGE = 1000
  const MAX_ROWS = 50000
  let rows = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await supabase
      .rpc('get_fatwa_category_counts')
      .range(from, from + PAGE - 1)
    if (error) return { data: null, error }
    rows = rows.concat(data || [])
    if (!data || data.length < PAGE) break
  }
  return { data: rows, error: null }
}

/**
 * Build a nested category tree from category rows (category_1, category_2, category_3, count).
 */
function buildCategoryTreeFromCounts(rows) {
  const tree = {}

  for (const row of rows) {
    const { category_1, category_2, category_3, count } = row
    if (!category_1) continue

    if (!tree[category_1]) {
      tree[category_1] = { name: category_1, slug: categorySlug(category_1), count: 0, children: {} }
    }
    tree[category_1].count += count

    if (category_2) {
      if (!tree[category_1].children[category_2]) {
        tree[category_1].children[category_2] = { name: category_2, slug: categorySlug(category_2), count: 0, children: {} }
      }
      tree[category_1].children[category_2].count += count

      if (category_3) {
        if (!tree[category_1].children[category_2].children[category_3]) {
          tree[category_1].children[category_2].children[category_3] = { name: category_3, slug: categorySlug(category_3), count: 0, children: {} }
        }
        tree[category_1].children[category_2].children[category_3].count += count
      }
    }
  }

  return tree
}

/**
 * Build category tree from a flat array of fatwas (fallback).
 */
function buildCategoryTree(fatwas) {
  const tree = {}

  for (const fatwa of fatwas) {
    const { category_1, category_2, category_3 } = fatwa
    if (!category_1) continue

    if (!tree[category_1]) {
      tree[category_1] = { name: category_1, slug: categorySlug(category_1), count: 0, children: {} }
    }
    tree[category_1].count++

    if (category_2) {
      if (!tree[category_1].children[category_2]) {
        tree[category_1].children[category_2] = { name: category_2, slug: categorySlug(category_2), count: 0, children: {} }
      }
      tree[category_1].children[category_2].count++

      if (category_3) {
        if (!tree[category_1].children[category_2].children[category_3]) {
          tree[category_1].children[category_2].children[category_3] = { name: category_3, slug: categorySlug(category_3), count: 0, children: {} }
        }
        tree[category_1].children[category_2].children[category_3].count++
      }
    }
  }

  return tree
}

export const useFatwaStore = create((set, get) => ({
  // Data
  fatwas: [],
  categories: {},
  loading: false,
  lastFetched: null,

  // Lightweight home page data
  latestFatwas: [],
  popularFatwas: [],
  totalCount: 0,
  institutionList: [],

  // Category page cache: { [categoryName]: fatwa[] }
  categoryFatwas: {},
  // Whether another page exists for a cached category: { [categoryName]: boolean }
  categoryHasMore: {},
  categoryLoading: false,

  // Actions

  /**
   * Fetch lightweight data for the home page:
   * - Categories with counts (via grouped query)
   * - Latest 6 fatwas
   * - Total count
   * - Institutions list
   * Does NOT fetch all ~50k rows.
   */
  fetchFatwas: async () => {
    const { lastFetched, loading } = get()

    if (loading) return
    if (lastFetched && Date.now() - lastFetched < CACHE_DURATION) return

    set({ loading: true })

    try {
      // Fetch lightweight home-page data in parallel.
      const [latestRes, popularRes, categoriesRes, countRes, institutionsRes] = await Promise.all([
        // Latest 6 fatwas
        supabase
          .from('fatwas')
          .select(LIST_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(6),

        // Most viewed fatwas
        supabase
          .from('fatwas')
          .select(LIST_COLUMNS)
          .order('view_count', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(6),

        // All distinct category combinations with counts (all pages)
        fetchAllCategoryCounts(),

        // Total count
        supabase
          .from('fatwas')
          .select('id', { count: 'exact', head: true }),

        // Distinct institutions (limited — deduplication happens client-side)
        supabase
          .from('fatwas')
          .select('dar_ul_ifta')
          .not('dar_ul_ifta', 'is', null)
          .limit(100),
      ])

      // Process latest and most-viewed fatwas independently.
      const latestSlugs = new Set()
      const popularSlugs = new Set()
      const latestFatwas = (latestRes.data || []).map(row => normalizeFatwa(row, latestSlugs))
      const popularFatwas = (popularRes.data || []).map(row => normalizeFatwa(row, popularSlugs))

      // Process categories — use RPC if available, otherwise fallback
      let categories = {}
      if (categoriesRes.error) {
        // Fallback: paginate through all category columns (lightweight — only 3 small text fields per row)
        console.log('[FatwaStore] RPC not available, using fallback category fetch')
        const PAGE_SIZE = 1000
        const MAX_ROWS = 15000 // Cap fallback to prevent excessive requests
        let allCatData = []
        let from = 0
        let hasMore = true

        while (hasMore && from < MAX_ROWS) {
          const { data: catData } = await supabase
            .from('fatwas')
            .select('category_1, category_2, category_3')
            .not('category_1', 'is', null)
            .range(from, from + PAGE_SIZE - 1)

          allCatData = allCatData.concat(catData || [])
          hasMore = catData && catData.length === PAGE_SIZE
          from += PAGE_SIZE
        }

        if (allCatData.length > 0) {
          // Count occurrences manually
          const countMap = {}
          for (const row of allCatData) {
            const key = `${row.category_1}||${row.category_2 || ''}||${row.category_3 || ''}`
            if (!countMap[key]) countMap[key] = { ...row, count: 0 }
            countMap[key].count++
          }
          categories = buildCategoryTreeFromCounts(Object.values(countMap))
        }
      } else {
        categories = buildCategoryTreeFromCounts(categoriesRes.data || [])
      }

      // Total count
      const totalCount = countRes.count || 0

      // Institutions — filter out corrupted names and specific excluded institutions
      const EXCLUDED_INSTITUTIONS = ['جامعہ علوم اسلامیہ علامہ محمد یوسف بنوری ٹاؤن']
      const institutionSet = new Set()
      for (const row of (institutionsRes.data || [])) {
        if (row.dar_ul_ifta && !row.dar_ul_ifta.includes('\uFFFD') && !row.dar_ul_ifta.includes('�') && !EXCLUDED_INSTITUTIONS.includes(row.dar_ul_ifta.trim())) {
          institutionSet.add(row.dar_ul_ifta)
        }
      }
      const institutionList = [...institutionSet]

      set({
        fatwas: latestFatwas,
        categories,
        latestFatwas,
        popularFatwas,
        totalCount,
        institutionList,
        loading: false,
        lastFetched: Date.now(),
      })
    } catch (err) {
      console.error('[FatwaStore] Unexpected error:', err)
      set({ loading: false })
    }
  },

  /**
   * Fetch one page of fatwas for a category (on-demand when user navigates).
   * Pages are appended to the per-category cache, so returning to a category
   * shows what was already loaded. `categoryHasMore[cacheKey]` says whether
   * another page exists.
   *
   * @param {number} [page=0] - zero-based page index
   */
  fetchFatwasByCategory: async (cat1, cat2, cat3, page = 0) => {
    const cacheKey = [cat1, cat2, cat3].filter(Boolean).join('||')
    const cached = get().categoryFatwas[cacheKey]
    const loadedPages = cached ? Math.ceil(cached.length / CATEGORY_PAGE_SIZE) : 0
    if (cached && (page < loadedPages || get().categoryHasMore[cacheKey] === false)) return cached

    set({ categoryLoading: true })

    try {
      const from = page * CATEGORY_PAGE_SIZE
      let query = supabase
        .from('fatwas')
        .select(LIST_COLUMNS)
        .eq('category_1', cat1)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + CATEGORY_PAGE_SIZE - 1)

      if (cat2) query = query.eq('category_2', cat2)
      if (cat3) query = query.eq('category_3', cat3)

      const { data, error } = await query

      if (error) {
        console.error('[FatwaStore] Category fetch error:', error.message)
        set({ categoryLoading: false })
        return cached || []
      }

      const previous = page === 0 ? [] : (cached || [])
      const existingSlugs = new Set(previous.map(f => f.slug))
      const pageRows = (data || []).map(row => normalizeFatwa(row, existingSlugs))
      const seen = new Set(previous.map(f => f.id))
      const fatwas = [...previous, ...pageRows.filter(f => !seen.has(f.id))]

      set(state => ({
        categoryFatwas: { ...state.categoryFatwas, [cacheKey]: fatwas },
        categoryHasMore: { ...state.categoryHasMore, [cacheKey]: pageRows.length === CATEGORY_PAGE_SIZE },
        categoryLoading: false,
      }))

      return fatwas
    } catch (err) {
      console.error('[FatwaStore] Category fetch error:', err)
      set({ categoryLoading: false })
      return cached || []
    }
  },

  /**
   * Fetch a single fatwa by its exact numeric ID.
   * This is the reliable lookup path — no title collisions, uses the
   * primary-key index (fast), and never returns the wrong fatwa.
   */
  fetchFatwaById: async (id) => {
    if (!id) return null

    // Check in-memory caches first (list rows carry no answer, so they don't count)
    const existing = get().fatwas.find(f => String(f.id) === String(id) && hasAnswer(f))
    if (existing) return existing

    set({ loading: true })
    try {
      const { data, error } = await supabase
        .from('fatwas')
        .select(DETAIL_COLUMNS)
        .eq('id', id)
        .single()

      if (error || !data) {
        set({ loading: false })
        return null
      }

      const found = normalizeFatwa(data, new Set())
      set(state => ({
        fatwas: [...state.fatwas.filter(f => f.id !== found.id), found],
        loading: false,
      }))
      return found
    } catch (err) {
      set({ loading: false })
      return null
    }
  },

  /**
   * Fetch a single fatwa by slug-matching.
   * Prefers an exact slug column lookup (fast, reliable). Falls back to
   * title/question ilike only if the slug column is not yet populated.
   */
  fetchFatwaBySlug: async (slug) => {
    // 0. Exact slug column match (fast, uses idx_fatwas_slug)
    {
      const { data: slugMatch } = await supabase
        .from('fatwas')
        .select(DETAIL_COLUMNS)
        .eq('slug', slug)
        .limit(1)
        .maybeSingle()

      if (slugMatch) {
        const found = normalizeFatwa(slugMatch, new Set())
        set(state => ({
          fatwas: [...state.fatwas.filter(f => f.id !== found.id), found],
          loading: false,
        }))
        return found
      }
    }

    return get()._fetchFatwaBySlugFallback(slug)
  },

  /**
   * Legacy fallback: slug → search-text → ilike lookup.
   * Used only when the slug column is not populated for a row.
   */
  _fetchFatwaBySlugFallback: async (slug) => {
    // First check if we already have it in memory (with its answer)
    const existing = get().fatwas.find(f => f.slug === slug && hasAnswer(f))
    if (existing) return existing

    // Convert slug back to search text (replace hyphens with spaces)
    const searchText = slug.replace(/-/g, ' ').trim()

    // Sanitize before interpolating into a PostgREST `.or()` filter string.
    // 1) Strip characters with structural meaning in or() filters — commas
    //    separate conditions, parentheses group them, and quotes/backslashes
    //    can break out of the value — preventing filter injection (V-2).
    // 2) Escape SQL LIKE wildcards so they match literally.
    const sanitizeForOrFilter = (str) =>
      str
        .replace(/[,()"\\*]/g, ' ')
        .replace(/%/g, '\\%')
        .replace(/_/g, '\\_')
        .replace(/\s+/g, ' ')
        .trim()

    set({ loading: true })

    try {
      const escaped = sanitizeForOrFilter(searchText.slice(0, 50))
      // Search by title using ilike (case-insensitive pattern match)
      let { data, error } = await supabase
        .from('fatwas')
        .select(DETAIL_COLUMNS)
        .or(`title.ilike.%${escaped}%,question.ilike.%${escaped}%`)
        .limit(20)

      if (error || !data || data.length === 0) {
        // Fallback: try with first few words only
        const shortEscaped = sanitizeForOrFilter(searchText.split(' ').slice(0, 5).join(' '))
        const fallback = await supabase
          .from('fatwas')
          .select(DETAIL_COLUMNS)
          .or(`title.ilike.%${shortEscaped}%,question.ilike.%${shortEscaped}%`)
          .limit(20)

        if (fallback.error || !fallback.data || fallback.data.length === 0) {
          set({ loading: false })
          return null
        }
        data = fallback.data
      }

      const existingSlugs = new Set()
      const fatwas = (data || []).map(row => normalizeFatwa(row, existingSlugs))
      const found = fatwas.find(f => f.slug === slug)

      if (found) {
        set(state => ({
          fatwas: [...state.fatwas.filter(f => f.id !== found.id), found],
          loading: false,
        }))
        return found
      }

      // If exact slug match fails, return the first result as best match
      if (fatwas.length > 0) {
        const bestMatch = fatwas[0]
        set(state => ({
          fatwas: [...state.fatwas.filter(f => f.id !== bestMatch.id), bestMatch],
          loading: false,
        }))
        return bestMatch
      }

      set({ loading: false })
      return null
    } catch (err) {
      set({ loading: false })
      return null
    }
  },

  /**
   * Increment view count for a fatwa.
   */
  incrementView: async (id) => {
    const incremented = await incrementFatwaView(id)
    // Undefined keeps compatibility with older/mocked helpers; false is a real failure.
    if (incremented === false) return

    const bump = (fatwa) => String(fatwa.id) === String(id)
      ? { ...fatwa, view_count: (fatwa.view_count || 0) + 1 }
      : fatwa

    set(state => ({
      fatwas: state.fatwas.map(bump),
      latestFatwas: state.latestFatwas.map(bump),
      popularFatwas: state.popularFatwas.map(bump),
      categoryFatwas: Object.fromEntries(
        Object.entries(state.categoryFatwas).map(([key, fatwas]) => [key, fatwas.map(bump)])
      ),
    }))
  },

  /**
   * Get the computed category tree.
   */
  getCategoryTree: () => {
    const { categories, fatwas } = get()
    if (Object.keys(categories).length > 0 || fatwas.length === 0) return categories

    const counts = new Map()
    for (const fatwa of fatwas) {
      if (!fatwa.category_1) continue
      const key = `${fatwa.category_1}||${fatwa.category_2 || ''}||${fatwa.category_3 || ''}`
      const current = counts.get(key) || {
        category_1: fatwa.category_1,
        category_2: fatwa.category_2,
        category_3: fatwa.category_3,
        count: 0,
      }
      current.count += 1
      counts.set(key, current)
    }
    return buildCategoryTreeFromCounts([...counts.values()])
  },

  /**
   * Find a fully loaded fatwa (with its answer) by slug from local state.
   */
  getFatwaBySlug: (slug) => {
    // Only rows fetched for the detail page carry the answer; list rows don't.
    return get().fatwas.find(f => f.slug === slug && hasAnswer(f))
  },

  /**
   * Filter fatwas by category hierarchy (from local cache).
   */
  getFatwasByCategory: (cat1, cat2, cat3) => {
    const cacheKey = [cat1, cat2, cat3].filter(Boolean).join('||')
    const cached = get().categoryFatwas[cacheKey]
    if (cached) return cached

    // Fallback: filter from whatever we have in memory
    return get().fatwas.filter(f => {
      if (f.category_1 !== cat1) return false
      if (cat2 && f.category_2 !== cat2) return false
      if (cat3 && f.category_3 !== cat3) return false
      return true
    })
  },
}))
