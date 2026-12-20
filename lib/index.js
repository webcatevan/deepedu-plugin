/**
 * DeepEdu 宿主半边：试卷上传、解析、诊断、薄弱点本、模拟卷与 Agent 工具。
 * 模型走 ctx.llm，默认跟随 Agent 当前模型。
 *
 * @module dsh-plugin-deepedu
 */

import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagnosePaper, fillExamples } from './diagnose.js'
import { DeepeduError, errorResponse, json, readJson, textField } from './errors.js'
import { buildDashboard } from './dashboard.js'
import { diagnosisMarkdown, mockMarkdown, weakpointsMarkdown } from './export.js'
import { JobQueue } from './jobs.js'
import { listCatalog, probeModel } from './llm.js'
import { generateMock, repairMock } from './mock.js'
import { applyReview, parsePaper, reviewReady } from './parse.js'
import { resolveSettings, IMAGE_TYPES } from './settings.js'
import { DeepeduStore, newId } from './storage.js'
import { defineJsonTool } from './tool-def.js'
import { forgetPaper, listPoints, mergeDiagnosis, updatePoint } from './weakpoints.js'
import { toPublicPaper } from './coverage.js'

export const name = 'ui-deepedu'
export const inject = ['attachments', 'connection', 'llm', 'tools', 'skills']

function decodePage(value, settings) {
  if (value === null || typeof value !== 'object') {
    throw new DeepeduError(400, 'request/invalid', '页面格式不正确')
  }
  const mediaType = value.mediaType
  if (typeof mediaType !== 'string' || !(mediaType in IMAGE_TYPES)) {
    throw new DeepeduError(415, 'upload/unsupported', '仅支持 JPG、PNG、WebP 图片')
  }
  const encoded = typeof value.data === 'string' ? value.data.replace(/^data:[^;]+;base64,/, '') : ''
  if (encoded === '') throw new DeepeduError(400, 'request/invalid', '图片内容为空')
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.byteLength === 0) throw new DeepeduError(400, 'request/invalid', '图片无法解码')
  if (bytes.byteLength > settings.maxImageBytes) {
    throw new DeepeduError(413, 'upload/too-large', `单张图片超过 ${Math.round(settings.maxImageBytes / 1024 / 1024)} MB`)
  }
  return { bytes, mediaType, extension: IMAGE_TYPES[mediaType] }
}

async function waitJob(jobs, job) {
  const done = await jobs.wait(job.id)
  if (done.status === 'cancelled') throw new DeepeduError(499, 'job/cancelled', '任务已取消')
  if (done.status === 'failed') {
    throw new DeepeduError(500, done.error?.code ?? 'internal', done.error?.message ?? '任务失败')
  }
  return done
}

function publicJob(job) {
  return {
    id: job.id,
    paperId: job.paperId,
    kind: job.kind,
    status: job.status,
    stage: job.stage,
    done: job.done,
    total: job.total,
    error: job.error,
    result: job.result ?? null,
  }
}

const PDFJS_FILES = {
  'pdf.min.mjs': 'text/javascript; charset=utf-8',
  'pdf.worker.min.mjs': 'text/javascript; charset=utf-8',
}

function vendorPdfjs(name) {
  const file = join(dirname(fileURLToPath(import.meta.url)), 'vendor', name)
  return existsSync(file) ? file : null
}

function registerClientStatus(ctx) {
  if (typeof ctx.inject !== 'function') return
  ctx.inject(['clientModules'], (sub) => {
    sub.effect(() => sub.connection.fetch.register({
      path: '/api/deepedu/client-status',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: () => {
        const registry = sub.clientModules
        const graph = registry.graph()
        return json({
          entries: graph.entries.map((entry) => entry.id),
          clientPath: registry.clientPath('dsh-plugin-deepedu') ?? null,
          rev: graph.rev,
        })
      },
    }), 'deepedu: client status')
  })
}

function registerSkill(ctx) {
  const here = dirname(fileURLToPath(import.meta.url))
  const file = join(here, '..', 'skill', 'SKILL.md')
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    return
  }
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw)
  if (frontmatter === null) return
  const fields = {}
  for (const line of frontmatter[1].split(/\r?\n/)) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    if (match !== null) fields[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '')
  }
  if (fields.name === undefined || fields.description === undefined) return
  ctx.effect(() => ctx.skills.register({
    name: fields.name,
    description: fields.description,
    content: raw.slice(frontmatter[0].length).trim(),
    path: file,
    resourceBase: { kind: 'directory', path: dirname(file) },
  }), 'deepedu: skill')
}

export async function apply(ctx, config) {
  const baseSettings = resolveSettings(config)
  const settings = { ...baseSettings }
  const dataDir = settings.dataDir ?? join(process.env.DSH_PROFILE_DIR ?? process.cwd(), 'deepedu-workshop')
  const store = new DeepeduStore(dataDir)
  const jobs = new JobQueue(store)
  await store.init()
  const prefs = await store.readPrefs()
  if (typeof prefs.provider === 'string' && prefs.provider !== '' && typeof prefs.model === 'string' && prefs.model !== '') {
    settings.provider = prefs.provider
    settings.model = prefs.model
  }

  async function configPayload() {
    let model
    let vision = false
    let warning
    try {
      const probed = await probeModel(ctx, settings)
      model = { provider: probed.provider, model: probed.model, label: probed.label }
      vision = probed.vision
    } catch (error) {
      warning = error instanceof DeepeduError ? error.message : String(error)
    }
    const saved = await store.readPrefs()
    return {
      model,
      vision,
      warning,
      followDefault: !(typeof saved.provider === 'string' && saved.provider !== '' && typeof saved.model === 'string' && saved.model !== ''),
      models: await listCatalog(ctx),
      difficulties: ['basic', 'standard', 'advanced', 'challenge'],
      reviewConfidence: settings.reviewConfidence,
      exampleWeakPointLimit: settings.exampleWeakPointLimit,
      limits: {
        maxImageBytes: settings.maxImageBytes,
        maxPdfBytes: settings.maxPdfBytes,
        maxPages: settings.maxPages,
        timeoutMs: settings.timeoutMs,
      },
      pdfjs: vendorPdfjs('pdf.min.mjs') === null ? null : {
        main: '/api/deepedu/asset?name=pdf.min.mjs',
        worker: '/api/deepedu/asset?name=pdf.worker.min.mjs',
      },
    }
  }
  if (typeof ctx.provide === 'function') ctx.provide('deepeduStore', store)

  const startParse = async (paperId) => jobs.start('parse', paperId, async (hooks) => {
    const meta = await store.getMeta(paperId)
    await store.saveMeta({ ...meta, status: 'parsing' })
    try {
      return await parsePaper(ctx, store, settings, paperId, hooks)
    } catch (error) {
      const current = await store.getMeta(paperId)
      await store.saveMeta({ ...current, status: error?.code === 'job/cancelled' ? 'uploaded' : 'failed' })
      throw error
    }
  })

  const startDiagnose = async (paperId) => jobs.start('diagnose', paperId, async (hooks) => {
    const parse = await store.readParse(paperId)
    if (parse === null || !reviewReady(parse.questions, settings.reviewConfidence)) {
      throw new DeepeduError(409, 'paper/needs-review', '还有未确认或未知的题目，请先完成确认表')
    }
    const diagnosis = await diagnosePaper(ctx, store, settings, paperId, hooks)
    const meta = await store.getMeta(paperId)
    const ledger = mergeDiagnosis(await store.readLedger(), meta, diagnosis, parse.questions)
    await store.saveLedger(ledger)
    return diagnosis
  })

  const routes = [
    ['/api/deepedu/config', ['GET'], async () => json(await configPayload())],
    ['/api/deepedu/settings', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        if (body.followDefault === true) {
          await store.savePrefs({})
          settings.provider = baseSettings.provider
          settings.model = baseSettings.model
        } else {
          const provider = textField(body.provider, 80)
          const model = textField(body.model, 120)
          if (provider === '' || model === '') throw new DeepeduError(400, 'request/invalid', '请选择提供方和模型')
          const catalog = await listCatalog(ctx)
          if (catalog.length > 0 && catalog.every((item) => item.provider !== provider || item.model !== model)) {
            throw new DeepeduError(400, 'request/invalid', '这个模型当前不可用')
          }
          await store.savePrefs({ provider, model })
          settings.provider = provider
          settings.model = model
        }
        return json(await configPayload())
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/asset', ['GET', 'HEAD'], async (request) => {
      try {
        const name = new URL(request.url).searchParams.get('name') ?? ''
        const type = PDFJS_FILES[name]
        const file = type === undefined ? null : vendorPdfjs(name)
        if (file === null) throw new DeepeduError(404, 'asset/not-found', '没有这份本地资源')
        const bytes = await readFile(file)
        return new Response(bytes, {
          headers: { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable' },
        })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/dashboard', ['GET'], async () => {
      try {
        return json(await buildDashboard(store))
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/papers', ['GET', 'POST'], async (request) => {
      try {
        if (request.method === 'GET') return json({ papers: await store.listPapers() })
        const body = await readJson(request)
        const pagesIn = Array.isArray(body.pages) ? body.pages : []
        if (pagesIn.length === 0) throw new DeepeduError(400, 'request/invalid', '请至少上传一页试卷')
        if (pagesIn.length > settings.maxPages) throw new DeepeduError(413, 'upload/too-large', `最多 ${settings.maxPages} 页`)
        const pages = pagesIn.map((page, index) => ({ n: index + 1, ...decodePage(page, settings) }))
        const meta = await store.createPaper({
          id: newId('p'),
          createdAt: new Date().toISOString(),
          title: textField(body.title, 80),
          subject: textField(body.subject, 40),
          grade: textField(body.grade, 40),
          sourceType: body.sourceType === 'pdf' ? 'pdf' : 'images',
          pageCount: pages.length,
          status: 'uploaded',
          score: null,
          accuracy: null,
        }, pages)
        return json({ paper: meta })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/paper', ['GET'], async (request) => {
      try {
        const id = new URL(request.url).searchParams.get('id') ?? ''
        if (id === '') throw new DeepeduError(400, 'request/invalid', '缺少试卷 id')
        return json(await store.getPaperBundle(id))
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/page', ['GET', 'HEAD'], async (request) => {
      try {
        const url = new URL(request.url)
        const paperId = url.searchParams.get('paper') ?? ''
        const n = Number(url.searchParams.get('n') ?? '0')
        const page = await store.readPage(paperId, n)
        return new Response(page.bytes, {
          headers: { 'content-type': page.mediaType, 'cache-control': 'private, max-age=31536000, immutable' },
        })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/parse', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const paperId = textField(body.paperId, 80)
        if (paperId === '') throw new DeepeduError(400, 'request/invalid', '缺少 paperId')
        await store.getMeta(paperId)
        const job = await startParse(paperId)
        return json({ jobId: job.id })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/review', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const paperId = textField(body.paperId, 80)
        const parse = await store.readParse(paperId)
        if (parse === null) throw new DeepeduError(409, 'paper/needs-review', '请先完成解析')
        const next = applyReview(parse, body, settings.reviewConfidence)
        await store.saveParse(paperId, next)
        const meta = await store.getMeta(paperId)
        await store.saveMeta({
          ...meta,
          title: textField(body.title, 80) || meta.title,
          subject: textField(body.subject, 40) || meta.subject,
          grade: textField(body.grade, 40) || meta.grade,
        })
        return json({ parse: next, ready: reviewReady(next.questions, settings.reviewConfidence) })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/diagnose', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const paperId = textField(body.paperId, 80)
        const job = await startDiagnose(paperId)
        return json({ jobId: job.id })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/examples', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const paperId = textField(body.paperId, 80)
        const weakPointId = textField(body.weakPointId, 80)
        const job = await jobs.start('examples', paperId, async (hooks) => {
          const diagnosis = await store.readDiagnosis(paperId)
          const parse = await store.readParse(paperId)
          const meta = await store.getMeta(paperId)
          const point = diagnosis?.weakPoints?.find((item) => item.id === weakPointId)
          if (point === undefined) throw new DeepeduError(404, 'weakpoint/not-found', '找不到这个薄弱点')
          await hooks.progress('生成学习示例', 0, 1)
          const filled = await fillExamples(ctx, settings, meta, point, parse.questions, hooks.signal)
          point.evidence = filled.evidence
          point.examples = filled.examples
          point.examplesReady = filled.examples.length >= 2
          await store.saveDiagnosis(paperId, diagnosis)
          return point
        })
        return json({ jobId: job.id })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/weakpoints', ['GET'], async (request) => {
      try {
        const url = new URL(request.url)
        const ledger = await store.readLedger()
        return json({
          updatedAt: ledger.updatedAt,
          points: listPoints(ledger, url.searchParams.get('subject') ?? '', url.searchParams.get('status') ?? ''),
        })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/weakpoints/update', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const result = updatePoint(await store.readLedger(), textField(body.id, 120), textField(body.action, 20))
        if (result.missing) throw new DeepeduError(404, 'weakpoint/not-found', '薄弱点本中没有该条')
        await store.saveLedger(result.ledger)
        return json({ ok: true, ledger: result.ledger })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/mock', ['GET', 'POST'], async (request) => {
      try {
        if (request.method === 'POST') {
          const body = await readJson(request)
          const paperId = textField(body.paperId, 80)
          const job = await jobs.start('mock', paperId, async (hooks) => (
            await generateMock(ctx, store, settings, paperId, textField(body.seed, 40), hooks)
          ))
          return json({ jobId: job.id })
        }
        const id = new URL(request.url).searchParams.get('id') ?? ''
        const found = await store.findMock(id)
        const coverage = await store.readCoverage(found.paperId, id)
        if ((coverage?.coverage ?? 0) < 1) {
          throw new DeepeduError(409, 'mock/coverage-incomplete', '活跃薄弱点覆盖率未到 100%，不能预览学生卷')
        }
        const publicPaper = await store.readPublicMock(found.paperId, id) ?? toPublicPaper(found.paper)
        return json({ paper: publicPaper, coverage })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/mock/teacher', ['GET'], async (request) => {
      try {
        const id = new URL(request.url).searchParams.get('id') ?? ''
        const found = await store.findMock(id)
        const coverage = await store.readCoverage(found.paperId, id)
        if ((coverage?.coverage ?? 0) < 1) {
          throw new DeepeduError(409, 'mock/coverage-incomplete', '活跃薄弱点覆盖率未到 100%，不能导出教师卷')
        }
        return json({ paper: found.paper, coverage })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/mock/coverage', ['GET'], async (request) => {
      try {
        const id = new URL(request.url).searchParams.get('id') ?? ''
        const found = await store.findMock(id)
        return json({ coverage: await store.readCoverage(found.paperId, id) })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/mock/repair', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const mockId = textField(body.mockId, 80)
        const found = await store.findMock(mockId)
        const job = await jobs.start('repair', found.paperId, async (hooks) => (
          await repairMock(ctx, store, settings, mockId, hooks)
        ))
        return json({ jobId: job.id })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/job', ['GET'], async (request) => {
      try {
        const id = new URL(request.url).searchParams.get('id') ?? ''
        return json({ job: publicJob(await jobs.get(id)) })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/job/cancel', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        return json({ job: publicJob(await jobs.cancel(textField(body.jobId, 80))) })
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/export', ['GET'], async (request) => {
      try {
        const url = new URL(request.url)
        const kind = url.searchParams.get('kind') ?? ''
        const paperId = url.searchParams.get('paper') ?? ''
        const mockId = url.searchParams.get('mock') ?? ''
        if (kind === 'weakpoints') {
          return json({ markdown: weakpointsMarkdown(await store.readLedger()) })
        }
        if (kind === 'diagnosis') {
          const bundle = await store.getPaperBundle(paperId)
          if (bundle.diagnosis === null) throw new DeepeduError(409, 'paper/not-diagnosed', '还没有诊断报告')
          return json({ markdown: diagnosisMarkdown(bundle.meta, bundle.diagnosis) })
        }
        if (kind === 'mock' || kind === 'mock-answer') {
          if (mockId === '') throw new DeepeduError(400, 'request/invalid', '导出模拟卷需要 mock id')
          const found = await store.findMock(mockId)
          const coverage = await store.readCoverage(found.paperId, mockId)
          if ((coverage?.coverage ?? 0) < 1) {
            throw new DeepeduError(409, 'mock/coverage-incomplete', '覆盖率未到 100%，不能导出')
          }
          return json({ markdown: mockMarkdown(found.paper, kind === 'mock-answer') })
        }
        throw new DeepeduError(400, 'request/invalid', '未知的导出类型')
      } catch (error) {
        return errorResponse(error)
      }
    }],
    ['/api/deepedu/delete', ['POST'], async (request) => {
      try {
        const body = await readJson(request)
        const paperId = textField(body.id, 80)
        await store.removePaper(paperId)
        await store.saveLedger(forgetPaper(await store.readLedger(), paperId))
        return json({ ok: true })
      } catch (error) {
        return errorResponse(error)
      }
    }],
  ]

  for (const [path, methods, fetch] of routes) {
    ctx.effect(
      () => ctx.connection.fetch.register({ path, methods, requestBody: 'buffered', fetch }),
      `deepedu: ${path} ${methods.join(',')}`,
    )
  }

  const tool = (spec) => {
    ctx.effect(() => ctx.tools.register(defineJsonTool(spec)), `deepedu: tool ${spec.name}`)
  }

  tool({
    name: 'deepedu__ingest_paper',
    description: '从本机绝对路径导入一张或多张试卷图片，返回 paperId。不接受 PDF。',
    parameters: {
      paths: { type: 'array', required: true, items: { type: 'string' }, description: '图片绝对路径列表' },
      title: { type: 'string' },
      subject: { type: 'string' },
      grade: { type: 'string' },
    },
    async execute(args) {
      const paths = Array.isArray(args.paths) ? args.paths : []
      if (paths.length === 0) throw new Error('paths 不能为空')
      const pages = []
      for (const [index, filePath] of paths.entries()) {
        if (!isAbsolute(filePath)) throw new Error('path 必须是绝对路径')
        const extension = extname(filePath).toLowerCase()
        if (extension === '.pdf') throw new Error('Agent 导入不接受 PDF，请改用面板上传或先转成图片（upload/unsupported）')
        const mediaType = extension === '.png' ? 'image/png' : extension === '.webp' ? 'image/webp' : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : ''
        if (mediaType === '') throw new Error('仅支持 JPG、PNG、WebP 图片')
        const bytes = await readFile(filePath)
        pages.push({ n: index + 1, bytes, mediaType, extension: IMAGE_TYPES[mediaType] })
      }
      const paper = await store.createPaper({
        id: newId('p'),
        createdAt: new Date().toISOString(),
        title: textField(args.title, 80),
        subject: textField(args.subject, 40),
        grade: textField(args.grade, 40),
        sourceType: 'images',
        pageCount: pages.length,
        status: 'uploaded',
      }, pages)
      return { paperId: paper.id, pageCount: paper.pageCount }
    },
  })

  tool({
    name: 'deepedu__parse_paper',
    description: '解析已导入的试卷，返回确认表。',
    parameters: { paperId: { type: 'string', required: true } },
    async execute(args) {
      const job = await startParse(String(args.paperId))
      await waitJob(jobs, job)
      return await store.readParse(String(args.paperId))
    },
  })

  tool({
    name: 'deepedu__submit_review',
    description: '提交题目对错确认。',
    parameters: {
      paperId: { type: 'string', required: true },
      questions: { type: 'json', required: true },
      acceptHighConfidence: { type: 'boolean' },
    },
    async execute(args) {
      const parse = await store.readParse(String(args.paperId))
      if (parse === null) throw new Error('请先解析试卷')
      const next = applyReview(parse, args, settings.reviewConfidence)
      await store.saveParse(String(args.paperId), next)
      return { parse: next, ready: reviewReady(next.questions, settings.reviewConfidence) }
    },
  })

  tool({
    name: 'deepedu__diagnose',
    description: '生成诊断与学习示例，并写入薄弱点本。',
    parameters: { paperId: { type: 'string', required: true } },
    async execute(args) {
      const job = await startDiagnose(String(args.paperId))
      await waitJob(jobs, job)
      return await store.readDiagnosis(String(args.paperId))
    },
  })

  tool({
    name: 'deepedu__list_weakpoints',
    description: '列出薄弱点本。',
    parameters: { subject: { type: 'string' }, status: { type: 'string' } },
    async execute(args) {
      const ledger = await store.readLedger()
      return { points: listPoints(ledger, args.subject ?? '', args.status ?? '') }
    },
  })

  tool({
    name: 'deepedu__update_weakpoint',
    description: '将薄弱点标为已掌握、重新激活或删除。action 为 master / activate / delete。',
    parameters: {
      id: { type: 'string', required: true },
      action: { type: 'string', required: true },
    },
    async execute(args) {
      const result = updatePoint(await store.readLedger(), String(args.id), String(args.action))
      if (result.missing) throw new Error('薄弱点本中没有该条')
      await store.saveLedger(result.ledger)
      return { ok: true }
    },
  })

  tool({
    name: 'deepedu__generate_mock',
    description: '生成模拟卷，返回不含答案的学生卷。覆盖率必须为 100%。',
    parameters: { paperId: { type: 'string', required: true }, seed: { type: 'string' } },
    async execute(args) {
      const job = await jobs.start('mock', String(args.paperId), async (hooks) => (
        await generateMock(ctx, store, settings, String(args.paperId), args.seed, hooks)
      ))
      const done = await waitJob(jobs, job)
      return done.result?.publicPaper ?? done.result
    },
  })

  tool({
    name: 'deepedu__get_coverage',
    description: '读取一套模拟卷的覆盖分配与覆盖率。',
    parameters: { mockId: { type: 'string', required: true } },
    async execute(args) {
      const found = await store.findMock(String(args.mockId))
      return await store.readCoverage(found.paperId, String(args.mockId))
    },
  })

  tool({
    name: 'deepedu__list_papers',
    description: '列出历史试卷。',
    parameters: {},
    async execute() {
      return { papers: await store.listPapers() }
    },
  })

  tool({
    name: 'deepedu__get_paper',
    description: '读取一份试卷的解析、诊断或最近模拟卷。',
    parameters: { paperId: { type: 'string', required: true } },
    async execute(args) {
      const bundle = await store.getPaperBundle(String(args.paperId))
      let mock = null
      if (bundle.meta.latestMockId) {
        mock = await store.readPublicMock(bundle.meta.id, bundle.meta.latestMockId)
      }
      return { ...bundle, mock }
    },
  })

  tool({
    name: 'deepedu__delete_paper',
    description: '删除一份试卷及其派生数据。',
    parameters: { paperId: { type: 'string', required: true } },
    async execute(args) {
      await store.removePaper(String(args.paperId))
      await store.saveLedger(forgetPaper(await store.readLedger(), String(args.paperId)))
      return { ok: true }
    },
  })

  registerSkill(ctx)
  registerClientStatus(ctx)
}
