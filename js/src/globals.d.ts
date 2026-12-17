// The page's i18n runtime (js/i18n.js), loaded before the game bundle.
interface VoiceClipInfo { key: string; url: string; seconds: number; words: number[] | null }
interface I18nApi {
  readonly lang: string
  t(key: string, vars?: Record<string, string | number>): string
  has(key: string): boolean
  applyStatic(root?: ParentNode | Element): void
  load(cb: () => void): void
  voice(key: string): string
  voiceClip(key: string): VoiceClipInfo | null
}
interface Window {
  I18n: I18nApi
  T: (key: string, vars?: Record<string, string | number>) => string
  /** QA hooks (tools/qa): read-only state and a few test controls */
  __prism?: unknown
  webkitAudioContext?: typeof AudioContext
}
declare const T: (key: string, vars?: Record<string, string | number>) => string
declare const I18n: I18nApi
