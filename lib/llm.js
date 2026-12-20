import { DeepeduError } from './errors.js'

export async function listCatalog(ctx) {
  if (typeof ctx.llm?.listProviders !== 'function' || typeof ctx.llm?.listModels !== 'function') return []
  const models = []
  for (const provider of ctx.llm.listProviders()) {
    if (typeof provider?.id !== 'string' || provider.id === '') continue
    try {
      const listed = await ctx.llm.listModels(provider.id)
      for (const model of listed) {
        if (typeof model?.id !== 'string' || model.id === '') continue
        models.push({
          provider: provider.id,
          providerName: typeof provider.name === 'string' && provider.name !== '' ? provider.name : provider.id,
          model: model.id,
          label: typeof model.name === 'string' && model.name !== '' ? model.name : model.id,
          vision: Array.isArray(model.inputModalities) ? model.inputModalities.includes('image') : null,
        })
      }
    } catch (error) {
      // 这个提供方的模型目录暂时读不到，选择列表里先不列出它。
      void error
    }
  }
  return models
}

export function resolveRoute(ctx, settings) {
  const hasProvider = settings.provider !== undefined
  const hasModel = settings.model !== undefined
  if (hasProvider !== hasModel) {
    throw new DeepeduError(503, 'model/misconfigured', 'provider 与 model 必须同时配置')
  }
  if (hasProvider) return { provider: settings.provider, model: settings.model }
  const selection = ctx.get?.('agentDefaultModel')?.currentSelection?.()
  if (selection === undefined || selection === null
    || typeof selection.provider !== 'string' || typeof selection.model !== 'string') {
    throw new DeepeduError(503, 'model/unconfigured', '没有可用的默认模型，请先在设置里选择模型')
  }
  return { provider: selection.provider, model: selection.model }
}

export async function prepareCall(ctx, settings, signal) {
  const route = resolveRoute(ctx, settings)
  let supportsImage = false
  let label = route.model
  let call
  try {
    call = await ctx.llm.prepareCall(
      { provider: route.provider, model: route.model, maxTokens: settings.maxOutputTokens },
      signal,
      (controls, model) => {
        supportsImage = model?.inputModalities?.includes('image') === true
        if (typeof model?.name === 'string' && model.name.trim() !== '') label = model.name
        const effort = settings.reasoningEffort ?? model?.reasoning?.efforts?.[0]?.id
        return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
      },
    )
  } catch (error) {
    if (signal?.aborted) throw new DeepeduError(499, 'job/cancelled', '任务已取消或超时')
    throw new DeepeduError(503, 'model/unavailable', error instanceof Error ? error.message : String(error))
  }
  return { route, call, supportsImage, label }
}

export function extractJson(text) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
    if (fence !== null) {
      try { return JSON.parse(fence[1]) } catch { /* continue */ }
    }
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try { return JSON.parse(trimmed.slice(start, end + 1)) } catch { /* continue */ }
    }
    const aStart = trimmed.indexOf('[')
    const aEnd = trimmed.lastIndexOf(']')
    if (aStart >= 0 && aEnd > aStart) {
      try { return JSON.parse(trimmed.slice(aStart, aEnd + 1)) } catch { /* continue */ }
    }
  }
  return undefined
}

export async function completeJson(ctx, settings, input) {
  const timeoutController = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    timeoutController.abort()
  }, settings.timeoutMs)
  const signal = input.signal === undefined
    ? timeoutController.signal
    : AbortSignal.any([input.signal, timeoutController.signal])
  const abortFailure = () => (timedOut
    ? new DeepeduError(504, 'model/timeout', `模型在 ${Math.round(settings.timeoutMs / 1000)} 秒内没有完成，请重试`)
    : new DeepeduError(499, 'job/cancelled', '任务已取消'))
  try {
    const prepared = await prepareCall(ctx, settings, signal)
    if (input.requireVision === true && prepared.supportsImage !== true) {
      throw new DeepeduError(415, 'model/no-vision', `当前模型「${prepared.label}」不支持图片输入，请换用支持图片的模型后再解析试卷`)
    }
    const content = [{ type: 'text', text: input.user }]
    for (const image of input.images ?? []) {
      content.push({ type: 'image', attachment: image })
    }
    let text = ''
    let failureReason
    try {
      for await (const chunk of prepared.call.stream({
        ...prepared.call.config,
        system: input.system,
        messages: [{ role: 'user', content }],
        signal,
        purpose: input.purpose ?? 'deepedu',
      })) {
        if (chunk.type === 'text-delta') text += chunk.text
        else if (chunk.type === 'finish' && chunk.reason?.kind !== 'stop') failureReason = chunk.reason
      }
    } catch (error) {
      if (signal.aborted) throw abortFailure()
      throw new DeepeduError(502, 'model/failed', error instanceof Error ? error.message : String(error))
    }
    if (failureReason !== undefined) {
      if (failureReason.kind === 'aborted') throw abortFailure()
      const failure = failureReason.failure
      const reason = typeof failure?.message === 'string' && failure.message !== '' ? failure.message : '模型调用失败'
      throw new DeepeduError(502, 'model/failed', reason)
    }
    const parsed = extractJson(text)
    if (parsed === undefined) {
      throw new DeepeduError(502, 'model/bad-output', '模型返回的不是可解析的 JSON，可以重试一次', text.slice(0, 3000))
    }
    return { value: parsed, model: { provider: prepared.route.provider, model: prepared.route.model, label: prepared.label } }
  } finally {
    clearTimeout(timer)
  }
}

const PROBE_TTL_MS = 60_000
const probeCache = new Map()

export async function probeModel(ctx, settings) {
  const key = `${settings.provider ?? ''}/${settings.model ?? ''}`
  const cached = probeCache.get(key)
  if (cached !== undefined && Date.now() - cached.at < PROBE_TTL_MS) return cached.value
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const prepared = await prepareCall(ctx, settings, controller.signal)
    const value = {
      provider: prepared.route.provider,
      model: prepared.route.model,
      label: prepared.label,
      vision: prepared.supportsImage,
    }
    probeCache.set(key, { at: Date.now(), value })
    return value
  } finally {
    clearTimeout(timer)
  }
}

export async function saveAttachment(ctx, image) {
  try {
    return await ctx.attachments.saveImage({
      data: new Uint8Array(image.bytes),
      mediaType: image.mediaType,
      name: image.name ?? `deepedu.${image.extension}`,
    })
  } catch (error) {
    throw new DeepeduError(413, 'upload/too-large', `图片无法保存：${error instanceof Error ? error.message : String(error)}`)
  }
}
