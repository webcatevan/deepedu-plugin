import { DeepeduError } from './errors.js'
import { newId } from './storage.js'

export class JobQueue {
  constructor(store) {
    this.store = store
    this.running = new Map()
    this.controllers = new Map()
    this.promises = new Map()
  }

  busyPaper(paperId) {
    for (const job of this.running.values()) {
      if (job.paperId === paperId) return job
    }
    return undefined
  }

  async start(kind, paperId, runner) {
    if (paperId && this.busyPaper(paperId) !== undefined) {
      throw new DeepeduError(409, 'job/busy', '这份试卷已有任务在进行，请等待完成或先取消')
    }
    const job = {
      id: newId('j'),
      paperId: paperId ?? null,
      kind,
      status: 'queued',
      stage: '排队中',
      done: 0,
      total: 1,
      error: null,
    }
    await this.store.saveJob(job)
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    this.running.set(job.id, job)
    const task = (async () => {
      job.status = 'running'
      await this.store.saveJob(job)
      try {
        const result = await runner({
          job,
          signal: controller.signal,
          progress: async (stage, done, total) => {
            job.stage = stage
            job.done = done
            job.total = total
            await this.store.saveJob(job)
          },
        })
        if (controller.signal.aborted) {
          job.status = 'cancelled'
          job.stage = '已取消'
        } else {
          job.status = 'succeeded'
          job.stage = '完成'
          job.result = result ?? null
        }
      } catch (error) {
        if (controller.signal.aborted || error?.code === 'job/cancelled') {
          job.status = 'cancelled'
          job.stage = '已取消'
          job.error = { code: 'job/cancelled', message: '任务已取消' }
        } else {
          job.status = 'failed'
          job.stage = '失败'
          job.error = {
            code: error?.code ?? 'internal',
            message: error instanceof Error ? error.message : String(error),
          }
        }
      } finally {
        await this.store.saveJob(job)
        this.running.delete(job.id)
        this.controllers.delete(job.id)
        this.promises.delete(job.id)
      }
    })()
    this.promises.set(job.id, task)
    return job
  }

  async get(jobId) {
    return await this.store.readJob(jobId)
  }

  async cancel(jobId) {
    const job = await this.store.readJob(jobId)
    const controller = this.controllers.get(jobId)
    if (controller !== undefined) controller.abort()
    if (job.status === 'queued' || job.status === 'running') {
      job.status = 'cancelled'
      job.stage = '已取消'
      await this.store.saveJob(job)
    }
    return job
  }

  async wait(jobId) {
    const pending = this.promises.get(jobId)
    if (pending !== undefined) await pending
    return await this.store.readJob(jobId)
  }
}
