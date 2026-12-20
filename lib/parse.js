import { DeepeduError, numberOr, textField } from './errors.js'
import { completeJson, saveAttachment } from './llm.js'
import { QUESTION_TYPES, RESULTS } from './settings.js'

const PARSE_SYSTEM = `你是试卷识别助手。只根据页面图片里看得见的内容输出 JSON，不要编造看不见的作答。
看不清的作答或对错标 unknown。学生已经写下答案时，不要标 blank。
公式用 $...$ 或 $$...$$。
看图选择题必须把选项文字写全；图在选项里时，options 写成「A. 见图中选项 A」这种可核对的文字，并把 needsFigure 设为 true。
题目带图、写了「如图」，或解题要看图时，needsFigure 为 true，并给出 figureBox。figureBox 的 x、y、w、h 是相对本页宽高的 0 到 1 比例，原点在左上角，框住该题的图和标注。没有图时 figureBox 为 null。
难度默认 standard；只有明确的压轴题、附加题、选做提高题才标 challenge。`

function parseUser(page, total, meta) {
  return `这是一份试卷的第 ${page} / ${total} 页。
已知信息：学科=${meta.subject || '未知'}；年级=${meta.grade || '未知'}；考试=${meta.title || '未知'}。
请输出 JSON：
{
  "subject": "推断学科",
  "grade": "推断年级",
  "title": "推断考试名",
  "questions": [
    {
      "number": "1",
      "section": "一、选择题",
      "groupId": null,
      "groupMaterial": "",
      "type": "choice|fill|judge|calc|short|reading|cloze|writing|other",
      "stem": "题干",
      "options": ["A. ..."],
      "maxScore": 3,
      "studentAnswer": "识别到的作答，没有则空字符串",
      "referenceAnswer": "参考答案，不确定可空",
      "mark": "correct|wrong|partial|blank|unknown",
      "earnedScore": null,
      "knowledgePoints": ["考点"],
      "sourceDifficulty": "standard|challenge",
      "confidence": 0.0,
      "needsFigure": false,
      "figureBox": null,
      "continuesFromPrevious": false
    }
  ]
}
阅读理解/完形等共用材料的小题使用同一个 groupId，并填写 groupMaterial。
本页只出现上一页题目的后半段时，把 continuesFromPrevious 设为 true，题号写成原题号或「原题号-续」。
同一大题的 (1)(2) 小问如果各自计分，保持分开，不要合并成一题。`
}

export function asResult(mark, studentAnswer) {
  const answer = String(studentAnswer ?? '').trim()
  if (mark === 'blank' && answer !== '') return 'unknown'
  if (RESULTS.includes(mark)) return mark
  if (!answer) return 'blank'
  return 'unknown'
}

export function optionsIncomplete(options) {
  if (!Array.isArray(options) || options.length === 0) return false
  return options.every((item) => /^[A-Ha-h][.、．)]?\s*$/.test(String(item).trim()))
}

export function stemNeedsFigure(stem) {
  return /如图|下图|上图|右图|左图|图中|见图|附图/.test(String(stem ?? ''))
}

function figureNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function normalizeFigureBox(raw) {
  const source = Array.isArray(raw) && raw.length >= 4
    ? { x: raw[0], y: raw[1], w: raw[2], h: raw[3] }
    : raw
  if (source === null || typeof source !== 'object') return null
  let x = figureNumber(source.x ?? source.left)
  let y = figureNumber(source.y ?? source.top)
  let w = figureNumber(source.w ?? source.width)
  let h = figureNumber(source.h ?? source.height)
  const x2 = figureNumber(source.x2 ?? source.right)
  const y2 = figureNumber(source.y2 ?? source.bottom)
  if (w === null && x !== null && x2 !== null) w = x2 - x
  if (h === null && y !== null && y2 !== null) h = y2 - y
  if (x === null || y === null || w === null || h === null) return null
  const peak = Math.max(Math.abs(x), Math.abs(y), Math.abs(w), Math.abs(h), Math.abs(x2 ?? 0), Math.abs(y2 ?? 0))
  const scale = peak > 1.5 ? (peak > 100 ? 1000 : 100) : 1
  x /= scale
  y /= scale
  w /= scale
  h /= scale
  if (w <= 0 || h <= 0) return null
  const pad = 0.04
  const left = Math.min(0.98, Math.max(0, x - pad))
  const top = Math.min(0.98, Math.max(0, y - pad))
  const right = Math.min(1, Math.max(left + 0.04, x + w + pad))
  const bottom = Math.min(1, Math.max(top + 0.04, y + h + pad))
  return { x: left, y: top, w: right - left, h: bottom - top }
}

export function normalizeQuestion(raw, index, page) {
  const studentAnswer = textField(raw?.studentAnswer, 4000)
  const type = QUESTION_TYPES.includes(raw?.type) ? raw.type : 'other'
  const knowledgePoints = Array.isArray(raw?.knowledgePoints)
    ? raw.knowledgePoints.map((item) => textField(item, 40)).filter(Boolean).slice(0, 3)
    : []
  const confidence = Math.min(1, Math.max(0, numberOr(raw?.confidence, 0.5)))
  const options = Array.isArray(raw?.options) ? raw.options.map((item) => textField(item, 500)).filter(Boolean) : []
  const stem = textField(raw?.stem, 8000)
  const figureBox = normalizeFigureBox(raw?.figureBox)
  return {
    id: `q${index + 1}`,
    number: textField(raw?.number, 20) || String(index + 1),
    section: textField(raw?.section, 80) || '未分大题',
    groupId: textField(raw?.groupId, 40) || null,
    groupMaterial: textField(raw?.groupMaterial, 8000),
    page,
    pageEnd: page,
    type,
    stem,
    options,
    optionsIncomplete: optionsIncomplete(options),
    maxScore: numberOr(raw?.maxScore, 0),
    studentAnswer,
    referenceAnswer: textField(raw?.referenceAnswer, 4000),
    result: asResult(raw?.mark ?? raw?.result, studentAnswer),
    earnedScore: raw?.earnedScore === null || raw?.earnedScore === undefined ? null : numberOr(raw.earnedScore, 0),
    knowledgePoints: knowledgePoints.length > 0 ? knowledgePoints : ['未标注考点'],
    errorType: 'other',
    sourceDifficulty: raw?.sourceDifficulty === 'challenge' ? 'challenge' : 'standard',
    confidence,
    needsFigure: raw?.needsFigure === true || optionsIncomplete(options) || stemNeedsFigure(stem) || figureBox !== null,
    figureBox,
    figurePage: figureBox === null ? null : page,
    reviewed: false,
    continuesFromPrevious: raw?.continuesFromPrevious === true,
  }
}

function baseNumber(number) {
  return String(number ?? '')
    .replace(/[-－—]?续$/u, '')
    .replace(/[（(]\s*续\s*[)）]$/u, '')
    .replace(/[（(]\s*\d+\s*[)）]\s*$/u, '')
    .trim()
}

function isContinuationNumber(number) {
  return /续/.test(String(number ?? ''))
}

function stemLooksCut(stem) {
  return /截断|未完整|后续内容|下一页|跨页/.test(String(stem ?? ''))
}

export function shouldMerge(last, question) {
  if (last === undefined) return false
  if (question.continuesFromPrevious === true) return true
  if (isContinuationNumber(question.number) && baseNumber(question.number) === baseNumber(last.number)) return true
  if (question.page === (last.pageEnd ?? last.page) + 1 && question.number === last.number) return true
  if (question.page === (last.pageEnd ?? last.page) + 1 && stemLooksCut(last.stem) && baseNumber(question.number) === baseNumber(last.number)) return true
  return false
}

function preferResult(last, question) {
  const lastAnswer = String(last.studentAnswer ?? '').trim()
  const nextAnswer = String(question.studentAnswer ?? '').trim()
  if ((last.result === 'blank' || last.result === 'unknown') && nextAnswer && question.result !== 'blank') return question.result
  if (last.result === 'unknown' && question.result !== 'unknown' && question.result !== 'blank') return question.result
  if (last.result === 'blank' && !lastAnswer && nextAnswer) return question.result === 'blank' ? 'unknown' : question.result
  return last.result
}

export function mergeQuestions(pages) {
  const merged = []
  for (const page of pages) {
    for (const question of page.questions) {
      const last = merged[merged.length - 1]
      if (shouldMerge(last, question)) {
        last.stem = `${last.stem}\n${question.stem}`.trim()
        if (question.groupMaterial && !last.groupMaterial) last.groupMaterial = question.groupMaterial
        if (!last.studentAnswer && question.studentAnswer) last.studentAnswer = question.studentAnswer
        if (!last.referenceAnswer && question.referenceAnswer) last.referenceAnswer = question.referenceAnswer
        last.needsFigure = last.needsFigure || question.needsFigure
        if (last.figureBox == null && question.figureBox != null) {
          last.figureBox = question.figureBox
          last.figurePage = question.figurePage ?? question.page
        }
        last.options = last.options.length > 0 ? last.options : question.options
        last.optionsIncomplete = optionsIncomplete(last.options)
        last.pageEnd = question.page
        last.confidence = Math.min(last.confidence, question.confidence)
        last.result = preferResult(last, question)
        last.maxScore = Math.max(last.maxScore || 0, question.maxScore || 0)
        const points = [...last.knowledgePoints, ...question.knowledgePoints].filter((item, index, all) => item && all.indexOf(item) === index)
        last.knowledgePoints = points.slice(0, 3)
        if (question.sourceDifficulty === 'challenge') last.sourceDifficulty = 'challenge'
        continue
      }
      merged.push({ ...question, id: `q${merged.length + 1}`, pageEnd: question.page })
    }
  }
  return merged.map((question) => ({
    ...question,
    result: asResult(question.result, question.studentAnswer),
    optionsIncomplete: optionsIncomplete(question.options),
  }))
}

function needsGrade(question) {
  if (question.result === 'unknown') return true
  return question.result === 'blank' && String(question.studentAnswer ?? '').trim() !== ''
}

export function detectListening(meta, questions) {
  const blob = [meta?.title, meta?.subject, ...(questions ?? []).flatMap((item) => [item.section, item.stem, item.groupMaterial])].join('\n')
  return /听力|口语|listening|speaking/i.test(blob)
}

async function pageAttachment(ctx, page, paperId) {
  return await saveAttachment(ctx, {
    bytes: page.bytes,
    mediaType: page.mediaType,
    extension: page.mediaType === 'image/png' ? 'png' : page.mediaType === 'image/webp' ? 'webp' : 'jpg',
    name: `deepedu-${paperId}-p${page.n}`,
  })
}

function figureImages(questions, attachments) {
  const pages = []
  for (const question of questions) {
    if (question.needsFigure !== true) continue
    const page = question.figurePage ?? question.page
    const attachment = attachments.get(page)
    if (attachment !== undefined && pages.every((item) => item.page !== page)) pages.push({ page, attachment })
  }
  return pages.map((item) => item.attachment)
}

async function locateFigures(ctx, settings, paperId, pages, questions, signal) {
  const missing = questions.filter((question) => question.needsFigure === true && question.figureBox == null)
  if (missing.length === 0) return questions
  const byPage = new Map()
  for (const question of missing) {
    const page = question.page
    const list = byPage.get(page) ?? []
    list.push(question)
    byPage.set(page, list)
  }
  const located = new Map()
  for (const [pageNumber, list] of byPage) {
    const page = pages.find((item) => item.n === pageNumber)
    if (page === undefined) continue
    try {
      const attachment = await pageAttachment(ctx, page, paperId)
      const { value } = await completeJson(ctx, settings, {
        system: '你是试卷配图定位助手。只根据页面图片标出每题配图的位置。只输出 JSON。',
        user: `这是试卷第 ${pageNumber} 页。下列题目依赖配图。
请给出每题配图在本页中的位置。x、y、w、h 是相对本页宽高的 0 到 1 比例，原点在左上角。框要包含图中的点、线、标注，不要只框空白。
${list.map((question) => `${question.id} 第${question.number}题 ${question.stem.slice(0, 80)}`).join('\n')}
输出：{ "items": [ { "id": "q1", "figureBox": { "x": 0.1, "y": 0.3, "w": 0.5, "h": 0.4 } } ] }`,
        images: [attachment],
        requireVision: true,
        signal,
        purpose: 'deepedu-figure',
      })
      for (const item of Array.isArray(value?.items) ? value.items : []) {
        const box = normalizeFigureBox(item?.figureBox)
        if (typeof item?.id === 'string' && box !== null) located.set(item.id, box)
      }
    } catch (error) {
      if (error?.code === 'job/cancelled') throw error
    }
  }
  return questions.map((question) => {
    const box = located.get(question.id)
    if (box === undefined) return question
    return { ...question, figureBox: box, figurePage: question.page }
  })
}

async function gradeUnknown(ctx, settings, meta, questions, signal, attachments) {
  const pending = questions.filter(needsGrade)
  if (pending.length === 0) return questions
  const graded = new Map()
  for (let offset = 0; offset < pending.length; offset += 8) {
    const batch = pending.slice(offset, offset + 8)
    const images = figureImages(batch, attachments)
    try {
      const { value } = await completeJson(ctx, settings, {
        system: '你是阅卷老师。根据题干、配图、学生作答和你写出的参考答案判断对错。附图题必须看图。只输出 JSON。',
        user: `学科：${meta.subject || '未知'}；年级：${meta.grade || '未知'}
请判断这些题：
${batch.map((question) => `题号 ${question.id} / ${question.number}
题干：${question.stem}
选项：${(question.options || []).join('；') || '无'}
学生作答：${question.studentAnswer || '（空）'}
已有参考答案：${question.referenceAnswer || '（无）'}
是否依赖配图：${question.needsFigure ? '是' : '否'}`).join('\n\n')}
${images.length > 0 ? '附图题的原卷页面已附在后面，请结合图判断。' : ''}
输出：
{ "items": [ { "id": "q1", "result": "correct|wrong|partial|blank|unknown", "referenceAnswer": "参考答案" } ] }`,
        images,
        requireVision: images.length > 0,
        signal,
        purpose: 'deepedu-grade',
      })
      for (const item of Array.isArray(value?.items) ? value.items : []) {
        if (typeof item?.id === 'string') graded.set(item.id, item)
      }
    } catch (error) {
      if (error?.code === 'job/cancelled') throw error
    }
  }
  return questions.map((question) => {
    const patch = graded.get(question.id)
    if (patch === undefined) return question
    const referenceAnswer = textField(patch.referenceAnswer, 4000) || question.referenceAnswer
    const result = asResult(patch.result, question.studentAnswer)
    return {
      ...question,
      referenceAnswer,
      result: result === 'blank' && String(question.studentAnswer ?? '').trim() !== '' ? 'unknown' : result,
    }
  })
}

async function mapPool(items, limit, worker) {
  const out = new Array(items.length)
  let cursor = 0
  async function run() {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      out[index] = await worker(items[index], index)
    }
  }
  const n = Math.max(1, Math.min(limit, items.length))
  await Promise.all(Array.from({ length: n }, () => run()))
  return out
}

export async function parsePaper(ctx, store, settings, paperId, hooks) {
  const meta = await store.getMeta(paperId)
  const pages = await store.readPageBytes(paperId)
  if (pages.length === 0) throw new DeepeduError(400, 'request/invalid', '这份试卷没有页面')
  await hooks.progress('读取页面', 0, pages.length)

  const parsedPages = await mapPool(pages, settings.parseConcurrency, async (page, index) => {
    if (hooks.signal.aborted) throw new DeepeduError(499, 'job/cancelled', '任务已取消')
    await hooks.progress('识别题目与作答', index, pages.length)
    const attachment = await pageAttachment(ctx, page, paperId)
    const { value } = await completeJson(ctx, settings, {
      system: PARSE_SYSTEM,
      user: parseUser(page.n, pages.length, meta),
      images: [attachment],
      requireVision: true,
      signal: hooks.signal,
      purpose: 'deepedu-parse',
    })
    const questions = Array.isArray(value?.questions) ? value.questions : []
    return {
      page: page.n,
      subject: textField(value?.subject, 40),
      grade: textField(value?.grade, 40),
      title: textField(value?.title, 80),
      questions: questions.map((item, qIndex) => normalizeQuestion(item, qIndex, page.n)),
    }
  })

  const merged = mergeQuestions(parsedPages)
  if (merged.length === 0) throw new DeepeduError(502, 'model/bad-output', '没有识别到题目，请换更清晰的图片后重试')
  await hooks.progress('截取配图', pages.length, pages.length)
  const figured = await locateFigures(ctx, settings, paperId, pages, merged, hooks.signal)
  await hooks.progress('初判对错', pages.length, pages.length)

  const inferred = parsedPages.find((page) => page.subject || page.grade || page.title) ?? {}
  const nextMeta = {
    ...meta,
    title: meta.title || inferred.title || '未命名试卷',
    subject: meta.subject || inferred.subject || '其他',
    grade: meta.grade || inferred.grade || '',
    status: 'needs_review',
  }
  const attachments = new Map()
  for (const page of pages) {
    if (figured.some((question) => question.needsFigure === true && (question.figurePage ?? question.page) === page.n)) {
      attachments.set(page.n, await pageAttachment(ctx, page, paperId))
    }
  }
  const questions = await gradeUnknown(ctx, settings, nextMeta, figured, hooks.signal, attachments)
  const listening = detectListening(nextMeta, questions)
  const blankPaper = questions.every((question) => String(question.studentAnswer ?? '').trim() === '')
  const parse = {
    paperId,
    questions,
    listening,
    blankPaper,
    groups: [...new Map(questions.filter((item) => item.groupId).map((item) => [item.groupId, {
      id: item.groupId,
      material: item.groupMaterial,
    }])).values()],
  }
  await store.saveParse(paperId, parse)
  await store.saveMeta(nextMeta)
  await hooks.progress('汇总考点', pages.length, pages.length)
  return { meta: nextMeta, parse }
}

export function reviewReady(questions, threshold) {
  return questions.every((question) => {
    if (question.result === 'unknown') return false
    if (question.reviewed === true) return true
    return question.confidence >= threshold && question.result !== 'unknown'
  })
}

export function applyReview(parse, body, threshold) {
  const incoming = Array.isArray(body.questions) ? body.questions : []
  const byId = new Map(incoming.map((item) => [item.id, item]))
  const acceptHigh = body.acceptHighConfidence === true
  const markAllBlank = body.markAllBlank === true
  const questions = parse.questions.map((question) => {
    const patch = byId.get(question.id) ?? {}
    const next = { ...question }
    if (markAllBlank) {
      next.result = 'blank'
      next.reviewed = true
    }
    if (RESULTS.includes(patch.result)) next.result = patch.result
    if (typeof patch.studentAnswer === 'string') next.studentAnswer = patch.studentAnswer.slice(0, 4000)
    if (typeof patch.referenceAnswer === 'string') next.referenceAnswer = patch.referenceAnswer.slice(0, 4000)
    if (typeof patch.stem === 'string') next.stem = patch.stem.slice(0, 8000)
    if (Array.isArray(patch.knowledgePoints)) {
      const points = patch.knowledgePoints.map((item) => textField(item, 40)).filter(Boolean).slice(0, 3)
      if (points.length > 0) next.knowledgePoints = points
    }
    if (patch.maxScore !== undefined) next.maxScore = numberOr(patch.maxScore, next.maxScore)
    if (patch.earnedScore === null) next.earnedScore = null
    else if (patch.earnedScore !== undefined) next.earnedScore = numberOr(patch.earnedScore, 0)
    if (Array.isArray(patch.options)) {
      next.options = patch.options.map((item) => textField(item, 500)).filter(Boolean)
      next.optionsIncomplete = optionsIncomplete(next.options)
    }
    if (typeof patch.reviewed === 'boolean') next.reviewed = patch.reviewed
    if (acceptHigh && next.confidence >= threshold && next.result !== 'unknown') next.reviewed = true
    if (next.result !== 'unknown' && patch.result !== undefined) next.reviewed = true
    if (patch.result === undefined && !markAllBlank) next.result = asResult(next.result, next.studentAnswer)
    return next
  })
  return { ...parse, questions, blankPaper: questions.every((question) => String(question.studentAnswer ?? '').trim() === '') }
}
