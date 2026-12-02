// Package inference 封装对 Python 推理服务的 HTTP 调用。
package inference

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strings"
	"time"
)

// Event 是推理服务 /transcribe SSE 流中的一条事件。
// 同官方 muscriptor serve 的事件格式。
type Event struct {
	Type       string   `json:"type"` // start | end | progress | transcription_complete
	Pitch      int      `json:"pitch,omitempty"`
	StartTime  float64  `json:"start_time,omitempty"`
	Index      int      `json:"index,omitempty"`
	Instrument string   `json:"instrument,omitempty"`
	EndTime    float64  `json:"end_time,omitempty"`
	StartIndex int      `json:"start_event_index,omitempty"`
	Completed  int      `json:"completed,omitempty"`
	Total      int      `json:"total,omitempty"`
	Data       string   `json:"data,omitempty"` // transcription_complete: base64 MIDI
	BeatGrid   *Grid    `json:"beat_grid,omitempty"`
}

// Grid 是检测到的节拍网格。
type Grid struct {
	BPM             float64   `json:"bpm"`
	BeatsPerBar     int       `json:"beats_per_bar"`
	FirstDownbeat   float64   `json:"first_downbeat"`
	OnsetDelay      float64   `json:"onset_delay"`
	BeatSubdivision int       `json:"beat_subdivision"`
	Steady          bool      `json:"steady"`
	Beats           []float64 `json:"beats"`
}

// Note 是一条完整音符（start/end 事件配对后的结果）。
type Note struct {
	Instrument string  `json:"instrument"`
	Pitch      int     `json:"pitch"`
	Start      float64 `json:"start"`
	End        float64 `json:"end"`
}

// ExportSettings 对应推理服务 /export 的 options 字段。
type ExportSettings struct {
	BPM             *float64 `json:"bpm,omitempty"`
	BeatsPerBar     *int     `json:"beats_per_bar,omitempty"`
	FirstDownbeat   *float64 `json:"first_downbeat,omitempty"`
	TempoMap        *bool    `json:"tempo_map,omitempty"`
	BeatScale       float64  `json:"beat_scale"`
	Quantize        bool     `json:"quantize"`
	Subdivision     *int     `json:"subdivision,omitempty"`
	Strength        float64  `json:"strength"`
	FillGaps        float64  `json:"fill_gaps"`
	TrimLeadingBars bool     `json:"trim_leading_bars"`
}

// Client 是推理服务的 HTTP 客户端。
type Client struct {
	base string
	http *http.Client
}

func NewClient(base string, timeout time.Duration) *Client {
	return &Client{
		base: strings.TrimRight(base, "/"),
		http: &http.Client{Timeout: timeout},
	}
}

func (c *Client) Health(ctx context.Context) (map[string]any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+"/health", nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("inference /health: %s: %s", resp.Status, b)
	}
	var out map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return out, nil
}

func (c *Client) Instruments(ctx context.Context) ([]string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+"/instruments", nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("inference /instruments: %s: %s", resp.Status, b)
	}
	var out struct {
		Instruments []string `json:"instruments"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return out.Instruments, nil
}

// TranscribeOptions 是音频转写请求的可选项。
type TranscribeOptions struct {
	Instruments  []string `json:"instruments,omitempty"`
	DetectTempo  string   `json:"detect_tempo,omitempty"` // true | false | best-effort
	ClientID     string   `json:"-"`
}

// buildMultipart 组装 multipart/form-data 请求体（file 字段 + 选项字段）。
func buildMultipart(buf *bytes.Buffer, w *multipart.Writer, filename string, audio []byte, opts TranscribeOptions) error {
	h := make(textproto.MIMEHeader)
	h.Set("Content-Disposition",
		fmt.Sprintf(`form-data; name="file"; filename=%q`, filename))
	h.Set("Content-Type", "application/octet-stream")
	part, err := w.CreatePart(h)
	if err != nil {
		return err
	}
	if _, err := part.Write(audio); err != nil {
		return err
	}
	for _, inst := range opts.Instruments {
		if err := w.WriteField("instruments", inst); err != nil {
			return err
		}
	}
	if opts.DetectTempo != "" {
		if err := w.WriteField("detect_tempo", opts.DetectTempo); err != nil {
			return err
		}
	}
	return w.Close()
}

// TranscribeStream 调用 /transcribe，把 SSE 事件逐条回调给 onEvent。
// 返回 transcription_complete 事件（含 MIDI 与节拍网格）。
func (c *Client) TranscribeStream(ctx context.Context, audio []byte, filename string, opts TranscribeOptions, onEvent func(Event)) (*Event, error) {
	buf := &bytes.Buffer{}
	w := multipart.NewWriter(buf)
	if err := buildMultipart(buf, w, filename, audio, opts); err != nil {
		return nil, err
	}

	// SSE 长连接：不能用带 Timeout 的 http.Client 超时整个响应体
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/transcribe", buf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set("Accept", "text/event-stream")
	if opts.ClientID != "" {
		req.Header.Set("X-Client-Id", opts.ClientID)
	}

	streamClient := &http.Client{Timeout: 0} // 无总超时，由 ctx 控制
	resp, err := streamClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("inference /transcribe: %s: %s", resp.Status, b)
	}

	var complete *Event
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 16*1024*1024) // MIDI base64 可能很大
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if payload == "" {
			continue
		}
		var ev Event
		if err := json.Unmarshal([]byte(payload), &ev); err != nil {
			continue
		}
		if ev.Type == "transcription_complete" {
			complete = &ev
		}
		if onEvent != nil {
			onEvent(ev)
		}
	}
	if err := scanner.Err(); err != nil {
		return complete, err
	}
	if complete == nil {
		return nil, fmt.Errorf("inference stream ended without transcription_complete")
	}
	return complete, nil
}

// TranscribeMidi 阻塞式转写，直接返回 .mid 字节。
func (c *Client) TranscribeMidi(ctx context.Context, audio []byte, filename string, opts TranscribeOptions) ([]byte, error) {
	buf := &bytes.Buffer{}
	w := multipart.NewWriter(buf)
	if err := buildMultipart(buf, w, filename, audio, opts); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/transcribe/midi", buf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("inference /transcribe/midi: %s: %s", resp.Status, b)
	}
	return io.ReadAll(resp.Body)
}

// Export 把音符 + 节拍网格 + 导出选项写成 MIDI。
func (c *Client) Export(ctx context.Context, notes []Note, grid *Grid, opts ExportSettings) ([]byte, error) {
	if opts.BeatScale == 0 {
		opts.BeatScale = 1
	}
	if opts.Strength == 0 {
		opts.Strength = 1
	}
	payload := map[string]any{"notes": notes, "options": opts}
	if grid != nil {
		payload["beat_grid"] = grid
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/export", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("inference /export: %s: %s", resp.Status, b)
	}
	return io.ReadAll(resp.Body)
}

// Sheets 把 MIDI 刻印成乐谱 zip（需要推理容器内安装 MuseScore 4+）。
func (c *Client) Sheets(ctx context.Context, midi []byte, quantized bool) ([]byte, error) {
	buf := &bytes.Buffer{}
	w := multipart.NewWriter(buf)
	h := make(textproto.MIMEHeader)
	h.Set("Content-Disposition", `form-data; name="midi"; filename="score.mid"`)
	h.Set("Content-Type", "audio/midi")
	part, err := w.CreatePart(h)
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(midi); err != nil {
		return nil, err
	}
	if err := w.WriteField("quantized", fmt.Sprintf("%t", quantized)); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/sheets", buf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("inference /sheets: %s: %s", resp.Status, b)
	}
	return io.ReadAll(resp.Body)
}
