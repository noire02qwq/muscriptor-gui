import type { ExportOptions, Job, JobEvent } from '../types'

// API 根地址解析优先级：
// 1. Wails 桌面：Go 绑定注入的进程内后端地址（同步调用才能取到；绑定是
//    Promise 风格时退回 2）
// 2. VITE_API_BASE（docker 构建为空 = 同源 /api；桌面构建 = 127.0.0.1:17321）
function apiBase(): string {
  const w = window as unknown as {
    go?: { main?: { App?: { GetApiBase?: () => unknown } } }
  }
  try {
    const fn = w.go?.main?.App?.GetApiBase
    if (typeof fn === 'function') {
      const v = fn()
      if (typeof v === 'string' && v) return v.replace(/\/$/, '')
    }
  } catch {
    /* Wails 运行时未就绪 */
  }
  return (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
}

export function apiUrl(path: string): string {
  return `${apiBase()}${path}`
}

async function jsonOrThrow<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    let msg = `${resp.status} ${resp.statusText}`
    try {
      const body = await resp.json()
      if (body?.error) msg = body.error
    } catch {
      /* 非 JSON 错误体 */
    }
    throw new Error(msg)
  }
  return resp.json() as Promise<T>
}

export interface Health {
  status: string
  inference?: {
    status?: string
    model?: string
    device?: string
    ready?: boolean
    error?: string
  }
}

export async function fetchHealth(): Promise<Health> {
  const resp = await fetch(apiUrl('/api/v1/health'))
  return jsonOrThrow<Health>(resp)
}

export async function fetchInstruments(): Promise<string[]> {
  const resp = await fetch(apiUrl('/api/v1/instruments'))
  const data = await jsonOrThrow<{ instruments: string[] }>(resp)
  return data.instruments
}

export interface CreateJobOptions {
  instruments: string[]
  detectTempo: 'best-effort' | 'true' | 'false'
}

export async function createJob(file: File, opts: CreateJobOptions): Promise<string> {
  const form = new FormData()
  form.append('file', file)
  for (const inst of opts.instruments) form.append('instruments', inst)
  if (opts.detectTempo) form.append('detect_tempo', opts.detectTempo)
  const resp = await fetch(apiUrl('/api/v1/jobs'), { method: 'POST', body: form })
  const data = await jsonOrThrow<{ job_id: string }>(resp)
  return data.job_id
}

export async function fetchJob(id: string): Promise<Job> {
  const resp = await fetch(apiUrl(`/api/v1/jobs/${id}`))
  return jsonOrThrow<Job>(resp)
}

export async function fetchJobs(): Promise<Job[]> {
  const resp = await fetch(apiUrl('/api/v1/jobs'))
  const data = await jsonOrThrow<{ jobs: Job[] }>(resp)
  return data.jobs
}

/** 订阅任务 SSE 事件流；返回取消函数。 */
export function subscribeJob(id: string, onEvent: (ev: JobEvent) => void): () => void {
  const es = new EventSource(apiUrl(`/api/v1/jobs/${id}/events`))
  es.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data) as JobEvent)
    } catch {
      /* 忽略坏事件 */
    }
  }
  return () => es.close()
}

/** 触发浏览器下载。 */
async function saveBlob(resp: Response, fallbackName: string) {
  if (!resp.ok) {
    let msg = `${resp.status} ${resp.statusText}`
    try {
      const body = await resp.json()
      if (body?.error) msg = body.error
    } catch {
      /* 非 JSON */
    }
    throw new Error(msg)
  }
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export async function downloadMidi(id: string): Promise<void> {
  const resp = await fetch(apiUrl(`/api/v1/jobs/${id}/midi`))
  await saveBlob(resp, 'transcription.mid')
}

export async function exportMidi(id: string, options: ExportOptions): Promise<void> {
  const resp = await fetch(apiUrl(`/api/v1/jobs/${id}/export`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ options }),
  })
  await saveBlob(resp, 'transcription.mid')
}

export async function downloadSheets(id: string, quantized: boolean): Promise<void> {
  const resp = await fetch(apiUrl(`/api/v1/jobs/${id}/sheets?quantized=${quantized}`), {
    method: 'POST',
  })
  await saveBlob(resp, 'sheets.zip')
}
