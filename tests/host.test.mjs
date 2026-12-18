import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { apply } from '../lib/index.js'

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

function pageQuestions() {
  return {
    subject: '数学',
    grade: '九年级',
    title: '样卷',
    questions: [
      { number: '1', section: '一、选择题', type: 'choice', stem: '1+1=?', options: ['A. 1', 'B. 2'], studentAnswer: 'B', mark: 'correct', knowledgePoints: ['有理数'], confidence: 0.95, sourceDifficulty: 'standard' },
      { number: '2', section: '一、选择题', type: 'choice', stem: '2+2=?', options: ['A. 3', 'B. 4'], studentAnswer: 'A', mark: 'wrong', knowledgePoints: ['有理数运算'], confidence: 0.93, sourceDifficulty: 'standard' },
      { number: '3', section: '二、填空题', type: 'fill', stem: '3+3=?', studentAnswer: '5', mark: 'wrong', knowledgePoints: ['加法'], confidence: 0.9, sourceDifficulty: 'standard' },
      { number: '4', section: '二、填空题', type: 'fill', stem: '4+4=?', studentAnswer: '', mark: 'blank', knowledgePoints: ['加法运算'], confidence: 0.9, sourceDifficulty: 'standard' },
      { number: '5', section: '三、解答题', type: 'calc', stem: '解方程', studentAnswer: 'x=1', mark: 'partial', knowledgePoints: ['一元一次方程'], confidence: 0.7, sourceDifficulty: 'standard' },
      { number: '6', section: '三、解答题', type: 'calc', stem: '压轴题', studentAnswer: '略', mark: 'correct', knowledgePoints: ['综合应用'], confidence: 0.9, sourceDifficulty: 'challenge' },
      { number: '7', section: '四、阅读', type: 'reading', groupId: 'g1', groupMaterial: '阅读材料', stem: '问题一', studentAnswer: 'A', mark: 'correct', knowledgePoints: ['阅读理解'], confidence: 0.9, sourceDifficulty: 'standard' },
      { number: '8', section: '四、阅读', type: 'reading', groupId: 'g1', groupMaterial: '阅读材料', stem: '问题二', studentAnswer: 'B', mark: 'wrong', knowledgePoints: ['阅读推断'], confidence: 0.88, sourceDifficulty: 'standard' },
    ],
  }
}

function makeModel() {
  const state = { vision: true }
  const llm = {
    async prepareCall(_route, _signal, prepare) {
      const model = { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', inputModalities: state.vision ? ['text', 'image'] : ['text'] }
      const config = prepare === undefined ? {} : prepare({}, model)
      return {
        config,
        stream: (options) => {
          state.last = options
          const purpose = options.purpose
          let payload
          if (purpose === 'deepedu-parse') payload = pageQuestions()
          else if (purpose === 'deepedu-examples') {
            payload = {
              evidence: '原卷相关题目失分',
              examples: [
                { title: '例 1', problem: '新例题甲', thinking: '先看条件', solution: '步骤与答案甲', pitfalls: ['符号'], quickCheck: { problem: '练1', answer: '1' } },
                { title: '例 2', problem: '新例题乙', thinking: '再转化', solution: '步骤与答案乙', pitfalls: ['漏解'], quickCheck: { problem: '练2', answer: '2' } },
              ],
            }
          } else {
            payload = {
              stem: `新编题目 ${Math.random().toString(16).slice(2)}，与原题情境不同`,
              options: [],
              answer: '42',
              explanation: '解析过程',
              groupMaterial: '新的阅读材料，人物与情节都已更换。',
              maxScore: 5,
            }
          }
          return (async function* () {
            yield { type: 'text-delta', text: JSON.stringify(payload) }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })()
        },
      }
    },
  }
  return { state, llm }
}

function makeContext() {
  const routes = new Map()
  const tools = new Map()
  const skills = []
  const ctx = {
    routes,
    toolMap: tools,
    skillList: skills,
    async effect(callback) { return callback() },
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
      return undefined
    },
    provide(name, value) { ctx[name] = value; return () => {} },
    connection: { fetch: { register(definition) { routes.set(`${definition.path}|${definition.methods.join(',')}`, definition); routes.set(definition.path, definition); return () => {} } } },
    tools: { register(tool) { tools.set(tool.name, tool); return () => {} } },
    skills: { register(skill) { skills.push(skill); return () => {} } },
    attachments: { async saveImage(input) { return { attachmentId: 'sha256:fixture', mediaType: input.mediaType, name: input.name } } },
  }
  return ctx
}

async function callRoute(ctx, path, method, body, query = '') {
  const definition = ctx.routes.get(path)
  assert.ok(definition, `route ${path} should be registered`)
  const request = new Request(`http://localhost${path}${query}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const response = await definition.fetch(request)
  const isJson = (response.headers.get('content-type') ?? '').includes('application/json')
  return { status: response.status, body: isJson ? await response.json() : await response.arrayBuffer() }
}

async function waitJob(ctx, jobId) {
  for (let i = 0; i < 80; i += 1) {
    const { body } = await callRoute(ctx, '/api/deepedu/job', 'GET', undefined, `?id=${encodeURIComponent(jobId)}`)
    if (body.job.status === 'succeeded' || body.job.status === 'failed' || body.job.status === 'cancelled') return body.job
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('job timeout')
}

let root
let ctx
let model

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'deepedu-test-'))
  ctx = makeContext()
  model = makeModel()
  ctx.llm = model.llm
  await apply(ctx, { dataDir: root, timeoutMs: 15000 })
})

after(async () => {
  await rm(root, { recursive: true, force: true })
})

test('注册路由、工具与技能', () => {
  assert.ok(ctx.routes.has('/api/deepedu/config'))
  assert.ok(ctx.routes.has('/api/deepedu/papers'))
  assert.equal(ctx.toolMap.has('deepedu__generate_mock'), true)
  assert.equal(ctx.skillList[0].name, 'deepedu')
})

test('上传校验：空页与非法类型', async () => {
  const empty = await callRoute(ctx, '/api/deepedu/papers', 'POST', { pages: [] })
  assert.equal(empty.status, 400)
  const bad = await callRoute(ctx, '/api/deepedu/papers', 'POST', { pages: [{ mediaType: 'application/pdf', data: PNG_BASE64 }] })
  assert.equal(bad.status, 415)
})

test('完整流程：解析、批量确认、诊断、薄弱点合并、出卷与公开卷去答案', async () => {
  const uploaded = await callRoute(ctx, '/api/deepedu/papers', 'POST', {
    pages: [{ mediaType: 'image/png', data: PNG_BASE64 }],
    subject: '数学',
    title: '样卷',
  })
  assert.equal(uploaded.status, 200)
  const paperId = uploaded.body.paper.id

  const parsed = await callRoute(ctx, '/api/deepedu/parse', 'POST', { paperId })
  const parseJob = await waitJob(ctx, parsed.body.jobId)
  assert.equal(parseJob.status, 'succeeded')

  const blocked = await callRoute(ctx, '/api/deepedu/diagnose', 'POST', { paperId })
  const blockedJob = await waitJob(ctx, blocked.body.jobId)
  assert.equal(blockedJob.status, 'failed')
  assert.equal(blockedJob.error.code, 'paper/needs-review')

  const bundle = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  assert.equal(bundle.body.parse.questions.length, 8)
  const reviewed = await callRoute(ctx, '/api/deepedu/review', 'POST', {
    paperId,
    acceptHighConfidence: true,
    questions: bundle.body.parse.questions.map((question) => (
      question.number === '5' ? { ...question, result: 'wrong', reviewed: true } : question
    )),
  })
  assert.equal(reviewed.body.ready, true)

  const diagnosed = await callRoute(ctx, '/api/deepedu/diagnose', 'POST', { paperId })
  const diagJob = await waitJob(ctx, diagnosed.body.jobId)
  assert.equal(diagJob.status, 'succeeded')
  const after = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  const readyExamples = after.body.diagnosis.weakPoints.filter((point) => point.examplesReady)
  assert.equal(readyExamples.length <= 3, true)
  assert.equal(readyExamples[0].examples.length >= 2, true)

  const weak = await callRoute(ctx, '/api/deepedu/weakpoints', 'GET', undefined, '?subject=数学&status=active')
  assert.equal(weak.body.points.length >= 3, true)

  const mockStart = await callRoute(ctx, '/api/deepedu/mock', 'POST', { paperId, seed: 'fixed-seed' })
  const mockJob = await waitJob(ctx, mockStart.body.jobId)
  assert.equal(mockJob.status, 'succeeded')
  const mockId = mockJob.result.paper.id
  const student = await callRoute(ctx, '/api/deepedu/mock', 'GET', undefined, `?id=${mockId}`)
  assert.equal(student.status, 200)
  assert.equal(JSON.stringify(student.body.paper).includes('"answer"'), false)
  const teacher = await callRoute(ctx, '/api/deepedu/mock/teacher', 'GET', undefined, `?id=${mockId}`)
  assert.equal(typeof teacher.body.paper.items[0].answer, 'string')
  const coverage = await callRoute(ctx, '/api/deepedu/mock/coverage', 'GET', undefined, `?id=${mockId}`)
  assert.equal(coverage.body.coverage.coverage, 1)

  const again = await callRoute(ctx, '/api/deepedu/diagnose', 'POST', { paperId })
  await waitJob(ctx, again.body.jobId)
  const weak2 = await callRoute(ctx, '/api/deepedu/weakpoints', 'GET', undefined, '?subject=数学')
  const names = weak2.body.points.map((point) => point.name)
  assert.equal(new Set(names).size, names.length)
})

test('无视觉模型时解析失败', async () => {
  model.state.vision = false
  const uploaded = await callRoute(ctx, '/api/deepedu/papers', 'POST', {
    pages: [{ mediaType: 'image/png', data: PNG_BASE64 }],
  })
  const parsed = await callRoute(ctx, '/api/deepedu/parse', 'POST', { paperId: uploaded.body.paper.id })
  const job = await waitJob(ctx, parsed.body.jobId)
  assert.equal(job.status, 'failed')
  assert.equal(job.error.code, 'model/no-vision')
  model.state.vision = true
})

test('工具拒绝 PDF 路径', async () => {
  await assert.rejects(
    () => ctx.toolMap.get('deepedu__ingest_paper').execute({ paths: ['/tmp/paper.pdf'] }),
    /PDF/,
  )
})
