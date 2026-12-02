import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, XStack, YStack } from 'tamagui'
import {
  createJob,
  downloadMidi,
  downloadSheets,
  exportMidi,
  fetchHealth,
  fetchInstruments,
  fetchJob,
  subscribeJob,
  type Health,
} from './api/client'
import { ControlPanel, type ControlValues } from './components/ControlPanel'
import { ExportDialog } from './components/ExportDialog'
import { PianoRoll } from './components/PianoRoll'
import { StatusBar } from './components/StatusBar'
import { palette } from './theme'
import type { BeatGrid, ExportOptions, JobEvent, JobStatus, Note, Progress } from './types'

export function App() {
  const [file, setFile] = useState<File | null>(null)
  const [instruments, setInstruments] = useState<string[]>([])
  const [controls, setControls] = useState<ControlValues>({
    instruments: [],
    detectTempo: 'best-effort',
  })
  const [health, setHealth] = useState<Health | null>(null)
  const [status, setStatus] = useState<JobStatus | 'idle'>('idle')
  const [progress, setProgress] = useState<Progress>({ completed: 0, total: 0 })
  const [notes, setNotes] = useState<Note[]>([])
  const [beatGrid, setBeatGrid] = useState<BeatGrid | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const unsubRef = useRef<(() => void) | null>(null)
  const timerRef = useRef<number | null>(null)
  const liveNotes = useRef<Map<number, Note>>(new Map())

  // 健康检查 + 乐器列表
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const [h, inst] = await Promise.all([fetchHealth(), fetchInstruments()])
        if (!alive) return
        setHealth(h)
        setInstruments(inst)
      } catch (e) {
        if (!alive) return
        setHealth({ status: 'unreachable', inference: { status: 'unreachable', error: String(e) } })
      }
    }
    load()
    const t = window.setInterval(load, 30_000)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [])

  // 计时器
  useEffect(() => {
    if (status === 'running') {
      const t0 = Date.now()
      timerRef.current = window.setInterval(() => setElapsed((Date.now() - t0) / 1000), 1000)
      return () => {
        if (timerRef.current) window.clearInterval(timerRef.current)
      }
    }
    return undefined
  }, [status])

  useEffect(() => () => unsubRef.current?.(), [])

  const handleEvent = useCallback((ev: JobEvent) => {
    switch (ev.type) {
      case 'progress':
        setProgress({ completed: ev.completed ?? 0, total: ev.total ?? 0 })
        break
      case 'start': {
        if (ev.index !== undefined && ev.pitch !== undefined && ev.start_time !== undefined) {
          liveNotes.current.set(ev.index, {
            instrument: ev.instrument ?? 'unknown',
            pitch: ev.pitch,
            start: ev.start_time,
            end: ev.start_time, // end 事件到达后更新
          })
          setNotes([...liveNotes.current.values()])
        }
        break
      }
      case 'end': {
        const idx = ev.start_event_index
        if (idx !== undefined && ev.end_time !== undefined) {
          const n = liveNotes.current.get(idx)
          if (n) {
            liveNotes.current.set(idx, { ...n, end: ev.end_time })
            setNotes([...liveNotes.current.values()])
          }
        }
        break
      }
      case 'transcription_complete': {
        if (ev.notes) {
          liveNotes.current.clear()
          setNotes(ev.notes)
        }
        setBeatGrid(ev.beat_grid ?? null)
        setStatus('done')
        break
      }
      case 'job_error':
        setStatus('error')
        setError('转写失败，请查看后端日志')
        break
    }
  }, [])

  const submit = useCallback(async () => {
    if (!file) return
    unsubRef.current?.()
    liveNotes.current.clear()
    setNotes([])
    setBeatGrid(null)
    setError(null)
    setProgress({ completed: 0, total: 0 })
    setElapsed(0)
    setStatus('running')
    try {
      const id = await createJob(file, controls)
      setJobId(id)
      unsubRef.current = subscribeJob(id, handleEvent)
      // 兜底：SSE 断了就轮询任务状态
      window.setTimeout(async () => {
        try {
          const j = await fetchJob(id)
          if (j.status === 'done' && j.notes) {
            liveNotes.current.clear()
            setNotes(j.notes)
            setBeatGrid(j.beat_grid ?? null)
            setStatus('done')
          } else if (j.status === 'error') {
            setStatus('error')
            setError(j.error ?? '转写失败')
          }
        } catch {
          /* 忽略 */
        }
      }, 15_000)
    } catch (e) {
      setStatus('error')
      setError(String(e instanceof Error ? e.message : e))
    }
  }, [file, controls, handleEvent])

  const onExport = useCallback(
    async (opts: ExportOptions) => {
      if (!jobId) return
      setExporting(true)
      try {
        await exportMidi(jobId, opts)
        setExportOpen(false)
      } catch (e) {
        setError(String(e instanceof Error ? e.message : e))
      } finally {
        setExporting(false)
      }
    },
    [jobId],
  )

  const inf = health?.inference
  const infOk = inf?.status === 'ok' || inf?.ready === true

  return (
    <YStack height="100vh" backgroundColor={palette.bg}>
      {/* 顶栏 */}
      <XStack
        height={52}
        backgroundColor={palette.panel}
        borderBottomWidth={1}
        borderBottomColor={palette.border}
        alignItems="center"
        paddingHorizontal="$4"
        gap="$3"
      >
        <Text fontSize={16} fontWeight="800" color={palette.ink} letterSpacing={0.4}>
          ♪ MuScriptor 扒谱台
        </Text>
        <XStack
          alignItems="center"
          gap="$2"
          backgroundColor={palette.panel2}
          paddingVertical={4}
          paddingHorizontal="$3"
          borderRadius={6}
        >
          <XStack
            width={8}
            height={8}
            borderRadius={4}
            backgroundColor={infOk ? palette.ok : palette.err}
          />
          <Text fontSize={11} color={palette.muted} fontFamily="monospace">
            {infOk
              ? `model=${inf?.model ?? '?'} · device=${inf?.device ?? '?'}`
              : `推理服务${inf?.error ? `：${inf.error.slice(0, 48)}` : ' 不可达'}`}
          </Text>
        </XStack>
        <XStack flex={1} />
        <Text fontSize={11} color={palette.faint} fontFamily="monospace">
          {file ? file.name : 'no file'}
        </Text>
      </XStack>

      <XStack flex={1} overflow="hidden">
        <ControlPanel
          file={file}
          instruments={instruments}
          values={controls}
          disabled={status === 'running' || status === 'queued'}
          onFile={(f) => {
            setFile(f)
            setStatus('idle')
            setError(null)
            setNotes([])
            liveNotes.current.clear()
          }}
          onChange={setControls}
          onSubmit={submit}
        />

        {/* 主画布 */}
        <YStack flex={1} padding="$4" gap="$3" overflow="hidden">
          <XStack alignItems="center" justifyContent="space-between">
            <Text fontSize={13} color={palette.muted} fontWeight="600" letterSpacing={0.6}>
              钢琴卷帘
            </Text>
            <Text fontSize={11} color={palette.faint} fontFamily="monospace">
              {beatGrid
                ? `BPM ${beatGrid.bpm.toFixed(1)} · ${beatGrid.beats_per_bar || 4} 拍/小节 · ${beatGrid.steady ? '恒速' : '变速'}`
                : notes.length > 0
                  ? `${notes.length} notes`
                  : ''}
            </Text>
          </XStack>
          <YStack flex={1} overflow="hidden">
            <PianoRoll notes={notes} beatGrid={beatGrid} height={480} />
          </YStack>
          {notes.length === 0 && status === 'idle' && (
            <Text fontSize={12} color={palette.faint} textAlign="center">
              导入音频后点击「开始扒谱」，音符会随转写进度实时出现在卷帘上
            </Text>
          )}
        </YStack>
      </XStack>

      <StatusBar
        status={status}
        progress={progress}
        error={error}
        noteCount={notes.length}
        duration={elapsed}
        onDownloadMidi={() => jobId && downloadMidi(jobId).catch((e) => setError(String(e)))}
        onExport={() => setExportOpen(true)}
        onSheets={(q) => jobId && downloadSheets(jobId, q).catch((e) => setError(String(e)))}
      />

      <ExportDialog
        open={exportOpen}
        busy={exporting}
        onClose={() => setExportOpen(false)}
        onSubmit={onExport}
      />
    </YStack>
  )
}
