// muscriptor-gui 后端入口：加载配置、启动 Kratos HTTP 服务。
package main

import (
	"flag"
	"os"
	"os/signal"
	"syscall"

	"github.com/go-kratos/kratos/v2"

	"muscriptor-gui/backend/pkg/conf"
	"muscriptor-gui/backend/pkg/inference"
	"muscriptor-gui/backend/pkg/job"
	"muscriptor-gui/backend/pkg/server"
)

func main() {
	cfgPath := flag.String("conf", "configs/config.yaml", "配置文件路径")
	flag.Parse()

	cfg, err := conf.Load(*cfgPath)
	if err != nil {
		panic(err)
	}

	inf := inference.NewClient(cfg.Inference.URL, cfg.Inference.Timeout)
	jobs := job.NewStore(inf, 1) // 推理服务单飞，一个 worker 足够
	defer jobs.Close()

	api := server.NewAPI(jobs, inf)
	srv := server.NewServer(cfg.Server.Addr, api)

	app := kratos.New(
		kratos.Name("muscriptor-backend"),
		kratos.Version("1.0.0"),
		kratos.Server(srv),
	)

	// SIGTERM 优雅退出（docker stop）
	go func() {
		ch := make(chan os.Signal, 1)
		signal.Notify(ch, syscall.SIGINT, syscall.SIGTERM)
		<-ch
		_ = app.Stop()
	}()

	if err := app.Run(); err != nil {
		panic(err)
	}
}
