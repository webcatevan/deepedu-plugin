import { integer, nonEmpty } from './errors.js'

const DEFAULT_MAX_OUTPUT_TOKENS = 8192
const DEFAULT_TIMEOUT_MS = 240_000
const DEFAULT_MAX_IMAGE_BYTES = 12 * 1024 * 1024
const DEFAULT_MAX_PDF_BYTES = 32 * 1024 * 1024
const DEFAULT_MAX_PAGES = 20

export const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const DIFFICULTIES = ['basic', 'standard', 'advanced', 'challenge']
export const RESULTS = ['correct', 'wrong', 'partial', 'blank', 'unknown']
export const QUESTION_TYPES = ['choice', 'fill', 'judge', 'calc', 'short', 'reading', 'cloze', 'writing', 'other']

export function resolveSettings(config) {
  const raw = config !== null && typeof config === 'object' ? config : {}
  return {
    provider: nonEmpty(raw.provider),
    model: nonEmpty(raw.model),
    reasoningEffort: nonEmpty(raw.reasoningEffort),
    dataDir: nonEmpty(raw.dataDir),
    maxOutputTokens: integer(raw.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS, 256, 32_768),
    timeoutMs: integer(raw.timeoutMs, DEFAULT_TIMEOUT_MS, 10_000, 600_000),
    maxImageBytes: integer(raw.maxImageBytes, DEFAULT_MAX_IMAGE_BYTES, 64 * 1024, 32 * 1024 * 1024),
    maxPdfBytes: integer(raw.maxPdfBytes, DEFAULT_MAX_PDF_BYTES, 1024, 64 * 1024 * 1024),
    maxPages: integer(raw.maxPages, DEFAULT_MAX_PAGES, 1, 40),
    parseConcurrency: integer(raw.parseConcurrency, 3, 1, 6),
    reviewConfidence: typeof raw.reviewConfidence === 'number' ? Math.min(1, Math.max(0, raw.reviewConfidence)) : 0.85,
    exampleWeakPointLimit: integer(raw.exampleWeakPointLimit, 3, 1, 8),
  }
}
