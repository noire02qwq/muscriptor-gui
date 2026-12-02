// MuScriptor 扒谱台 — Wails 桌面应用。
//
// Go 侧内嵌两块：前端静态资源（frontend/dist）与 Kratos 后端（进程内 HTTP
// 服务，默认 127.0.0.1:17321）。推理服务是独立的 Python 微服务（docker 容器
// 或本地进程），地址通过环境变量 MUSCRIPTOR_INFERENCE_URL 配置。
package main

import (
	"context"
	"embed"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"

	"muscriptor-gui/backend/pkg/inference"
	"muscriptor-gui/backend/pkg/job"
	"muscriptor-gui/backend/pkg/server"
)

//go:embed all:frontend/dist
var assets embed.FS

const backendAddr = "127.0.0.1:17321"

// inferenceURL 推理服务地址：环境变量优先，默认本机 docker 映射端口。
func inferenceURL() string {
	if v := os.Getenv("MUSCRIPTOR_INFERENCE_URL"); v != "" {
		return v
	}
	return "http://127.0.0.1:8222"
}

// dataDir 任务数据目录：环境变量优先，默认落在用户数据目录。
func dataDir() string {
	if v := os.Getenv("MUSCRIPTOR_DATA_DIR"); v != "" {
		return v
	}
	base, err := os.UserConfigDir()
	if err != nil {
		base = "."
	}
	dir := filepath.Join(base, "muscriptor-gui")
	_ = os.MkdirAll(dir, 0o755)
	return dir
}

func main() {
	inf := inference.NewClient(inferenceURL(), time.Hour)
	jobs := job.NewStore(inf, 1)
	defer jobs.Close()

	api := server.NewAPI(jobs, inf)
	srv := server.NewServer(":"+backendPort(), api)

	go func() {
		log.Printf("[desktop] backend listening on %s → inference %s", backendAddr, inferenceURL())
		if err := srv.Start(context.Background()); err != nil {
			log.Printf("[desktop] backend error: %v", err)
		}
	}()

	app := NewApp(backendAddr)

	err := wails.Run(&options.App{
		Title:            "MuScriptor 扒谱台",
		Width:            1320,
		Height:           860,
		MinWidth:         1024,
		MinHeight:        680,
		BackgroundColour: &options.RGBA{R: 13, G: 17, B: 23, A: 255},
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		OnStartup: app.startup,
		Bind:       []interface{}{app},
	})
	if err != nil {
		fmt.Println("wails run error:", err)
	}
}

func backendPort() string {
	return "17321"
}
