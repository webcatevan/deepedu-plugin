import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deriveWeakPoints } from '../lib/diagnose.js'
import { emptyLedger, mergeDiagnosis, samePointName } from '../lib/weakpoints.js'

test('近义考点视为同一薄弱点', () => {
  assert.equal(samePointName('二次函数', '二次函数图像'), true)
  assert.equal(samePointName('圆周角定理', '圆周角'), true)
  assert.equal(samePointName('圆', '圆周角'), false)
})

test('同一卷近义考点合并后记账', () => {
  const questions = [
    { id: 'q1', number: '1', result: 'wrong', knowledgePoints: ['二次函数'], maxScore: 4, earnedScore: 0, errorType: 'concept', sourceDifficulty: 'standard', type: 'calc' },
    { id: 'q2', number: '2', result: 'wrong', knowledgePoints: ['二次函数图像'], maxScore: 4, earnedScore: 0, errorType: 'concept', sourceDifficulty: 'standard', type: 'calc' },
  ]
  const derived = deriveWeakPoints(questions)
  assert.equal(derived.weakPoints.length, 1)
  assert.equal(derived.weakPoints[0].questionIds.length, 2)
})

test('下一份卷全对近义考点时自动标为已掌握', () => {
  const first = mergeDiagnosis(emptyLedger(), { id: 'p1', subject: '数学' }, {
    weakPoints: [{ name: '二次函数', questionIds: ['q1'] }],
  }, [{ id: 'q1', result: 'wrong', knowledgePoints: ['二次函数'], errorType: 'concept', sourceDifficulty: 'standard', type: 'calc' }])
  assert.equal(first.points[0].status, 'active')
  const second = mergeDiagnosis(first, { id: 'p2', subject: '数学' }, { weakPoints: [] }, [
    { id: 'q9', result: 'correct', knowledgePoints: ['二次函数图像'] },
  ])
  assert.equal(second.points.length, 1)
  assert.equal(second.points[0].status, 'mastered')
  assert.equal(second.points[0].masteredBy, 'p2')
})
