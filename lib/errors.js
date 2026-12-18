/** 带 HTTP 状态与稳定 code 的失败，路由层直接翻译成响应。 */
export class DeepeduError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {string} [raw]
   */
  constructor(status, code, message, raw) {
    super(message)
    this.status = status
    this.code = code
    this.raw = raw
  }
}

export function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export function failure(status, code, message, raw) {
  const error = { code, message }
  if (typeof raw === 'string' && raw !== '') error.raw = raw
  return json({ error }, status)
}

export function errorResponse(error) {
  if (error instanceof DeepeduError) return failure(error.status, error.code, error.message, error.raw)
  if (error !== null && typeof error === 'object' && error.code === 'NOT_FOUND') {
    return failure(404, 'paper/not-found', error.message)
  }
  console.error('[deepedu]', error)
  return failure(500, 'internal', error instanceof Error ? error.message : String(error))
}

export async function readJson(request) {
  const text = await request.text()
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    throw new DeepeduError(400, 'request/invalid', '请求体不是合法 JSON')
  }
}

export function textField(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

export function integer(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function numberOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}
