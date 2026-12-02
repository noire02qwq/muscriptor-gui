// Package job 管理扒谱任务：队列、状态、结果与 SSE 订阅。
package job

import (
	"time"

	"muscriptor-gui/backend/pkg/inference"
)

// Status 是任务状态机：queued → running → done | error。
type Status string

const (
	StatusQueued  Status = "queued"
	StatusRunning Status = "running"
	StatusDone    Status = "done"
	StatusError   Status = "error"
)

// Note 直接复用推理服务的音符结构。
type Note = inference.Note

// BeatGrid 复用推理服务的节拍网格。
type BeatGrid = inference.Grid

// Result 是转写完成后的产物。
type Result struct {
	Notes    []Note    `json:"notes"`
	BeatGrid *BeatGrid `json:"beat_grid"`
}

// Progress 是流式转写进度。
type Progress struct {
	Completed int `json:"completed"`
	Total     int `json:"total"`
}

// Job 是一条扒谱任务。
type Job struct {
	ID         string     `json:"id"`
	Filename   string     `json:"filename"`
	Status     Status     `json:"status"`
	Progress   Progress   `json:"progress"`
	Notes      []Note     `json:"notes,omitempty"`
	BeatGrid   *BeatGrid  `json:"beat_grid,omitempty"`
	Error      string     `json:"error,omitempty"`
	Duration   float64    `json:"duration,omitempty"`
	Model      string     `json:"model,omitempty"`
	Device     string     `json:"device,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
	StartedAt  *time.Time `json:"started_at,omitempty"`
	FinishedAt *time.Time `json:"finished_at,omitempty"`
}

// Event 是推给前端 SSE 的事件（与推理服务事件同形，外加 job_id）。
type Event struct {
	JobID      string     `json:"job_id"`
	Type       string     `json:"type"`
	Pitch      int        `json:"pitch,omitempty"`
	StartTime  float64    `json:"start_time,omitempty"`
	Index      int        `json:"index,omitempty"`
	Instrument string     `json:"instrument,omitempty"`
	EndTime    float64    `json:"end_time,omitempty"`
	StartIndex int        `json:"start_event_index,omitempty"`
	Completed  int        `json:"completed,omitempty"`
	Total      int        `json:"total,omitempty"`
	Notes      []Note     `json:"notes,omitempty"`
	BeatGrid   *BeatGrid  `json:"beat_grid,omitempty"`
}

// Options 是提交任务时的转写选项。
type Options struct {
	Instruments []string `json:"instruments,omitempty"`
	DetectTempo string   `json:"detect_tempo,omitempty"`
	Model       string   `json:"model,omitempty"`
}
