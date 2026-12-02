package job

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"log"
	"sort"
	"sync"
	"time"

	"muscriptor-gui/backend/pkg/inference"
)

// Store 管理任务生命周期：入队、单 worker 执行、结果缓存与 SSE 订阅。
type Store struct {
	mu     sync.RWMutex
	jobs   map[string]*Job
	midis  map[string][]byte
	subs   map[string]map[chan Event]struct{}
	queue  chan *jobWithAudio
	inf    *inference.Client
	stop   chan struct{}
	doneWG sync.WaitGroup
}

type jobWithAudio struct {
	job   *Job
	audio []byte
	opts  Options
}

func NewStore(inf *inference.Client, workers int) *Store {
	if workers < 1 {
		workers = 1
	}
	s := &Store{
		jobs:  make(map[string]*Job),
		midis: make(map[string][]byte),
		subs:  make(map[string]map[chan Event]struct{}),
		queue: make(chan *jobWithAudio, 64),
		inf:   inf,
		stop:  make(chan struct{}),
	}
	for i := 0; i < workers; i++ {
		s.doneWG.Add(1)
		go s.worker()
	}
	return s
}

// Close 停止 worker。
func (s *Store) Close() {
	close(s.stop)
	s.doneWG.Wait()
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Create 创建任务并入队，返回任务 ID。
func (s *Store) Create(audio []byte, filename string, opts Options) *Job {
	j := &Job{
		ID:        newID(),
		Filename:  filename,
		Status:    StatusQueued,
		CreatedAt: time.Now(),
	}
	s.mu.Lock()
	s.jobs[j.ID] = j
	s.mu.Unlock()

	wrapped := &jobWithAudio{job: j, audio: audio, opts: opts}
	select {
	case s.queue <- wrapped:
	default:
		s.set(j.ID, func(r *Job) {
			r.Status = StatusError
			r.Error = "job queue is full"
		})
	}
	return j
}

// Get 返回任务快照。
func (s *Store) Get(id string) (*Job, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	j, ok := s.jobs[id]
	if !ok {
		return nil, false
	}
	cp := *j
	return &cp, true
}

// List 返回全部任务（最新在前）。
func (s *Store) List() []*Job {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]*Job, 0, len(s.jobs))
	for _, j := range s.jobs {
		cp := *j
		out = append(out, &cp)
	}
	sort.Slice(out, func(i, k int) bool {
		return out[i].CreatedAt.After(out[k].CreatedAt)
	})
	return out
}

// MIDI 返回任务的 .mid 字节。
func (s *Store) MIDI(id string) ([]byte, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	b, ok := s.midis[id]
	return b, ok
}

// SetMIDI 覆盖任务的 .mid（导出/再量化后调用）。
func (s *Store) SetMIDI(id string, b []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.midis[id] = b
}

// Subscribe 订阅任务事件流；返回事件通道和取消函数。
func (s *Store) Subscribe(id string) (<-chan Event, func()) {
	ch := make(chan Event, 256)
	s.mu.Lock()
	if s.subs[id] == nil {
		s.subs[id] = make(map[chan Event]struct{})
	}
	s.subs[id][ch] = struct{}{}
	s.mu.Unlock()

	cancel := func() {
		s.mu.Lock()
		delete(s.subs[id], ch)
		if len(s.subs[id]) == 0 {
			delete(s.subs, id)
		}
		s.mu.Unlock()
	}
	return ch, cancel
}

func (s *Store) broadcast(ev Event) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for ch := range s.subs[ev.JobID] {
		select {
		case ch <- ev:
		default: // 慢消费者丢事件，不阻塞 worker
		}
	}
}

func (s *Store) worker() {
	defer s.doneWG.Done()
	for {
		select {
		case <-s.stop:
			return
		case w := <-s.queue:
			s.run(w)
		}
	}
}

func (s *Store) run(w *jobWithAudio) {
	j := w.job
	s.set(j.ID, func(r *Job) {
		now := time.Now()
		r.StartedAt = &now
		r.Status = StatusRunning
	})
	s.broadcast(Event{JobID: j.ID, Type: "job_status"})

	var (
		total  int
		starts = make(map[int]inference.Event)
		ends   = make(map[int]float64)
	)

	opts := inference.TranscribeOptions{
		Instruments: w.opts.Instruments,
		DetectTempo: w.opts.DetectTempo,
		ClientID:    j.ID,
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	defer cancel()

	complete, err := s.inf.TranscribeStream(ctx, w.audio, j.Filename, opts, func(ev inference.Event) {
		switch ev.Type {
		case "progress":
			if ev.Total > 0 {
				total = ev.Total
			}
			s.set(j.ID, func(r *Job) {
				r.Progress = Progress{Completed: ev.Completed, Total: total}
			})
			s.broadcast(Event{
				JobID: j.ID, Type: "progress",
				Completed: ev.Completed, Total: total,
			})
		case "start":
			starts[ev.Index] = ev
			s.broadcast(Event{
				JobID: j.ID, Type: "start",
				Pitch: ev.Pitch, StartTime: ev.StartTime,
				Index: ev.Index, Instrument: ev.Instrument,
			})
		case "end":
			ends[ev.StartIndex] = ev.EndTime
			s.broadcast(Event{
				JobID: j.ID, Type: "end",
				EndTime: ev.EndTime, StartIndex: ev.StartIndex,
			})
		}
	})
	if err != nil {
		log.Printf("[job] %s failed: %v", j.ID, err)
		s.set(j.ID, func(r *Job) {
			now := time.Now()
			r.Status = StatusError
			r.Error = err.Error()
			r.FinishedAt = &now
		})
		s.broadcast(Event{JobID: j.ID, Type: "job_error"})
		return
	}

	notes := pairNotes(starts, ends)
	midi, err := base64.StdEncoding.DecodeString(complete.Data)
	if err != nil {
		s.set(j.ID, func(r *Job) {
			now := time.Now()
			r.Status = StatusError
			r.Error = "failed to decode midi from inference result"
			r.FinishedAt = &now
		})
		s.broadcast(Event{JobID: j.ID, Type: "job_error"})
		return
	}

	s.mu.Lock()
	s.midis[j.ID] = midi
	s.mu.Unlock()

	s.set(j.ID, func(r *Job) {
		now := time.Now()
		r.Status = StatusDone
		r.Notes = notes
		r.BeatGrid = complete.BeatGrid
		r.FinishedAt = &now
		if r.StartedAt != nil {
			r.Duration = now.Sub(*r.StartedAt).Seconds()
		}
	})
	s.broadcast(Event{
		JobID: j.ID, Type: "transcription_complete",
		Notes:    notes,
		BeatGrid: complete.BeatGrid,
	})
}

func (s *Store) set(id string, fn func(*Job)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if j, ok := s.jobs[id]; ok {
		fn(j)
	}
}

// pairNotes 把 start 事件与 end 事件配对成完整音符。
func pairNotes(starts map[int]inference.Event, ends map[int]float64) []Note {
	out := make([]Note, 0, len(starts))
	for idx, st := range starts {
		end, ok := ends[idx]
		if !ok {
			continue
		}
		out = append(out, Note{
			Instrument: st.Instrument,
			Pitch:      st.Pitch,
			Start:      st.StartTime,
			End:        end,
		})
	}
	sort.Slice(out, func(i, k int) bool {
		if out[i].Start == out[k].Start {
			return out[i].Pitch < out[k].Pitch
		}
		return out[i].Start < out[k].Start
	})
	return out
}
