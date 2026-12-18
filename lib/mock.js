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
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { value } = await completeJson(ctx, settings, {
      system: mockSystem(),
      user: itemUser(meta, slot, source, pointName),
      signal,
      purpose: 'deepedu-mock',
    })
    last = value
    const stem = textField(value?.stem, 8000)
    if (stem && similarity(stem, source?.stem) < 0.6) return value
  }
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
  await store.saveMeta({ ...meta, status: 'generating' })

  const items = []
  const groups = []
  const groupMaterial = new Map()
  const total = plan.slots.length + plan.extras.length
  let done = 0

  for (const slot of plan.slots) {
    if (hooks.signal.aborted) throw new DeepeduError(499, 'job/cancelled', '任务已取消')
    const source = slot.question
    const pointName = slot.knowledgeName || source.knowledgePoints?.[0]
    await hooks.progress(`正在出题 ${done + 1} / ${total}`, done, total)
    const generated = await generateOne(ctx, settings, meta, slot, source, pointName, hooks.signal)
    const stem = textField(generated?.stem, 8000)
    if (!stem) throw new DeepeduError(502, 'mock/incomplete', `第 ${source.number} 题生成失败`)
    let groupId = source.groupId
    if (groupId) {
      if (!groupMaterial.has(groupId)) {
        const material = textField(generated?.groupMaterial, 8000) || `（${meta.subject}材料组 ${groupId}）`
        groupMaterial.set(groupId, material)
        groups.push({ id: groupId, type: source.type === 'cloze' ? 'cloze' : 'reading', material })
      }
    } else {
      groupId = null
    }
    items.push(attachCoverage({
      id: slot.itemId,
      mapsTo: source.id,
      groupId,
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
    }, slot, meta.subject, pointName))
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
    const stem = textField(generated?.stem, 8000)
    if (!stem) throw new DeepeduError(502, 'mock/incomplete', `薄弱点「${extra.point.name}」复现题生成失败`)
    items.push(attachCoverage({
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
    }, slot, meta.subject, extra.point.name))
    done += 1
  }

  const measured = measureCoverage(plan.activePointIds, items)
  const coverage = {
    mockId,
    subject: meta.subject,
    seed,
    activePointIds: plan.activePointIds,
    assignments: plan.assignments,
    ...measured,
  }
  const fullScore = questions.reduce((sum, question) => sum + (question.maxScore || 0), 0)
  const paper = {
    id: mockId,
    paperId,
    title: `${meta.title || '试卷'} · 模拟`,
    subject: meta.subject,
    grade: meta.grade,
    durationMin: Math.max(30, questions.length * 3),
    fullScore: fullScore || questions.length,
    extraCount: plan.extras.length,
    coverage: measured.coverage,
    seed,
    groups,
    items,
  }
  await store.saveMock(paperId, mockId, paper, coverage)
  if (measured.coverage === 1) {
    await store.savePublicMock(paperId, mockId, toPublicPaper(paper))
    await store.saveLedger(markCovered(await store.readLedger(), mockId, measured.coveredPointIds))
    await store.saveMeta({
      ...meta,
      status: 'ready',
      hasMock: true,
      latestMockId: mockId,
      coverage: 1,
    })
  } else {
    await store.saveMeta({ ...meta, status: 'diagnosed', latestMockId: mockId, coverage: measured.coverage })
    throw new DeepeduError(409, 'mock/coverage-incomplete', '活跃薄弱点覆盖率未到 100%，请补齐未覆盖点')
  }
  return { paper, coverage, publicPaper: toPublicPaper(paper) }
}

export async function repairMock(ctx, store, settings, mockId, hooks) {
  const found = await store.findMock(mockId)
  return await generateMock(ctx, store, settings, found.paperId, newSeed(), hooks)
}
