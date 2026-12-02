package main

import (
	"context"
	"os"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// App 是暴露给前端的 Wails 绑定对象。
type App struct {
	ctx    context.Context
	apiURL string
}

func NewApp(backendAddr string) *App {
	return &App{apiURL: "http://" + backendAddr}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// GetApiBase 返回内嵌后端的 API 根地址，前端据此发请求。
func (a *App) GetApiBase() string {
	return a.apiURL
}

// GetInferenceURL 返回当前配置的推理服务地址。
func (a *App) GetInferenceURL() string {
	return inferenceURL()
}

// PickAudioFile 打开系统文件选择对话框，返回选中的音频路径（"" = 取消）。
func (a *App) PickAudioFile() string {
	res, err := wailsruntime.OpenFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title: "选择音频文件",
		Filters: []wailsruntime.FileFilter{
			{DisplayName: "音频文件", Pattern: "*.wav;*.mp3;*.flac;*.ogg;*.m4a;*.aac"},
		},
	})
	if err != nil {
		return ""
	}
	return res
}

// ReadAudioFile 读取本地音频文件并返回字节内容（供前端构造上传 File）。
func (a *App) ReadAudioFile(path string) ([]byte, error) {
	return os.ReadFile(path)
}

// PickSavePath 打开保存对话框，返回目标路径（"" = 取消）。
func (a *App) PickSavePath(defaultName string) string {
	res, err := wailsruntime.SaveFileDialog(a.ctx, wailsruntime.SaveDialogOptions{
		Title:           "保存文件",
		DefaultFilename: defaultName,
	})
	if err != nil {
		return ""
	}
	return res
}

// SaveBytes 把字节内容写入指定路径。
func (a *App) SaveBytes(path string, data []byte) error {
	return os.WriteFile(path, data, 0o644)
}
