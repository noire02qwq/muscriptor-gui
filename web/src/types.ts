// 与 Go Kratos 后端共享的类型定义

export interface Note {
  instrument: string
  pitch: number
  start: number
  end: number
}

export interface BeatGrid {
  bpm: number
  beats_per_bar: number
  first_downbeat: number
  onset_delay: number
  beat_subdivision: number
  steady: boolean
  beats: number[] | null
}

export interface Progress {
  completed: number
  total: number
}

export type JobStatus = 'queued' | 'running' | 'done' | 'error'

export interface Job {
  id: string
  filename: string
  status: JobStatus
  progress: Progress
  notes?: Note[]
  beat_grid?: BeatGrid | null
  error?: string
  duration?: number
  created_at: string
  started_at?: string
  finished_at?: string
}

export interface JobEvent {
  job_id: string
  type: 'job_status' | 'progress' | 'start' | 'end' | 'transcription_complete' | 'job_error'
  pitch?: number
  start_time?: number
  index?: number
  instrument?: string
  end_time?: number
  start_event_index?: number
  completed?: number
  total?: number
  notes?: Note[]
  beat_grid?: BeatGrid | null
}

export interface ExportOptions {
  bpm?: number
  beats_per_bar?: number
  first_downbeat?: number
  tempo_map?: boolean
  beat_scale: 0.25 | 0.5 | 1 | 2 | 4
  quantize: boolean
  subdivision?: number
  strength: number
  fill_gaps: number
  trim_leading_bars: boolean
}

export const defaultExportOptions = (): ExportOptions => ({
  beat_scale: 1,
  quantize: false,
  strength: 1,
  fill_gaps: 0,
  trim_leading_bars: false,
})
