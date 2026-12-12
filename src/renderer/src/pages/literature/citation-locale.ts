import type { LiteratureCitationLocale } from '@aipoch/literature-citations/contracts'

// UI languages and stored citation tags share this map. Japanese uses the CSL ja-JP locale.
export const citationLocaleForLanguage = (tag: string | undefined): LiteratureCitationLocale => {
  if (tag === 'ja' || tag === 'ja-JP') return 'ja-JP'
  if (tag === 'zh-Hans' || tag === 'zh-CN') return 'zh-CN'
  return 'en-US'
}
