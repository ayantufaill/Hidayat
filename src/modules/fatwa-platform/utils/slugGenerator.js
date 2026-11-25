/**
 * Slugify helper that supports lowercase ASCII alphanumeric text and hyphens.
 * Produces URL-friendly strings matching /^[a-z0-9]+(-[a-z0-9]+)*$/.
 * Replaces spaces, slashes, and special characters with hyphens or removes them.
 *
 * @param {string} text - Text to slugify
 * @returns {string} URL-safe slug
 */
export function slugify(text) {
  if (!text || typeof text !== 'string') return ''

  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')     // Remove non-alphanumeric characters (except space/hyphen)
    .trim()
    .replace(/[\s_]+/g, '-')          // Replace spaces and underscores with hyphens
    .replace(/-+/g, '-')             // Collapse multiple hyphens
    .replace(/^-|-$/g, '')           // Trim leading/trailing hyphens
}

/**
 * Slug for a category name that keeps Urdu/Arabic letters.
 * `slugify` strips every non-ASCII character, and almost all category
 * names are Urdu, so it turned them into empty strings and every category
 * link pointed at `/fatwas/category/`. This keeps the letters, swaps
 * whitespace for hyphens and drops characters that break a URL path.
 * React Router decodes the path back to these same characters.
 *
 * @param {string} text - Category name
 * @returns {string} URL path segment
 */
export function categorySlug(text) {
  if (!text || typeof text !== 'string') return ''

  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[/?#%\\.]+/g, ' ')     // Characters with meaning in a URL path
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Generates a URL-friendly slug from a fatwa title/question.
 * Preserves alphanumeric characters and matches formatting regex.
 * Appends ID suffix if slug already exists in the provided set.
 *
 * @param {string} title - The fatwa title/question to slugify
 * @param {string|number} id - The unique fatwa ID (used for deduplication)
 * @param {Set<string>} existingSlugs - Set of already-used slugs
 * @returns {string} A unique, URL-safe slug
 */
export function generateSlug(title, id, existingSlugs = new Set()) {
  let slug = slugify(title)

  // Truncate to 80 chars max (safe limit before appending ID if needed)
  if (slug.length > 80) {
    slug = slug.slice(0, 80).replace(/-$/, '')
  }

  const cleanId = String(id).toLowerCase().replace(/[^a-z0-9]/g, '')
  const safeId = cleanId || 'id'

  // If slug is empty (e.g., all characters were non-latin), use the ID
  if (!slug) {
    slug = `fatwa-${safeId}`
  }

  // Ensure uniqueness by appending ID if slug already exists
  if (existingSlugs.has(slug)) {
    slug = `${slug}-${safeId}`
  }

  return slug
}

/**
 * URL path segment for a fatwa, relative to the module base path.
 * The `slug` column is empty in production, so a slug made up in the browser
 * cannot be looked up again after a refresh or from a shared link. Fatwas
 * without a stored slug are linked by their id instead.
 *
 * @param {{ slug?: string, id?: string|number, path_segment?: string }} fatwa
 * @returns {string} e.g. "some-slug" or "id/5d3cd51d-a637-48bd-87b8-271c099ea0f0"
 */
export function fatwaPathSegment(fatwa) {
  if (!fatwa) return ''
  if (fatwa.path_segment) return fatwa.path_segment
  const legacyId = idFromGeneratedSlug(fatwa.slug)
  if (legacyId) return `id/${legacyId}`
  if (fatwa.slug) return fatwa.slug
  return `id/${fatwa.id}`
}

/**
 * Recover the uuid from a slug the browser generated as `fatwa-<32 hex>`
 * (generateSlug strips the hyphens). Links of this shape were shared before
 * fatwas were linked by id, and the slug column never matches them.
 *
 * @param {string} slug
 * @returns {string|null} uuid, or null when the slug is not of that shape
 */
export function idFromGeneratedSlug(slug) {
  const m = /^fatwa-([0-9a-f]{32})$/i.exec(slug || '')
  if (!m) return null
  const h = m[1].toLowerCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
