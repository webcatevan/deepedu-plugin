import { textField } from './errors.js'
import { completeJson } from './llm.js'

const ERROR_TYPES = ['concept', 'misread', 'calculation', 'steps', 'expression', 'blank', 'other']

function scoreOf(questions) {
  let earned = 0
  let full = 0
  let scored = 0
  for (const question of questions) {
    if (question.maxScore > 0) {
      full += question.maxScore
      if (typeof question.earnedScore === 'number') {
        earned += question.earnedScore
        scored += 1
      } else if (question.result === 'correct') earned += question.maxScore
      else if (question.result === 'partial') earned += question.maxScore * 0.5
    }
  }
  const correct = questions.filter((item) => item.result === 'correct').length
  const accuracy = questions.length === 0 ? 0 : correct / questions.length
  return {
    accuracy,
    score: full > 0 && scored > 0 ? { earned: Math.round(earned * 10) / 10, full } : null,
    counts: {
      correct,
      wrong: questions.filter((item) => item.result === 'wrong').length,
      partial: questions.filter((item) => item.result === 'partial').length,
      blank: questions.filter((item) => item.result === 'blank').length,
    },
  }
}

export function deriveWeakPoints(questions) {
  const buckets = new Map()
  for (const question of questions) {
    const weak = question.result === 'wrong' || question.result === 'partial' || question.result === 'blank'
    for (const name of question.knowledgePoints ?? []) {
      const key = name.trim()
      if (key === '') continue
      const bucket = buckets.get(key) ?? { name: key, questionIds: [], lost: 0, weak: false }
      bucket.questionIds.push(question.id)
      if (weak) {
        bucket.weak = true
        bucket.lost += question.maxScore > 0 ? question.maxScore - (question.earnedScore ?? 0) : 1
      }
      buckets.set(key, bucket)
    }
  }
  const weakPoints = [...buckets.values()]
    .filter((item) => item.weak)
    .sort((a, b) => b.lost - a.lost || b.questionIds.length - a.questionIds.length)
    .map((item, index) => ({
      id: `wp${index + 1}`,
      name: item.name,
      level: item.lost >= 2 || item.questionIds.length >= 2 ? 'unmastered' : 'unstable',
      questionIds: item.questionIds,
      evidence: `相关题目：${item.questionIds.join('、')}`,
      priority: index + 1,
      examplesReady: false,
      examples: [],
    }))
  const strongPoints = [...buckets.values()]
    .filter((item) => item.weak !== true)
    .map((item) => ({ name: item.name, questionIds: item.questionIds }))
  return { weakPoints, strongPoints, ...scoreOf(questions) }
}

function exampleSystem() {
  return `你是一位耐心的学科老师。根据薄弱点新写学习示例，不要复述原题。
只输出 JSON。公式用 $...$ 或 $$...$$。每道示例必须能独立阅读。`
}

function exampleUser(meta, point, questions) {
  const related = questions.filter((question) => point.questionIds.includes(question.id))
  return `学科：${meta.subject}；年级：${meta.grade || '未知'}
薄弱点：${point.name}
原卷证据：${related.map((question) => `第${question.number}题 ${question.result} ${question.stem.slice(0, 80)}`).join('\n')}
请输出：
{
  "evidence": "用原卷表现说明为什么弱",
  "examples": [
    {
      "title": "例 1",
      "problem": "新题",
      "thinking": "思路",
      "solution": "分步解答",
      "pitfalls": ["易错点"],
      "quickCheck": { "problem": "马上练", "answer": "答案" }
    }
  ]
}
必须给 2 道例题，由浅入深。`
}

export function normalizeExamples(raw) {
  const examples = Array.isArray(raw?.examples) ? raw.examples : []
  return examples.slice(0, 2).map((item, index) => ({
    title: textField(item?.title, 40) || `例 ${index + 1}`,
    problem: textField(item?.problem, 4000),
    thinking: textField(item?.thinking, 2000),
    solution: textField(item?.solution, 4000),
    pitfalls: Array.isArray(item?.pitfalls) ? item.pitfalls.map((entry) => textField(entry, 200)).filter(Boolean) : [],
    quickCheck: {
      problem: textField(item?.quickCheck?.problem, 1000),
      answer: textField(item?.quickCheck?.answer, 1000),
    },
  })).filter((item) => item.problem && item.solution)
}

export async function fillExamples(ctx, settings, meta, point, questions, signal) {
  const { value } = await completeJson(ctx, settings, {
    system: exampleSystem(),
    user: exampleUser(meta, point, questions),
    signal,
    purpose: 'deepedu-examples',
  })
  const examples = normalizeExamples(value)
  if (examples.length < 2) {
    examples.push(...normalizeExamples({ examples: value?.examples }).slice(examples.length))
  }
  return {
    evidence: textField(value?.evidence, 500) || point.evidence,
    examples,
  }
}

export async function diagnosePaper(ctx, store, settings, paperId, hooks) {
  const meta = await store.getMeta(paperId)
  const parse = await store.readParse(paperId)
  const questions = (parse?.questions ?? []).map((question) => ({
    ...question,
    errorType: question.result === 'blank' ? 'blank' : (ERROR_TYPES.includes(question.errorType) ? question.errorType : 'other'),
  }))
  const derived = deriveWeakPoints(questions)
  await hooks.progress('归纳薄弱点', 0, Math.max(1, derived.weakPoints.length))
  const limit = settings.exampleWeakPointLimit
  for (const point of derived.weakPoints) {
    if (hooks.signal.aborted) break
    if (point.priority > limit) continue
    await hooks.progress('生成学习示例', point.priority - 1, Math.min(limit, derived.weakPoints.length))
    const filled = await fillExamples(ctx, settings, meta, point, questions, hooks.signal)
    point.evidence = filled.evidence
    point.examples = filled.examples
    point.examplesReady = filled.examples.length >= 2
  }
  const diagnosis = {
    paperId,
    summary: derived.weakPoints.length === 0
      ? '本次没有发现明显薄弱点，模拟卷会在已掌握考点上加深。'
      : `本次优先补强：${derived.weakPoints.slice(0, 3).map((item) => item.name).join('、')}。`,
    accuracy: derived.accuracy,
    score: derived.score,
    counts: derived.counts,
    weakPoints: derived.weakPoints,
    strongPoints: derived.strongPoints,
    questions,
  }
  await store.saveDiagnosis(paperId, diagnosis)
  await store.saveMeta({
    ...meta,
    status: 'diagnosed',
    accuracy: derived.accuracy,
    score: derived.score,
  })
  return diagnosis
}
