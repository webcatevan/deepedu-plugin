export function normalizePointName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[、，。；：""''“”‘’（）()【】\[\]·./\\_-]/g, '')
}

export function samePointName(left, right) {
  const a = normalizePointName(left)
  const b = normalizePointName(right)
  if (a === '' || b === '') return false
  if (a === b) return true
  const core = (value) => value.replace(/(的)?(问题|应用|综合|性质|图像|图象|知识点|判定|定理)$/u, '')
  const leftCore = core(a)
  const rightCore = core(b)
  return leftCore.length >= 2 && leftCore === rightCore
}

export function pointId(subject, name) {
  const sub = String(subject ?? '其他').trim() || '其他'
  return `wk_${sub}_${normalizePointName(name)}`
}

function findPoint(points, subject, name) {
  const id = pointId(subject, name)
  return (points ?? []).find((point) => point.id === id)
    ?? (points ?? []).find((point) => point.subject === subject && samePointName(point.name, name))
}

export function emptyLedger() {
  return { updatedAt: new Date().toISOString(), points: [] }
}

export function listPoints(ledger, subject, status) {
  return (ledger.points ?? []).filter((point) => {
    if (typeof subject === 'string' && subject !== '' && point.subject !== subject) return false
    if (typeof status === 'string' && status !== '' && point.status !== status) return false
    return true
  })
}

export function activePoints(ledger, subject) {
  return listPoints(ledger, subject, 'active')
}

/**
 * 把本卷薄弱点合并进账本；本卷全对的历史活跃点标为已掌握。
 */
export function mergeDiagnosis(ledger, paper, diagnosis, questions) {
  const now = new Date().toISOString()
  const subject = paper.subject || '其他'
  const next = {
    updatedAt: now,
    points: [...(ledger.points ?? [])],
  }
  const byId = new Map(next.points.map((point) => [point.id, point]))

  for (const weak of diagnosis.weakPoints ?? []) {
    const id = pointId(subject, weak.name)
    const questionIds = weak.questionIds ?? []
    const related = questions.filter((question) => questionIds.includes(question.id))
    const sample = related[0]
    const existing = findPoint(next.points, subject, weak.name)
    if (existing === undefined) {
      const created = {
        id,
        subject,
        name: weak.name,
        status: 'active',
        hitCount: 1,
        lastErrorType: sample?.errorType ?? 'other',
        lastDifficulty: sample?.sourceDifficulty ?? 'standard',
        lastQuestionType: sample?.type ?? 'short',
        sources: [{ paperId: paper.id, questionIds, diagnosedAt: now }],
        lastCoveredMockId: null,
        masteredAt: null,
        masteredBy: null,
      }
      next.points.push(created)
      byId.set(id, created)
    } else {
      existing.status = 'active'
      existing.hitCount = (existing.hitCount ?? 0) + 1
      existing.lastErrorType = sample?.errorType ?? existing.lastErrorType
      existing.lastDifficulty = sample?.sourceDifficulty ?? existing.lastDifficulty
      existing.lastQuestionType = sample?.type ?? existing.lastQuestionType
      existing.masteredAt = null
      existing.masteredBy = null
      existing.sources = [...(existing.sources ?? []).filter((item) => item.paperId !== paper.id), {
        paperId: paper.id, questionIds, diagnosedAt: now,
      }]
    }
  }

  const weakIds = new Set((diagnosis.weakPoints ?? []).map((weak) => findPoint(next.points, subject, weak.name)?.id).filter(Boolean))
  for (const point of next.points) {
    if (point.subject !== subject || point.status !== 'active') continue
    if (weakIds.has(point.id)) continue
    const related = questions.filter((question) => (question.knowledgePoints ?? []).some((name) => samePointName(name, point.name)))
    if (related.length > 0 && related.every((question) => question.result === 'correct')) {
      point.status = 'mastered'
      point.masteredAt = now
      point.masteredBy = paper.id
    }
  }
  return next
}

export function updatePoint(ledger, id, action) {
  const point = (ledger.points ?? []).find((item) => item.id === id)
  if (point === undefined) return { ledger, missing: true }
  const now = new Date().toISOString()
  if (action === 'master') {
    point.status = 'mastered'
    point.masteredAt = now
    point.masteredBy = 'user'
  } else if (action === 'activate') {
    point.status = 'active'
    point.masteredAt = null
    point.masteredBy = null
  } else if (action === 'delete') {
    return {
      ledger: { updatedAt: now, points: ledger.points.filter((item) => item.id !== id) },
      missing: false,
    }
  }
  return { ledger: { updatedAt: now, points: ledger.points }, missing: false }
}

export function forgetPaper(ledger, paperId) {
  const now = new Date().toISOString()
  const points = []
  for (const point of ledger.points ?? []) {
    const sources = (point.sources ?? []).filter((item) => item.paperId !== paperId)
    if (sources.length === 0) continue
    points.push({ ...point, sources })
  }
  return { updatedAt: now, points }
}

export function markCovered(ledger, mockId, pointIds) {
  const now = new Date().toISOString()
  const wanted = new Set(pointIds)
  return {
    updatedAt: now,
    points: (ledger.points ?? []).map((point) => (
      wanted.has(point.id) ? { ...point, lastCoveredMockId: mockId } : point
    )),
  }
}
