import { samePointName } from './weakpoints.js'

const WRONG = new Set(['wrong', 'partial', 'blank'])
const ERROR_LABEL = {
  concept: '概念不清',
  misread: '审题不清',
  calculation: '计算错误',
  steps: '步骤不完整',
  expression: '表达不规范',
  blank: '未作答',
  other: '其他原因',
}
const SUBJECT_ORDER = ['数学', '语文', '英语', '物理', '化学', '其他']
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function startOfDay(date) {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function inRange(iso, start, end) {
  const time = Date.parse(iso ?? '')
  return Number.isFinite(time) && time >= start.getTime() && time < end.getTime()
}

function subjectBucket(subject) {
  const name = String(subject ?? '').trim()
  return SUBJECT_ORDER.includes(name) ? name : '其他'
}

function snippet(text, max = 42) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (value.length <= max) return value
  return `${value.slice(0, max)}…`
}

function errorReason(question) {
  if (question.result === 'blank') return ERROR_LABEL.blank
  if (question.result === 'partial') return '步骤不完整'
  return ERROR_LABEL[question.errorType] ?? ERROR_LABEL.other
}

function relatedPoints(ledger, subject, question) {
  const names = (question.knowledgePoints ?? []).map((name) => String(name).trim()).filter(Boolean)
  return (ledger.points ?? []).filter((point) => point.subject === subject && names.some((name) => samePointName(name, point.name)))
}

function masteryOf(points, question) {
  if (points.length > 0 && points.every((point) => point.status === 'mastered')) return '已掌握'
  if (question.result === 'partial') return '掌握中'
  return '未掌握'
}

function reviewedOf(points) {
  return points.length > 0 && points.every((point) => point.status === 'mastered')
}

function delta(current, previous) {
  return current - previous
}

export async function buildDashboard(store) {
  const papers = await store.listPapers()
  const ledger = await store.readLedger()
  const now = new Date()
  const today = startOfDay(now)
  const weekStart = addDays(today, -((today.getDay() + 6) % 7))
  const lastWeekStart = addDays(weekStart, -7)
  const trendStart = addDays(today, -6)

  const mistakes = []
  for (const paper of papers) {
    const diagnosis = await store.readDiagnosis(paper.id)
    if (diagnosis === null) continue
    const questions = diagnosis.questions ?? []
    const subject = paper.subject || '其他'
    for (const question of questions) {
      if (!WRONG.has(question.result)) continue
      const points = relatedPoints(ledger, subject, question)
      const createdAt = paper.createdAt
      mistakes.push({
        id: `${paper.id}:${question.id}`,
        paperId: paper.id,
        questionId: question.id,
        subject,
        stem: snippet(question.stem || `第 ${question.number} 题`),
        needsFigure: question.needsFigure === true,
        figureBox: question.figureBox ?? null,
        figurePage: question.figurePage ?? question.page ?? 1,
        page: question.page ?? 1,
        errorReason: errorReason(question),
        knowledge: (question.knowledgePoints ?? []).filter(Boolean).slice(0, 2).join('、') || '未标注',
        mastery: masteryOf(points, question),
        result: question.result,
        reviewed: reviewedOf(points),
        createdAt,
        paperTitle: paper.title || paper.id,
      })
    }
  }

  mistakes.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))

  const thisWeek = mistakes.filter((item) => inRange(item.createdAt, weekStart, addDays(weekStart, 7)))
  const lastWeek = mistakes.filter((item) => inRange(item.createdAt, lastWeekStart, weekStart))
  const reviewed = mistakes.filter((item) => item.reviewed)
  const reviewedThisWeek = reviewed.filter((item) => inRange(item.createdAt, weekStart, addDays(weekStart, 7)))
  const reviewedLastWeek = reviewed.filter((item) => inRange(item.createdAt, lastWeekStart, weekStart))

  const points = ledger.points ?? []
  const mastered = points.filter((point) => point.status === 'mastered')
  const active = points.filter((point) => point.status === 'active')
  const masteryLift = points.length === 0 ? 0 : Math.round((mastered.length / points.length) * 1000) / 10
  const masteredThisWeek = mastered.filter((point) => inRange(point.masteredAt, weekStart, addDays(weekStart, 7))).length
  const masteredLastWeek = mastered.filter((point) => inRange(point.masteredAt, lastWeekStart, weekStart)).length

  const subjectMap = new Map(SUBJECT_ORDER.map((name) => [name, 0]))
  for (const item of mistakes) {
    const key = subjectBucket(item.subject)
    subjectMap.set(key, (subjectMap.get(key) ?? 0) + 1)
  }

  const reviewRate = mistakes.length === 0 ? 0 : Math.round((reviewed.length / mistakes.length) * 1000) / 10
  const prevRate = lastWeek.length === 0 ? reviewRate : Math.round((reviewedLastWeek.length / lastWeek.length) * 1000) / 10

  const trend = []
  for (let i = 0; i < 7; i += 1) {
    const day = addDays(trendStart, i)
    const next = addDays(day, 1)
    const dayMistakes = mistakes.filter((item) => inRange(item.createdAt, day, next))
    trend.push({
      label: WEEKDAYS[day.getDay()],
      date: day.toISOString().slice(0, 10),
      added: dayMistakes.length,
      reviewed: dayMistakes.filter((item) => item.reviewed).length,
    })
  }

  const maxHit = Math.max(1, ...active.map((point) => point.hitCount ?? 1))
  const topWeak = [...active]
    .sort((a, b) => (b.hitCount ?? 0) - (a.hitCount ?? 0) || String(a.name).localeCompare(String(b.name)))
    .slice(0, 5)
    .map((point, index) => ({
      id: point.id,
      rank: index + 1,
      name: point.name,
      subject: point.subject,
      hitCount: point.hitCount ?? 1,
      score: Math.round(((point.hitCount ?? 1) / maxHit) * 100),
    }))

  const latest = papers.find((paper) => paper.status === 'diagnosed' || paper.status === 'ready' || paper.hasMock) ?? null

  return {
    kpis: {
      wrongTotal: mistakes.length,
      wrongWeekDelta: delta(thisWeek.length, lastWeek.length),
      newThisWeek: thisWeek.length,
      newWeekDelta: delta(thisWeek.length, lastWeek.length),
      reviewed: reviewed.length,
      reviewedWeekDelta: delta(reviewedThisWeek.length, reviewedLastWeek.length),
      masteryLift,
      masteryLiftDelta: delta(masteredThisWeek, masteredLastWeek),
    },
    subjects: SUBJECT_ORDER.map((name) => ({ name, count: subjectMap.get(name) ?? 0 })),
    review: {
      rate: reviewRate,
      reviewed: reviewed.length,
      pending: mistakes.length - reviewed.length,
      weekDelta: Math.round((reviewRate - prevRate) * 10) / 10,
    },
    trend,
    topWeak,
    recent: mistakes.slice(0, 5),
    mistakes,
    papers: papers.length,
    activeWeak: active.length,
    masteredWeak: mastered.length,
    latestPaperId: latest?.id ?? null,
    updatedAt: now.toISOString(),
  }
}
