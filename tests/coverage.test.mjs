import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assignCoverage, mapDifficulty, measureCoverage } from '../lib/coverage.js'

test('难度映射固定', () => {
  assert.deepEqual(mapDifficulty('correct', 'standard'), { targetDifficulty: 'advanced', strategy: 'escalate', alreadyMax: false })
  assert.deepEqual(mapDifficulty('correct', 'challenge'), { targetDifficulty: 'challenge', strategy: 'escalate', alreadyMax: true })
  assert.deepEqual(mapDifficulty('wrong', 'standard'), { targetDifficulty: 'standard', strategy: 'reinforce', alreadyMax: false })
  assert.deepEqual(mapDifficulty('partial', 'standard'), { targetDifficulty: 'standard', strategy: 'reinforce', alreadyMax: false })
  assert.deepEqual(mapDifficulty('blank', 'standard'), { targetDifficulty: 'standard', strategy: 'reinforce', alreadyMax: false })
})

function q(id, result, point, extra = {}) {
  return {
    id,
    number: id,
    result,
    knowledgePoints: [point],
    sourceDifficulty: extra.sourceDifficulty ?? 'standard',
    groupId: extra.groupId ?? null,
    type: extra.type ?? 'fill',
  }
}

test('剩余 1 个历史点落入加深槽，不追加复现题', () => {
  const questions = [
    q('q1', 'wrong', '一次函数'),
    q('q2', 'wrong', '分式方程'),
    q('q3', 'correct', '整式'),
    q('q4', 'correct', '不等式'),
    q('q5', 'correct', '几何'),
    q('q6', 'correct', '概率'),
  ]
  const activePoints = [
    { id: 'wk_数学_一次函数', name: '一次函数', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'wk_数学_分式方程', name: '分式方程', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'wk_数学_因式分解', name: '因式分解', lastDifficulty: 'standard', lastQuestionType: 'calc' },
  ]
  const plan = assignCoverage({ questions, activePoints, seed: 'seed-a' })
  assert.equal(plan.extras.length, 0)
  assert.equal(plan.assignments.length, 3)
  assert.equal(plan.assignments.filter((item) => item.slot === 'replay').length, 1)
})

test('加深槽不够时追加复现题', () => {
  const questions = [
    q('q1', 'wrong', '一次函数'),
    q('q2', 'correct', '整式'),
    q('q3', 'correct', '不等式'),
  ]
  const activePoints = [
    { id: 'wk_数学_一次函数', name: '一次函数', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'a', name: 'A', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'b', name: 'B', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'c', name: 'C', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'd', name: 'D', lastDifficulty: 'standard', lastQuestionType: 'fill' },
  ]
  const plan = assignCoverage({ questions, activePoints, seed: 'seed-b' })
  assert.equal(plan.extras.length, 2)
})

test('材料组加深槽不承接无关历史薄弱点', () => {
  const questions = [
    q('q1', 'wrong', '一次函数'),
    q('q2', 'correct', '阅读', { groupId: 'g1', type: 'reading' }),
    q('q3', 'correct', '阅读', { groupId: 'g1', type: 'reading' }),
  ]
  const activePoints = [
    { id: 'wk_数学_一次函数', name: '一次函数', lastDifficulty: 'standard', lastQuestionType: 'fill' },
    { id: 'wk_数学_因式分解', name: '因式分解', lastDifficulty: 'standard', lastQuestionType: 'calc' },
  ]
  const plan = assignCoverage({ questions, activePoints, seed: 'seed-c' })
  assert.equal(plan.slots.filter((slot) => slot.grouped && slot.strategy === 'replay').length, 0)
  assert.equal(plan.extras.length, 1)
})

test('缺少活跃点时覆盖率不足', () => {
  const measured = measureCoverage(['a', 'b'], [{ coveredPointIds: ['a'] }])
  assert.equal(measured.coverage < 1, true)
  assert.deepEqual(measured.uncoveredPointIds, ['b'])
})
