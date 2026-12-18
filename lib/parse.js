import { DeepeduError, numberOr, textField } from './errors.js'
import { completeJson, saveAttachment } from './llm.js'
import { QUESTION_TYPES, RESULTS } from './settings.js'

const PARSE_SYSTEM = `你是试卷识别助手。只根据页面图片里看得见的内容输出 JSON，不要编造看不见的作答。
看不清的作答或对错标 unknown。公式用 $...$ 或 $$...$$。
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
      "continuesFromPrevious": false
    }
  ]
}
阅读理解/完形等共用材料的小题使用同一个 groupId，并填写 groupMaterial。
跨页续题把 continuesFromPrevious 设为 true。`
}

function asResult(mark, studentAnswer) {
  if (RESULTS.includes(mark)) return mark
  if (!studentAnswer) return 'blank'
  return 'unknown'
}

export function normalizeQuestion(raw, index, page) {
  const studentAnswer = textField(raw?.studentAnswer, 4000)
  const type = QUESTION_TYPES.includes(raw?.type) ? raw.type : 'other'
  const knowledgePoints = Array.isArray(raw?.knowledgePoints)
    ? raw.knowledgePoints.map((item) => textField(item, 40)).filter(Boolean).slice(0, 3)
    : []
  const confidence = Math.min(1, Math.max(0, numberOr(raw?.confidence, 0.5)))
  return {
    id: `q${index + 1}`,
    number: textField(raw?.number, 20) || String(index + 1),
    section: textField(raw?.section, 80) || '未分大题',
    groupId: textField(raw?.groupId, 40) || null,
    groupMaterial: textField(raw?.groupMaterial, 8000),
    page,
    type,
    stem: textField(raw?.stem, 8000),
    options: Array.isArray(raw?.options) ? raw.options.map((item) => textField(item, 500)).filter(Boolean) : [],
    maxScore: numberOr(raw?.maxScore, 0),
    studentAnswer,
    referenceAnswer: textField(raw?.referenceAnswer, 4000),
    result: asResult(raw?.mark ?? raw?.result, studentAnswer),
    earnedScore: raw?.earnedScore === null || raw?.earnedScore === undefined ? null : numberOr(raw.earnedScore, 0),
    knowledgePoints: knowledgePoints.length > 0 ? knowledgePoints : ['未标注考点'],
    errorType: 'other',
    sourceDifficulty: raw?.sourceDifficulty === 'challenge' ? 'challenge' : 'standard',
    confidence,
    needsFigure: raw?.needsFigure === true,
    reviewed: false,
    continuesFromPrevious: raw?.continuesFromPrevious === true,
  }
}

function mergeQuestions(pages) {
  const merged = []
  for (const page of pages) {
    for (const question of page.questions) {
      const last = merged[merged.length - 1]
      if (question.continuesFromPrevious && last !== undefined) {
        last.stem = `${last.stem}\n${question.stem}`.trim()
        if (!last.studentAnswer && question.studentAnswer) last.studentAnswer = question.studentAnswer
        if (!last.referenceAnswer && question.referenceAnswer) last.referenceAnswer = question.referenceAnswer
        last.needsFigure = last.needsFigure || question.needsFigure
        continue
      }
      merged.push({ ...question, id: `q${merged.length + 1}` })
    }
  }
  return merged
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
    const attachment = await saveAttachment(ctx, {
      bytes: page.bytes,
      mediaType: page.mediaType,
      extension: page.mediaType === 'image/png' ? 'png' : page.mediaType === 'image/webp' ? 'webp' : 'jpg',
      name: `deepedu-${paperId}-p${page.n}`,
    })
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

  await hooks.progress('初判对错', pages.length, pages.length)
  const questions = mergeQuestions(parsedPages)
  if (questions.length === 0) throw new DeepeduError(502, 'model/bad-output', '没有识别到题目，请换更清晰的图片后重试')

  const inferred = parsedPages.find((page) => page.subject || page.grade || page.title) ?? {}
  const nextMeta = {
    ...meta,
    title: meta.title || inferred.title || '未命名试卷',
    subject: meta.subject || inferred.subject || '其他',
    grade: meta.grade || inferred.grade || '',
    status: 'needs_review',
  }
  const parse = {
    paperId,
    questions,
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
  const questions = parse.questions.map((question) => {
    const patch = byId.get(question.id) ?? {}
    const next = { ...question }
    if (RESULTS.includes(patch.result)) next.result = patch.result
    if (typeof patch.studentAnswer === 'string') next.studentAnswer = patch.studentAnswer.slice(0, 4000)
    if (typeof patch.referenceAnswer === 'string') next.referenceAnswer = patch.referenceAnswer.slice(0, 4000)
    if (typeof patch.reviewed === 'boolean') next.reviewed = patch.reviewed
    if (acceptHigh && next.confidence >= threshold && next.result !== 'unknown') next.reviewed = true
    if (next.result !== 'unknown' && patch.result !== undefined) next.reviewed = true
    return next
  })
  return { ...parse, questions }
}
