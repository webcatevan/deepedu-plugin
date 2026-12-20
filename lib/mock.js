import { DeepeduError, textField } from './errors.js'
import { completeJson } from './llm.js'
import { assignCoverage, measureCoverage, newSeed, similarity, toPublicPaper } from './coverage.js'
import { activePoints, markCovered, pointId } from './weakpoints.js'
import { newId } from './storage.js'

function mockSystem() {
  return `你是命题老师。必须新写题目，禁止复述原题或只改数字。
只输出 JSON。公式用 $...$ 或 $$...$$。阅读/完形先给共享材料，再给小题。`
}

function itemUser(meta, slot, source, pointName) {
  return `学科：${meta.subject}；年级：${meta.grade || '未知'}
请按下面要求新写 1 道题：
- 题型：${slot.replayType || source?.type || 'short'}
- 大题：${source?.section || '薄弱点复现'}
- 主考点：${pointName || source?.knowledgePoints?.[0] || '综合'}
- 目标难度：${slot.targetDifficulty}
- 策略：${slot.strategy}
- 原题结果：${source?.result || '历史薄弱'}
${source?.groupMaterial ? `- 本题属于材料组，请同时给出 groupMaterial\n` : ''}
输出：
{
  "stem": "新题干",
  "options": [],
  "answer": "参考答案",
  "explanation": "解析",
  "groupMaterial": "",
  "maxScore": ${source?.maxScore || 5}
}`
}

async function generateOne(ctx, settings, meta, slot, source, pointName, signal) {
  let last
  let lastError
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const { value } = await completeJson(ctx, settings, {
        system: mockSystem(),
        user: itemUser(meta, slot, source, pointName),
        signal,
        purpose: 'deepedu-mock',
      })
      last = value
      lastError = undefined
      const stem = textField(value?.stem, 8000)
      if (stem && similarity(stem, source?.stem) < 0.6) return value
    } catch (error) {
      if (error?.code === 'job/cancelled') throw error
      lastError = error
    }
  }
  if (last) return last
  if (lastError) throw lastError
  return last
}

function attachCoverage(item, slot, subject, pointName) {
  const ids = []
  if (slot.pointId) ids.push(slot.pointId)
  else if (pointName) ids.push(pointId(subject, pointName))
  return {
    ...item,
    coveredPointIds: ids,
    replayPointId: slot.strategy === 'replay' || slot.isExtra ? slot.pointId : null,
  }
}

function buildSlotItem(generated, slot, source, meta, pointName) {
  const stem = textField(generated?.stem, 8000)
  if (!stem) return null
  return attachCoverage({
    id: slot.itemId,
    mapsTo: source.id,
    groupId: source.groupId || null,
    section: source.section,
    type: source.type,
    stem,
    options: Array.isArray(generated?.options) ? generated.options.map((item) => textField(item, 500)).filter(Boolean) : [],
    maxScore: source.maxScore || generated?.maxScore || 0,
    answer: textField(generated?.answer, 4000),
    explanation: textField(generated?.explanation, 4000),
    knowledgePoints: [pointName].filter(Boolean),
    sourceResult: source.result,
    sourceDifficulty: source.sourceDifficulty,
    targetDifficulty: slot.targetDifficulty,
    strategy: slot.strategy,
    alreadyMax: slot.alreadyMax === true,
    isExtra: false,
  }, slot, meta.subject, pointName)
}

function buildExtraItem(generated, extra, meta) {
  const stem = textField(generated?.stem, 8000)
  if (!stem) return null
  const slot = {
    targetDifficulty: extra.targetDifficulty,
    strategy: 'replay',
    replayType: extra.type,
    pointId: extra.point.id,
    isExtra: true,
  }
  return attachCoverage({
    id: extra.itemId,
    mapsTo: null,
    groupId: null,
    section: '薄弱点复现',
    type: extra.type || 'short',
    stem,
    options: Array.isArray(generated?.options) ? generated.options.map((item) => textField(item, 500)).filter(Boolean) : [],
    maxScore: 0,
    answer: textField(generated?.answer, 4000),
    explanation: textField(generated?.explanation, 4000),
    knowledgePoints: [extra.point.name],
    sourceResult: 'wrong',
    sourceDifficulty: extra.targetDifficulty,
    targetDifficulty: extra.targetDifficulty,
    strategy: 'replay',
    isExtra: true,
  }, slot, meta.subject, extra.point.name)
}

function rememberGroup(groups, groupMaterial, source, generated, meta) {
  if (!source.groupId) return
  if (groupMaterial.has(source.groupId)) return
  const material = textField(generated?.groupMaterial, 8000) || `（${meta.subject}材料组 ${source.groupId}）`
  groupMaterial.set(source.groupId, material)
  groups.push({ id: source.groupId, type: source.type === 'cloze' ? 'cloze' : 'reading', material })
}

async function restorePaper(store, paperId, previous) {
  const current = await store.getMeta(paperId)
  if (current.status !== 'generating') return
  await store.saveMeta({
    ...current,
    status: previous.hasMock || previous.status === 'ready' ? 'ready' : 'diagnosed',
    hasMock: previous.hasMock === true,
    latestMockId: current.latestMockId ?? previous.latestMockId ?? null,
    coverage: current.coverage ?? previous.coverage ?? null,
  })
}

async function finishMock(store, meta, paperId, paper, coverage, parse, questions) {
  await store.saveMock(paperId, paper.id, paper, coverage)
  if (coverage.incomplete === true) {
    await store.saveMeta({
      ...meta,
      status: 'diagnosed',
      latestMockId: paper.id,
      coverage: 0,
    })
    throw new DeepeduError(502, 'mock/incomplete', '模拟卷还有题目没有生成完成，请继续生成未完成题目')
  }
  if (coverage.coverage === 1) {
    await store.savePublicMock(paperId, paper.id, toPublicPaper(paper))
    await store.saveLedger(markCovered(await store.readLedger(), paper.id, coverage.coveredPointIds))
    await store.saveMeta({
      ...meta,
      status: 'ready',
      hasMock: true,
      latestMockId: paper.id,
      coverage: 1,
    })
    return { paper, coverage, publicPaper: toPublicPaper(paper) }
  }
  await store.saveMeta({ ...meta, status: 'diagnosed', latestMockId: paper.id, coverage: coverage.coverage })
  throw new DeepeduError(409, 'mock/coverage-incomplete', '活跃薄弱点覆盖率未到 100%，请补齐未覆盖点')
}

function assemblePaper(mockId, meta, parse, questions, seed, groups, items, extras, measured, incomplete) {
  const fullScore = questions.reduce((sum, question) => sum + (question.maxScore || 0), 0)
  return {
    id: mockId,
    paperId: meta.id,
    title: `${meta.title || '试卷'} · 模拟`,
    subject: meta.subject,
    grade: meta.grade,
    durationMin: Math.max(30, questions.length * 3),
    fullScore: fullScore || questions.length,
    extraCount: extras.length,
    coverage: incomplete ? 0 : measured.coverage,
    seed,
    listeningNotice: parse?.listening === true,
    groups,
    items,
    incomplete: incomplete === true,
  }
}

export async function generateMock(ctx, store, settings, paperId, seedInput, hooks) {
  const meta = await store.getMeta(paperId)
  const parse = await store.readParse(paperId)
  const diagnosis = await store.readDiagnosis(paperId)
  if (diagnosis === null) throw new DeepeduError(409, 'paper/not-diagnosed', '请先完成诊断再出模拟卷')
  const questions = parse?.questions ?? []
  const ledger = await store.readLedger()
  const points = activePoints(ledger, meta.subject)
  const seed = typeof seedInput === 'string' && seedInput !== '' ? seedInput : newSeed()
  const plan = assignCoverage({ questions, activePoints: points, seed })
  const mockId = newId('m')
  const previous = { status: meta.status, hasMock: meta.hasMock, latestMockId: meta.latestMockId, coverage: meta.coverage }
  await store.saveMeta({ ...meta, status: 'generating' })

  try {
    const items = []
    const groups = []
    const groupMaterial = new Map()
    const total = plan.slots.length + plan.extras.length
    let done = 0
    const missingSlots = []
    const missingExtras = []

    for (const slot of plan.slots) {
      if (hooks.signal.aborted) throw new DeepeduError(499, 'job/cancelled', '任务已取消')
      const source = slot.question
      const pointName = slot.knowledgeName || source.knowledgePoints?.[0]
      await hooks.progress(`正在出题 ${done + 1} / ${total}`, done, total)
      const generated = await generateOne(ctx, settings, meta, slot, source, pointName, hooks.signal)
      const item = buildSlotItem(generated, slot, source, meta, pointName)
      if (item === null) missingSlots.push(slot)
      else {
        rememberGroup(groups, groupMaterial, source, generated, meta)
        items.push(item)
      }
      done += 1
    }

    for (const extra of plan.extras) {
      if (hooks.signal.aborted) throw new DeepeduError(499, 'job/cancelled', '任务已取消')
      await hooks.progress(`正在复现薄弱点 ${done + 1} / ${total}`, done, total)
      const slot = {
        targetDifficulty: extra.targetDifficulty,
        strategy: 'replay',
        replayType: extra.type,
        pointId: extra.point.id,
        isExtra: true,
      }
      const generated = await generateOne(ctx, settings, meta, slot, null, extra.point.name, hooks.signal)
      const item = buildExtraItem(generated, extra, meta)
      if (item === null) missingExtras.push(extra)
      else items.push(item)
      done += 1
    }

    for (const slot of missingSlots.splice(0)) {
      const source = slot.question
      const pointName = slot.knowledgeName || source.knowledgePoints?.[0]
      const generated = await generateOne(ctx, settings, meta, slot, source, pointName, hooks.signal)
      const item = buildSlotItem(generated, slot, source, meta, pointName)
      if (item === null) missingSlots.push(slot)
      else {
        rememberGroup(groups, groupMaterial, source, generated, meta)
        items.push(item)
      }
    }
    for (const extra of missingExtras.splice(0)) {
      const slot = {
        targetDifficulty: extra.targetDifficulty,
        strategy: 'replay',
        replayType: extra.type,
        pointId: extra.point.id,
        isExtra: true,
      }
      const generated = await generateOne(ctx, settings, meta, slot, null, extra.point.name, hooks.signal)
      const item = buildExtraItem(generated, extra, meta)
      if (item === null) missingExtras.push(extra)
      else items.push(item)
    }

    items.sort((left, right) => {
      const leftIndex = plan.slots.findIndex((slot) => slot.itemId === left.id)
      const rightIndex = plan.slots.findIndex((slot) => slot.itemId === right.id)
      if (left.isExtra && right.isExtra) return String(left.id).localeCompare(String(right.id))
      if (left.isExtra) return 1
      if (right.isExtra) return -1
      return leftIndex - rightIndex
    })

    const incomplete = missingSlots.length + missingExtras.length > 0
    const measured = measureCoverage(plan.activePointIds, items)
    const coverage = {
      mockId,
      subject: meta.subject,
      seed,
      activePointIds: plan.activePointIds,
      assignments: plan.assignments,
      ...measured,
      coverage: incomplete ? 0 : measured.coverage,
      incomplete,
      missingItemIds: [...missingSlots.map((slot) => slot.itemId), ...missingExtras.map((extra) => extra.itemId)],
    }
    const paper = assemblePaper(mockId, meta, parse, questions, seed, groups, items, plan.extras, measured, incomplete)
    return await finishMock(store, meta, paperId, paper, coverage, parse, questions)
  } catch (error) {
    if (error?.code !== 'mock/coverage-incomplete' && error?.code !== 'mock/incomplete') {
      await restorePaper(store, paperId, previous)
    }
    throw error
  }
}

export async function repairMock(ctx, store, settings, mockId, hooks) {
  const found = await store.findMock(mockId)
  const existing = found.paper
  const coverage = await store.readCoverage(found.paperId, mockId)
  if (existing.incomplete !== true && coverage?.incomplete !== true) {
    return await generateMock(ctx, store, settings, found.paperId, newSeed(), hooks)
  }

  const meta = await store.getMeta(found.paperId)
  const parse = await store.readParse(found.paperId)
  const diagnosis = await store.readDiagnosis(found.paperId)
  if (diagnosis === null) throw new DeepeduError(409, 'paper/not-diagnosed', '请先完成诊断再出模拟卷')
  const questions = parse?.questions ?? []
  const points = activePoints(await store.readLedger(), meta.subject)
  const seed = existing.seed || newSeed()
  const plan = assignCoverage({ questions, activePoints: points, seed })
  const previous = { status: meta.status, hasMock: meta.hasMock, latestMockId: meta.latestMockId, coverage: meta.coverage }
  await store.saveMeta({ ...meta, status: 'generating' })

  try {
    const have = new Map((existing.items ?? []).filter((item) => item.stem).map((item) => [item.id, item]))
    const items = []
    const groups = [...(existing.groups ?? [])]
    const groupMaterial = new Map(groups.map((group) => [group.id, group.material]))
    const missingSlots = []
    const missingExtras = []
    const total = plan.slots.length + plan.extras.length
    let done = 0

    for (const slot of plan.slots) {
      if (hooks.signal.aborted) throw new DeepeduError(499, 'job/cancelled', '任务已取消')
      await hooks.progress(`正在补齐题目 ${done + 1} / ${total}`, done, total)
      if (have.has(slot.itemId)) items.push(have.get(slot.itemId))
      else missingSlots.push(slot)
      done += 1
    }
    for (const extra of plan.extras) {
      if (have.has(extra.itemId)) items.push(have.get(extra.itemId))
      else missingExtras.push(extra)
    }

    for (const slot of missingSlots.splice(0)) {
      const source = slot.question
      const pointName = slot.knowledgeName || source.knowledgePoints?.[0]
      const generated = await generateOne(ctx, settings, meta, slot, source, pointName, hooks.signal)
      const item = buildSlotItem(generated, slot, source, meta, pointName)
      if (item === null) missingSlots.push(slot)
      else {
        rememberGroup(groups, groupMaterial, source, generated, meta)
        items.push(item)
      }
    }
    for (const extra of missingExtras.splice(0)) {
      const slot = {
        targetDifficulty: extra.targetDifficulty,
        strategy: 'replay',
        replayType: extra.type,
        pointId: extra.point.id,
        isExtra: true,
      }
      const generated = await generateOne(ctx, settings, meta, slot, null, extra.point.name, hooks.signal)
      const item = buildExtraItem(generated, extra, meta)
      if (item === null) missingExtras.push(extra)
      else items.push(item)
    }

    items.sort((left, right) => {
      const leftIndex = plan.slots.findIndex((slot) => slot.itemId === left.id)
      const rightIndex = plan.slots.findIndex((slot) => slot.itemId === right.id)
      if (left.isExtra && right.isExtra) return String(left.id).localeCompare(String(right.id))
      if (left.isExtra) return 1
      if (right.isExtra) return -1
      return leftIndex - rightIndex
    })

    const incomplete = missingSlots.length + missingExtras.length > 0
    const measured = measureCoverage(plan.activePointIds, items)
    const nextCoverage = {
      mockId,
      subject: meta.subject,
      seed,
      activePointIds: plan.activePointIds,
      assignments: plan.assignments,
      ...measured,
      coverage: incomplete ? 0 : measured.coverage,
      incomplete,
      missingItemIds: [...missingSlots.map((slot) => slot.itemId), ...missingExtras.map((extra) => extra.itemId)],
    }
    const paper = assemblePaper(mockId, meta, parse, questions, seed, groups, items, plan.extras, measured, incomplete)
    return await finishMock(store, meta, found.paperId, paper, nextCoverage, parse, questions)
  } catch (error) {
    if (error?.code !== 'mock/coverage-incomplete' && error?.code !== 'mock/incomplete') {
      await restorePaper(store, found.paperId, previous)
    }
    throw error
  }
}
