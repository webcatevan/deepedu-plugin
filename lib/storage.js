import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DeepeduError } from './errors.js'
import { emptyLedger } from './weakpoints.js'

const writeTails = new Map()

function enqueueWrite(path, task) {
  const previous = writeTails.get(path) ?? Promise.resolve()
  const next = previous.then(task, task)
  writeTails.set(path, next.then(() => undefined, () => undefined))
  return next
}

async function writeJsonAtomic(path, value) {
  return enqueueWrite(path, async () => {
    const temporary = `${path}.${process.pid}.${process.hrtime.bigint()}.${Math.random().toString(16).slice(2)}.tmp`
    try {
      await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
      await rename(temporary, path)
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {})
      throw error
    }
  })
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback
    throw error
  }
}

export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export class DeepeduStore {
  constructor(root) {
    this.root = root
    this.indexPath = join(root, 'index.json')
    this.ledgerPath = join(root, 'weakpoints.json')
    this.prefsPath = join(root, 'preferences.json')
    this.papersDir = join(root, 'papers')
    this.jobsDir = join(root, 'jobs')
    this.queue = Promise.resolve()
    this.initialized = undefined
  }

  async init() {
    if (this.initialized === undefined) {
      this.initialized = (async () => {
        await mkdir(this.papersDir, { recursive: true })
        await mkdir(this.jobsDir, { recursive: true })
      })()
    }
    await this.initialized
  }

  async exclusive(task) {
    const run = this.queue.then(task, task)
    this.queue = run.then(() => undefined, () => undefined)
    return await run
  }

  paperDir(paperId) {
    return join(this.papersDir, paperId)
  }

  mockDir(paperId, mockId) {
    return join(this.paperDir(paperId), 'mocks', mockId)
  }

  async readIndex() {
    await this.init()
    const parsed = await readJson(this.indexPath, { papers: [] })
    return { papers: Array.isArray(parsed.papers) ? parsed.papers : [] }
  }

  async writeIndex(index) {
    await writeJsonAtomic(this.indexPath, index)
  }

  async listPapers() {
    const index = await this.readIndex()
    return [...index.papers].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }

  async upsertIndex(meta) {
    await this.exclusive(async () => {
      const index = await this.readIndex()
      const row = {
        id: meta.id,
        createdAt: meta.createdAt,
        title: meta.title,
        subject: meta.subject,
        grade: meta.grade,
        status: meta.status,
        accuracy: meta.accuracy ?? null,
        hasMock: meta.hasMock === true,
        coverage: meta.coverage ?? null,
        latestMockId: meta.latestMockId ?? null,
      }
      index.papers = [row, ...index.papers.filter((item) => item.id !== meta.id)]
      await this.writeIndex(index)
    })
  }

  async createPaper(meta, pages) {
    await this.init()
    const dir = this.paperDir(meta.id)
    await mkdir(join(dir, 'pages'), { recursive: true })
    await mkdir(join(dir, 'mocks'), { recursive: true })
    for (const page of pages) {
      const name = `${String(page.n).padStart(3, '0')}.${page.extension}`
      await writeFile(join(dir, 'pages', name), page.bytes)
      page.file = name
    }
    const stored = {
      ...meta,
      pages: pages.map((page) => ({ n: page.n, file: page.file, mediaType: page.mediaType })),
    }
    await writeJsonAtomic(join(dir, 'meta.json'), stored)
    await this.upsertIndex(stored)
    return stored
  }

  async getMeta(paperId) {
    const meta = await readJson(join(this.paperDir(paperId), 'meta.json'), null)
    if (meta === null) throw new DeepeduError(404, 'paper/not-found', '找不到这份试卷')
    return meta
  }

  async saveMeta(meta) {
    await writeJsonAtomic(join(this.paperDir(meta.id), 'meta.json'), meta)
    await this.upsertIndex(meta)
    return meta
  }

  async readPage(paperId, n) {
    const meta = await this.getMeta(paperId)
    const page = (meta.pages ?? []).find((item) => item.n === n)
    if (page === undefined) throw new DeepeduError(404, 'paper/not-found', '找不到这一页')
    const bytes = await readFile(join(this.paperDir(paperId), 'pages', page.file))
    return { bytes, mediaType: page.mediaType }
  }

  async readPageBytes(paperId) {
    const meta = await this.getMeta(paperId)
    const pages = []
    for (const page of meta.pages ?? []) {
      pages.push({
        n: page.n,
        mediaType: page.mediaType,
        bytes: await readFile(join(this.paperDir(paperId), 'pages', page.file)),
      })
    }
    return pages
  }

  async saveParse(paperId, parse) {
    await writeJsonAtomic(join(this.paperDir(paperId), 'parse.json'), parse)
  }

  async readParse(paperId) {
    return await readJson(join(this.paperDir(paperId), 'parse.json'), null)
  }

  async saveDiagnosis(paperId, diagnosis) {
    await writeJsonAtomic(join(this.paperDir(paperId), 'diagnosis.json'), diagnosis)
  }

  async readDiagnosis(paperId) {
    return await readJson(join(this.paperDir(paperId), 'diagnosis.json'), null)
  }

  async saveMock(paperId, mockId, paper, coverage) {
    const dir = this.mockDir(paperId, mockId)
    await mkdir(dir, { recursive: true })
    await writeJsonAtomic(join(dir, 'paper.json'), paper)
    await writeJsonAtomic(join(dir, 'coverage.json'), coverage)
  }

  async savePublicMock(paperId, mockId, publicPaper) {
    await writeJsonAtomic(join(this.mockDir(paperId, mockId), 'public.json'), publicPaper)
  }

  async readMock(paperId, mockId) {
    const paper = await readJson(join(this.mockDir(paperId, mockId), 'paper.json'), null)
    if (paper === null) throw new DeepeduError(404, 'mock/not-found', '找不到这套模拟卷')
    return paper
  }

  async readPublicMock(paperId, mockId) {
    return await readJson(join(this.mockDir(paperId, mockId), 'public.json'), null)
  }

  async readCoverage(paperId, mockId) {
    return await readJson(join(this.mockDir(paperId, mockId), 'coverage.json'), null)
  }

  async findMock(mockId) {
    await this.init()
    const papers = await readdir(this.papersDir).catch(() => [])
    for (const paperId of papers) {
      const paper = await readJson(join(this.mockDir(paperId, mockId), 'paper.json'), null)
      if (paper !== null) return { paperId, paper }
    }
    throw new DeepeduError(404, 'mock/not-found', '找不到这套模拟卷')
  }

  async readLedger() {
    await this.init()
    return await readJson(this.ledgerPath, emptyLedger())
  }

  async readPrefs() {
    await this.init()
    const prefs = await readJson(this.prefsPath, {})
    return prefs !== null && typeof prefs === 'object' ? prefs : {}
  }

  async savePrefs(prefs) {
    await this.init()
    await writeJsonAtomic(this.prefsPath, prefs)
    return prefs
  }

  async saveLedger(ledger) {
    await this.init()
    await writeJsonAtomic(this.ledgerPath, ledger)
  }

  async saveJob(job) {
    await this.init()
    await writeJsonAtomic(join(this.jobsDir, `${job.id}.json`), job)
  }

  async readJob(jobId) {
    const job = await readJson(join(this.jobsDir, `${jobId}.json`), null)
    if (job === null) throw new DeepeduError(404, 'job/not-found', '找不到这个任务')
    return job
  }

  async removePaper(paperId) {
    await this.getMeta(paperId)
    await rm(this.paperDir(paperId), { recursive: true, force: true })
    await this.exclusive(async () => {
      const index = await this.readIndex()
      index.papers = index.papers.filter((item) => item.id !== paperId)
      await this.writeIndex(index)
    })
  }

  async getPaperBundle(paperId) {
    const meta = await this.getMeta(paperId)
    return {
      meta,
      parse: await this.readParse(paperId),
      diagnosis: await this.readDiagnosis(paperId),
    }
  }
}
