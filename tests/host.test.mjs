import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { apply } from '../lib/index.js'
import { DeepeduStore } from '../lib/storage.js'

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
    listProviders() {
      return [{ id: 'deepseek-account', name: 'DeepSeek' }]
    },
    async listModels() {
      return [
        { provider: 'deepseek-account', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', inputModalities: ['text', 'image'] },
        { provider: 'deepseek-account', id: 'deepseek-chat', name: 'DeepSeek Chat', inputModalities: ['text'] },
      ]
    },
    async prepareCall(route, _signal, prepare) {
      const vision = state.vision && route?.model !== 'deepseek-chat'
      const model = { id: route?.model || 'deepseek-flash', name: route?.model === 'deepseek-chat' ? 'DeepSeek Chat' : 'DeepSeek-V4.1-Flash', inputModalities: vision ? ['text', 'image'] : ['text'] }
      const config = prepare === undefined ? {} : prepare({}, model)
      return {
        config,
        stream: (options) => {
          state.last = options
          const purpose = options.purpose
          let payload
          if (purpose === 'deepedu-parse') payload = pageQuestions()
          else if (purpose === 'deepedu-classify') {
            payload = { items: [
              { id: 'q2', errorType: 'calculation' },
              { id: 'q3', errorType: 'concept' },
              { id: 'q4', errorType: 'blank' },
              { id: 'q5', errorType: 'steps' },
              { id: 'q8', errorType: 'misread' },
            ] }
          } else if (purpose === 'deepedu-examples') {
            if (state.failExamples) throw Object.assign(new Error('examples unavailable'), { code: 'model/unavailable' })
            payload = {
              evidence: '原卷相关题目失分',
              examples: [
                { title: '例 1', problem: '新例题甲', thinking: '先看条件', solution: '步骤与答案甲', pitfalls: ['符号'], quickCheck: { problem: '练1', answer: '1' } },
                { title: '例 2', problem: '新例题乙', thinking: '再转化', solution: '步骤与答案乙', pitfalls: ['漏解'], quickCheck: { problem: '练2', answer: '2' } },
              ],
            }
          } else {
            payload = {
              stem: state.emptyMock ? '' : `新编题目 ${Math.random().toString(16).slice(2)}，与原题情境不同`,
              options: [],
              answer: '42',
              explanation: '解析过程',
              groupMaterial: '新的阅读材料，人物与情节都已更换。',
              maxScore: 5,
            }
          }
          return (async function* () {
            if (state.hang) {
              await new Promise((_, reject) => {
                const signal = options.signal
                if (signal?.aborted) reject(Object.assign(new Error('aborted'), { code: 'job/cancelled' }))
                else signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'job/cancelled' })), { once: true })
              })
            }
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
  assert.ok(ctx.routes.has('/api/deepedu/settings|POST'))
  assert.ok(ctx.routes.has('/api/deepedu/dashboard'))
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
  const beforeDiagnose = await callRoute(ctx, '/api/deepedu/dashboard', 'GET')
  assert.equal(beforeDiagnose.body.latestPaperId, null)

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

  const dash = await callRoute(ctx, '/api/deepedu/dashboard', 'GET')
  assert.equal(dash.status, 200)
  assert.equal(dash.body.kpis.wrongTotal, 5)
  assert.equal(dash.body.recent.length, 5)
  assert.equal(dash.body.subjects.find((item) => item.name === '数学').count, 5)
  assert.equal(dash.body.topWeak.length >= 3, true)
  assert.equal(dash.body.mistakes[0].stem.length > 0, true)
  assert.equal(dash.body.kpis.reviewed, 0)
  assert.equal(dash.body.latestPaperId, paperId)
  assert.equal(after.body.diagnosis.questions.find((question) => question.number === '2').errorType, 'calculation')
  assert.equal(after.body.diagnosis.weakPoints[0].examples[0].pitfalls.length > 0, true)
  assert.equal(typeof after.body.diagnosis.weakPoints[0].examples[0].quickCheck.answer, 'string')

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

test('学习示例失败时仍保存诊断并写入薄弱点本', async () => {
  const uploaded = await callRoute(ctx, '/api/deepedu/papers', 'POST', {
    pages: [{ mediaType: 'image/png', data: PNG_BASE64 }],
    subject: '数学',
    title: '示例失败卷',
  })
  const paperId = uploaded.body.paper.id
  const parsed = await callRoute(ctx, '/api/deepedu/parse', 'POST', { paperId })
  await waitJob(ctx, parsed.body.jobId)
  const bundle = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  await callRoute(ctx, '/api/deepedu/review', 'POST', {
    paperId,
    acceptHighConfidence: true,
    questions: bundle.body.parse.questions.map((question) => (
      question.number === '5' ? { ...question, result: 'wrong', reviewed: true } : question
    )),
  })
  model.state.failExamples = true
  const diagnosed = await callRoute(ctx, '/api/deepedu/diagnose', 'POST', { paperId })
  const diagJob = await waitJob(ctx, diagnosed.body.jobId)
  model.state.failExamples = false
  assert.equal(diagJob.status, 'succeeded')
  const after = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  assert.equal(after.body.meta.status, 'diagnosed')
  assert.equal(after.body.diagnosis.weakPoints.length > 0, true)
  assert.equal(after.body.diagnosis.weakPoints[0].examplesReady, false)
  const weak = await callRoute(ctx, '/api/deepedu/weakpoints', 'GET', undefined, '?subject=数学&status=active')
  assert.equal(weak.body.points.length >= 3, true)
})

test('模拟卷题目未生成完时保留已诊断状态，并可继续补齐', async () => {
  const uploaded = await callRoute(ctx, '/api/deepedu/papers', 'POST', {
    pages: [{ mediaType: 'image/png', data: PNG_BASE64 }],
    subject: '数学',
    title: '出卷失败卷',
  })
  const paperId = uploaded.body.paper.id
  const parsed = await callRoute(ctx, '/api/deepedu/parse', 'POST', { paperId })
  await waitJob(ctx, parsed.body.jobId)
  const bundle = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  await callRoute(ctx, '/api/deepedu/review', 'POST', {
    paperId,
    acceptHighConfidence: true,
    questions: bundle.body.parse.questions.map((question) => (
      question.number === '5' ? { ...question, result: 'wrong', reviewed: true } : question
    )),
  })
  const diagnosed = await callRoute(ctx, '/api/deepedu/diagnose', 'POST', { paperId })
  await waitJob(ctx, diagnosed.body.jobId)

  model.state.emptyMock = true
  const mockStart = await callRoute(ctx, '/api/deepedu/mock', 'POST', { paperId, seed: 'empty-seed' })
  const mockJob = await waitJob(ctx, mockStart.body.jobId)
  model.state.emptyMock = false
  assert.equal(mockJob.status, 'failed')
  assert.equal(mockJob.error.code, 'mock/incomplete')
  const failed = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  assert.equal(failed.body.meta.status, 'diagnosed')
  assert.equal(failed.body.meta.coverage, 0)
  assert.equal(typeof failed.body.meta.latestMockId, 'string')

  const repaired = await callRoute(ctx, '/api/deepedu/mock/repair', 'POST', { mockId: failed.body.meta.latestMockId })
  const repairJob = await waitJob(ctx, repaired.body.jobId)
  assert.equal(repairJob.status, 'succeeded')
  const ready = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  assert.equal(ready.body.meta.status, 'ready')
  assert.equal(ready.body.meta.coverage, 1)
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

test('取消解析会保留已上传页图，删除试卷会回写薄弱点本', async () => {
  const uploaded = await callRoute(ctx, '/api/deepedu/papers', 'POST', {
    pages: [{ mediaType: 'image/png', data: PNG_BASE64 }],
    subject: '数学',
    title: '待取消',
  })
  const paperId = uploaded.body.paper.id
  model.state.hang = true
  const parsed = await callRoute(ctx, '/api/deepedu/parse', 'POST', { paperId })
  await callRoute(ctx, '/api/deepedu/job/cancel', 'POST', { jobId: parsed.body.jobId })
  const job = await waitJob(ctx, parsed.body.jobId)
  model.state.hang = false
  assert.equal(job.status, 'cancelled')
  let meta
  for (let i = 0; i < 40; i += 1) {
    meta = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
    if (meta.body.meta.status === 'uploaded') break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal(meta.body.meta.status, 'uploaded')
  assert.equal(meta.body.meta.pageCount, 1)

  const removed = await callRoute(ctx, '/api/deepedu/delete', 'POST', { id: paperId })
  assert.equal(removed.status, 200)
  const missing = await callRoute(ctx, '/api/deepedu/paper', 'GET', undefined, `?id=${paperId}`)
  assert.equal(missing.status, 404)
})

test('个人设置可以改用目录里的其他模型', async () => {
  const listed = await callRoute(ctx, '/api/deepedu/config', 'GET')
  assert.equal(listed.status, 200)
  assert.equal(listed.body.followDefault, true)
  assert.equal(listed.body.models.some((item) => item.model === 'deepseek-chat'), true)
  const saved = await callRoute(ctx, '/api/deepedu/settings', 'POST', { provider: 'deepseek-account', model: 'deepseek-chat' })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.followDefault, false)
  assert.equal(saved.body.model.model, 'deepseek-chat')
  assert.equal(saved.body.vision, false)
  const missing = await callRoute(ctx, '/api/deepedu/settings', 'POST', { provider: 'deepseek-account', model: 'no-such-model' })
  assert.equal(missing.status, 400)
  const restored = await callRoute(ctx, '/api/deepedu/settings', 'POST', { followDefault: true })
  assert.equal(restored.status, 200)
  assert.equal(restored.body.followDefault, true)
  assert.equal(restored.body.model.model, 'deepseek-flash')
})

test('本地 PDF 资源可以按名称读取', async () => {
  const asset = await callRoute(ctx, '/api/deepedu/asset', 'GET', undefined, '?name=pdf.min.mjs')
  assert.equal(asset.status, 200)
  assert.equal(asset.body.byteLength > 1000, true)
})

test('并发写同一任务文件不会因临时文件改名失败', async () => {
  const store = new DeepeduStore(join(root, 'concurrent-jobs'))
  await store.init()
  const job = { id: 'j_concurrent', status: 'running', done: 0 }
  await Promise.all(Array.from({ length: 24 }, (_, index) => store.saveJob({ ...job, done: index })))
  const saved = await store.readJob('j_concurrent')
  assert.equal(saved.id, 'j_concurrent')
  assert.equal(typeof saved.done, 'number')
})
