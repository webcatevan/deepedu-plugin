import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asResult, mergeQuestions, normalizeFigureBox, normalizeQuestion, optionsIncomplete, reviewReady, shouldMerge, stemNeedsFigure } from '../lib/parse.js'

test('有作答时不把题目记成未作答', () => {
  assert.equal(asResult('blank', '0.48'), 'unknown')
  assert.equal(asResult('blank', ''), 'blank')
  assert.equal(asResult('correct', 'B'), 'correct')
})

test('看图选择题只有选项字母时标为不完整', () => {
  assert.equal(optionsIncomplete(['A.', 'B.', 'C.', 'D.']), true)
  assert.equal(optionsIncomplete(['A. 0', 'B. 1']), false)
})

test('如图题需要配图，并把坐标收成 0 到 1 的框', () => {
  assert.equal(stemNeedsFigure('如图，在平面直角坐标系中'), true)
  assert.equal(stemNeedsFigure('计算 1+1'), false)
  const question = normalizeQuestion({ stem: '如图，平行四边形 ABCD', mark: 'correct', studentAnswer: 'D' }, 0, 1)
  assert.equal(question.needsFigure, true)
  assert.equal(question.figureBox, null)
  const box = normalizeFigureBox({ x: 80, y: 360, w: 420, h: 280 })
  assert.ok(box.x >= 0 && box.y >= 0)
  assert.ok(box.x + box.w <= 1 && box.y + box.h <= 1)
  assert.ok(box.w > 0.3 && box.h > 0.2)
  const tight = normalizeFigureBox({ x: 0.1, y: 0.3, w: 0.2, h: 0.2 })
  assert.ok(tight.x < 0.1 && tight.y < 0.3)
  assert.ok(tight.x + tight.w > 0.3 && tight.y + tight.h > 0.5)
})

test('续题和跨页同号题合并，计分小问保持分开', () => {
  const pages = [
    { questions: [normalizeQuestion({ number: '19', stem: '求作中点', mark: 'blank', studentAnswer: '' }, 0, 2)] },
    { questions: [normalizeQuestion({ number: '19-续', stem: '补全证明', studentAnswer: '①AEC', mark: 'unknown', continuesFromPrevious: false }, 0, 2)] },
    { questions: [normalizeQuestion({ number: '26', stem: '题干在页面底部截断', studentAnswer: 'm<n', mark: 'unknown' }, 0, 3)] },
    { questions: [normalizeQuestion({ number: '26(2)', stem: '求 a 的范围', studentAnswer: 'a>1', mark: 'unknown' }, 0, 4)] },
    { questions: [normalizeQuestion({ number: '27(1)', stem: '第一问', studentAnswer: '1', mark: 'correct' }, 0, 4)] },
    { questions: [normalizeQuestion({ number: '27(2)', stem: '第二问', studentAnswer: '2', mark: 'wrong' }, 0, 5)] },
  ]
  const merged = mergeQuestions(pages)
  assert.equal(merged.length, 4)
  assert.equal(merged[0].number, '19')
  assert.match(merged[0].stem, /补全证明/)
  assert.equal(merged[0].studentAnswer, '①AEC')
  assert.equal(merged[1].number, '26')
  assert.match(merged[1].stem, /求 a 的范围/)
  assert.equal(merged[2].number, '27(1)')
  assert.equal(merged[3].number, '27(2)')
  assert.equal(shouldMerge(merged[2], normalizeQuestion({ number: '27(2)', stem: '第二问' }, 0, 5)), false)
})

test('低置信度和未知题不能直接进入诊断', () => {
  assert.equal(reviewReady([{ result: 'correct', confidence: 0.9, reviewed: false }], 0.85), true)
  assert.equal(reviewReady([{ result: 'correct', confidence: 0.7, reviewed: false }], 0.85), false)
  assert.equal(reviewReady([{ result: 'unknown', confidence: 0.99, reviewed: true }], 0.85), false)
})
