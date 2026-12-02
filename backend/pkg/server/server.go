// Package server 把 job store 与 inference client 暴露成 HTTP API。
package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gorilla/mux"
	khttp "github.com/go-kratos/kratos/v2/transport/http"

	"muscriptor-gui/backend/pkg/inference"
	"muscriptor-gui/backend/pkg/job"
)

const maxUploadBytes = 512 << 20 // 512MB 音频上限

// API 是 HTTP 处理器集合。
type API struct {
	jobs *job.Store
	inf  *inference.Client
}

func NewAPI(jobs *job.Store, inf *inference.Client) *API {
	return &API{jobs: jobs, inf: inf}
}

// Register 注册全部路由到 kratos http.Server。
// kratos 的 HandleFunc 不返回 *mux.Route，方法限制在 handler 内做。
func (a *API) Register(srv *khttp.Server) {
	srv.HandleFunc("/api/v1/health", only(a.handleHealth, "GET"))
	srv.HandleFunc("/api/v1/instruments", only(a.handleInstruments, "GET"))
	srv.HandleFunc("/api/v1/jobs", only(a.handleJobs, "GET", "POST"))
	srv.HandleFunc("/api/v1/jobs/{id}", only(a.handleJob, "GET"))
	srv.HandleFunc("/api/v1/jobs/{id}/events", only(a.handleJobEvents, "GET"))
	srv.HandleFunc("/api/v1/jobs/{id}/midi", only(a.handleJobMIDI, "GET"))
	srv.HandleFunc("/api/v1/jobs/{id}/export", only(a.handleJobExport, "POST"))
	srv.HandleFunc("/api/v1/jobs/{id}/sheets", only(a.handleJobSheets, "POST"))
}

// only 限制允许的 HTTP 方法（HEAD 随 GET 放行）。
func only(h http.HandlerFunc, methods ...string) http.HandlerFunc {
	allowed := map[string]bool{}
	for _, m := range methods {
		allowed[m] = true
	}
	return func(w http.ResponseWriter, r *http.Request) {
		if !allowed[r.Method] && !(r.Method == http.MethodHead && allowed[http.MethodGet]) {
			writeErr(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		h(w, r)
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

// ---------- health ----------

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	out := map[string]any{"status": "ok"}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	if h, err := a.inf.Health(ctx); err != nil {
		out["inference"] = map[string]any{"status": "unreachable", "error": err.Error()}
	} else {
		out["inference"] = h
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) handleInstruments(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	list, err := a.inf.Instruments(ctx)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"instruments": list})
}

// ---------- jobs ----------

func (a *API) handleJobs(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{"jobs": a.jobs.List()})
	case http.MethodPost:
		a.createJob(w, r)
	}
}

func (a *API) createJob(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(maxUploadBytes); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid multipart form: "+err.Error())
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "missing 'file' field")
		return
	}
	defer file.Close()
	audio, err := io.ReadAll(io.LimitReader(file, maxUploadBytes))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "failed to read audio: "+err.Error())
		return
	}

	opts := job.Options{
		Instruments: r.Form["instruments"],
		DetectTempo: r.FormValue("detect_tempo"),
		Model:       r.FormValue("model"),
	}
	name := header.Filename
	if name == "" {
		name = "audio"
	}
	j := a.jobs.Create(audio, name, opts)
	writeJSON(w, http.StatusAccepted, map[string]any{"job_id": j.ID, "status": j.Status})
}

func (a *API) handleJob(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	j, ok := a.jobs.Get(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "job not found")
		return
	}
	writeJSON(w, http.StatusOK, j)
}

// handleJobEvents 是任务事件的 SSE 流。订阅 store 并原样转发；
// 任务已结束时立即补发一次终态。
func (a *API) handleJobEvents(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	j, ok := a.jobs.Get(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "job not found")
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	writeSSE := func(ev job.Event) {
		b, err := json.Marshal(ev)
		if err != nil {
			return
		}
		fmt.Fprintf(w, "data: %s\n\n", b)
		flusher.Flush()
	}

	// 任务已终态：补发终态事件后收尾
	if j.Status == job.StatusDone || j.Status == job.StatusError {
		typ := "transcription_complete"
		if j.Status == job.StatusError {
			typ = "job_error"
		}
		writeSSE(job.Event{
			JobID: j.ID, Type: typ,
			Notes: j.Notes, BeatGrid: j.BeatGrid,
		})
		return
	}

	ch, cancel := a.jobs.Subscribe(id)
	defer cancel()

	// 一次性把当前进度推给新订阅者
	writeSSE(job.Event{
		JobID: id, Type: "progress",
		Completed: j.Progress.Completed, Total: j.Progress.Total,
	})

	keepalive := time.NewTicker(15 * time.Second)
	defer keepalive.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-keepalive.C:
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		case ev, open := <-ch:
			if !open {
				return
			}
			writeSSE(ev)
			if ev.Type == "transcription_complete" || ev.Type == "job_error" {
				return
			}
		}
	}
}

func (a *API) handleJobMIDI(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	b, ok := a.jobs.MIDI(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "no MIDI for this job yet")
		return
	}
	name := "result.mid"
	if j, ok := a.jobs.Get(id); ok {
		name = trimAudioExt(j.Filename) + ".mid"
	}
	w.Header().Set("Content-Type", "audio/midi")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", name))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(b)
}

func trimAudioExt(name string) string {
	for _, ext := range []string{".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".wma", ".webm"} {
		if strings.HasSuffix(strings.ToLower(name), ext) {
			return name[:len(name)-len(ext)]
		}
	}
	return name
}

// ---------- export / sheets ----------

type exportReq struct {
	Options inference.ExportSettings `json:"options"`
}

func (a *API) handleJobExport(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	j, ok := a.jobs.Get(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "job not found")
		return
	}
	if j.Status != job.StatusDone {
		writeErr(w, http.StatusConflict, "job not finished")
		return
	}
	var req exportReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()
	midi, err := a.inf.Export(ctx, j.Notes, j.BeatGrid, req.Options)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	a.jobs.SetMIDI(id, midi) // 记录最近一次导出
	name := trimAudioExt(j.Filename) + ".mid"
	w.Header().Set("Content-Type", "audio/midi")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", name))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(midi)
}

func (a *API) handleJobSheets(w http.ResponseWriter, r *http.Request) {
	id := mux.Vars(r)["id"]
	b, ok := a.jobs.MIDI(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "no MIDI for this job yet")
		return
	}
	quantized := r.FormValue("quantized") == "true" || r.URL.Query().Get("quantized") == "true"
	ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
	defer cancel()
	zip, err := a.inf.Sheets(ctx, b, quantized)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="sheets.zip"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(zip)
}

// CORSFilter 允许桌面端（Wails）跨源访问。
func CORSFilter(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Client-Id")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// NewServer 构建带 CORS、无请求超时（SSE 需要长连接）的 kratos HTTP 服务，
// 并注册全部路由。backend 与 Wails 桌面端共用。
func NewServer(addr string, api *API) *khttp.Server {
	// Timeout(0)：关掉 kratos 默认的 1 秒请求超时，SSE 与长推理需要长连接。
	srv := khttp.NewServer(
		khttp.Address(addr),
		khttp.Timeout(0),
		khttp.Filter(CORSFilter),
	)
	api.Register(srv)
	return srv
}
