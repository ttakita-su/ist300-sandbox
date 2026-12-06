// Photo search with both keys set: Google Cloud Vision's reverse image search finds pages that
// show the same item, and Claude (ANTHROPIC_PHOTO_MODEL, e.g. claude-haiku-5-5) names it, brand,
// model and color, for the Bing Shopping search. Both look at the photo at the same time. If
// Claude can't name it, Google's best guess is the name; if Google finds nothing, Claude's name
// still searches. Only when both fail does the search fail, with Claude's reason.

/**
 * @param {{ engine: 'google', identify: Function }} google from createGoogleVision()
 * @param {{ engine: 'claude', model: string, perHour?: number, identify: Function }} claude from createClaudeVision()
 * @returns {{ engine: 'google-claude', model: string, perHour?: number, identify(bytes: Uint8Array, mime: string, opts?: { deadline?: number }): Promise<object> }}
 *   perHour: Claude's hourly cap, the one its failure reasons name (npm start gives both the same)
 */
export function createCombinedVision(google, claude) {
  async function identify(bytes, mime, opts = {}) {
    const [seen, named] = await Promise.all([
      google.identify(bytes, mime, opts).catch(() => ({ ok: false, status: 'unavailable', code: 'error' })),
      claude.identify(bytes, mime, opts).catch(() => ({ ok: false, status: 'unavailable', code: 'error' })),
    ]);
    // Pages only when Google answered: no `pages` at all means Google failed, not that it found none.
    if (named.ok) return seen.ok && Array.isArray(seen.pages) ? { ...named, pages: seen.pages } : named;
    if (seen.ok) return seen;
    return named;
  }
  return { engine: 'google-claude', model: `web-detection + ${claude.model}`, perHour: claude.perHour, identify };
}
