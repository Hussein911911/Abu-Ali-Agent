/** Public bootstrap defaults only — never put server secrets here.
 * Plain ESM works with both older Pages bundlers and Node test runners.
 * Keep these two fields aligned with public/config.json (security test enforced).
 * Kept outside functions/ so it cannot become an unintended HTTP route.
 */
export default Object.freeze({
  supabaseUrl: 'https://hqrprutdylqjjhceprxk.supabase.co',
  supabaseKey: 'sb_publishable_9I9CjmTQD6-IzAJ0YBQWIA_ho4Lm_3a',
});
