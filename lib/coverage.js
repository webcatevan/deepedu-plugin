import { DIFFICULTIES } from './settings.js'
import { samePointName } from './weakpoints.js'

const LADDER = { basic: 0, standard: 1, advanced: 2, challenge: 3 }

export function normalizeDifficulty(value) {
  return DIFFICULTIES.includes(value) ? value : 'standard'
}

/** 对错 → 模拟题难度与策略。replay 槽由覆盖分配另行覆盖。 */
export function mapDifficulty(result, sourceDifficulty) {
  const source = normalizeDifficulty(sourceDifficulty)
  if (result === 'correct') {
    if (source === 'challenge') {
      return { targetDifficulty: 'challenge', strategy: 'escalate', alreadyMax: true }
    }
    return { targetDifficulty: DIFFICULTIES[LADDER[source] + 1], strategy: 'escalate', alreadyMax: false }
  }
  return { targetDifficulty: source, strategy: 'reinforce', alreadyMax: false }
}

export function hashSeed(seed) {
  const text = String(seed ?? '')
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function shuffle(list, seed) {
  const items = [...list]
  let state = hashSeed(seed) || 1
  for (let i = items.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = state % (i + 1)
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function newSeed() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function pointKey(name) {
  return String(name ?? '').trim().toLowerCase().replace(/\s+/g, '')
}

function questionPointIds(question, pointsByName, activePoints) {
  const ids = []
  for (const name of question.knowledgePoints ?? []) {
    const point = pointsByName.get(pointKey(name))
      ?? (activePoints ?? []).find((item) => samePointName(item.name, name))
    if (point !== undefined) ids.push(point.id)
  }
  return ids
}

/**
 * 按规格 4.2.2 分配覆盖。
 * @param {{ questions: object[], activePoints: object[], seed: string }} input
 */
export function assignCoverage(input) {
  const questions = input.questions ?? []
  const activePoints = input.activePoints ?? []
  const seed = input.seed ?? 'deepedu'
  const pointsByName = new Map(activePoints.map((point) => [pointKey(point.name), point]))
  const remaining = new Map(activePoints.map((point) => [point.id, point]))
  const assignments = []
  const slots = questions.map((question, index) => {
    const mapped = mapDifficulty(question.result, question.sourceDifficulty)
    const grouped = typeof question.groupId === 'string' && question.groupId !== ''
    const reinforce = question.result !== 'correct'
    return {
      index,
      question,
      itemId: `m_${question.id}`,
      grouped,
      reinforce,
      mapped,
      strategy: mapped.strategy,
      targetDifficulty: mapped.targetDifficulty,
      alreadyMax: mapped.alreadyMax,
      pointId: null,
      knowledgeName: (question.knowledgePoints ?? [])[0] ?? '',
    }
  })

  for (const slot of slots) {
    if (!slot.reinforce) continue
    const ids = questionPointIds(slot.question, pointsByName, activePoints)
    const hit = ids.find((id) => remaining.has(id))
    if (hit === undefined) continue
    slot.pointId = hit
    slot.knowledgeName = remaining.get(hit).name
    remaining.delete(hit)
    assignments.push({ pointId: hit, itemId: slot.itemId, slot: 'reinforce' })
  }

  const replayOrder = shuffle([...remaining.values()], seed)
  const escalateSlots = slots.filter((slot) => slot.reinforce !== true && slot.grouped !== true && slot.pointId === null)
  let cursor = 0
  for (const point of replayOrder) {
    if (cursor >= escalateSlots.length) break
    const slot = escalateSlots[cursor]
    cursor += 1
    slot.pointId = point.id
    slot.knowledgeName = point.name
    slot.strategy = 'replay'
    slot.targetDifficulty = normalizeDifficulty(point.lastDifficulty)
    slot.alreadyMax = false
    slot.replayType = point.lastQuestionType
    remaining.delete(point.id)
    assignments.push({ pointId: point.id, itemId: slot.itemId, slot: 'replay' })
  }

  const extras = []
  const leftover = shuffle([...remaining.values()], `${seed}:extra`)
  leftover.forEach((point, extraIndex) => {
    const itemId = `mx${extraIndex + 1}`
    extras.push({
      itemId,
      point,
      type: point.lastQuestionType || 'short',
      targetDifficulty: normalizeDifficulty(point.lastDifficulty),
    })
    assignments.push({ pointId: point.id, itemId, slot: 'extra' })
    remaining.delete(point.id)
  })

  return {
    seed,
    slots,
    extras,
    assignments,
    activePointIds: activePoints.map((point) => point.id),
  }
}

export function measureCoverage(activePointIds, items) {
  const covered = new Set()
  for (const item of items ?? []) {
    if (typeof item.replayPointId === 'string' && item.replayPointId !== '') covered.add(item.replayPointId)
    for (const id of item.coveredPointIds ?? []) covered.add(id)
  }
  const coveredPointIds = activePointIds.filter((id) => covered.has(id))
  const uncoveredPointIds = activePointIds.filter((id) => !covered.has(id))
  const coverage = activePointIds.length === 0 ? 1 : coveredPointIds.length / activePointIds.length
  return { coveredPointIds, uncoveredPointIds, coverage }
}

export function toPublicPaper(paper) {
  return {
    id: paper.id,
    paperId: paper.paperId,
    title: paper.title,
    subject: paper.subject,
    grade: paper.grade,
    durationMin: paper.durationMin,
    fullScore: paper.fullScore,
    extraCount: paper.extraCount ?? 0,
    coverage: paper.coverage,
    listeningNotice: paper.listeningNotice === true,
    groups: (paper.groups ?? []).map((group) => ({ id: group.id, type: group.type, material: group.material })),
    items: (paper.items ?? []).map((item) => ({
      id: item.id,
      groupId: item.groupId ?? null,
      section: item.section,
      type: item.type,
      stem: item.stem,
      options: item.options ?? [],
      maxScore: item.maxScore,
      isExtra: item.isExtra === true,
    })),
  }
}

export function similarity(a, b) {
  const left = String(a ?? '').replace(/\s+/g, '')
  const right = String(b ?? '').replace(/\s+/g, '')
  if (left === '' || right === '') return 0
  if (left === right) return 1
  const shorter = left.length < right.length ? left : right
  const longer = left.length < right.length ? right : left
  let hit = 0
  for (let i = 0; i < shorter.length; i += 1) {
    if (longer.includes(shorter[i])) hit += 1
  }
  return hit / longer.length
}
