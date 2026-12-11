import { expect, it } from 'vitest'

import { citationLocaleForLanguage } from './citation-locale'

it('selects the Japanese citation locale for the Japanese UI', () => {
  expect(citationLocaleForLanguage('ja')).toBe('ja-JP')
  expect(citationLocaleForLanguage('ja-JP')).toBe('ja-JP')
  expect(citationLocaleForLanguage('zh-Hans')).toBe('zh-CN')
  expect(citationLocaleForLanguage('zh-CN')).toBe('zh-CN')
  expect(citationLocaleForLanguage('en')).toBe('en-US')
  expect(citationLocaleForLanguage(undefined)).toBe('en-US')
})
