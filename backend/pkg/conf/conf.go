// Package conf 定义后端配置结构，从 yaml / 环境变量加载。
package conf

import (
	"os"
	"time"

	"gopkg.in/yaml.v3"
)

type Server struct {
	Addr string `yaml:"addr"`
}

type Inference struct {
	URL     string        `yaml:"url"`
	Timeout time.Duration `yaml:"timeout"`
}

type Job struct {
	Dir string `yaml:"dir"`
}

type Config struct {
	Server    Server    `yaml:"server"`
	Inference Inference `yaml:"inference"`
	Job       Job       `yaml:"job"`
}

// Load 读取 yaml 配置，并用环境变量覆盖关键字段
// （INFERENCE_URL / BACKEND_PORT / DATA_DIR），方便 docker-compose 注入。
func Load(path string) (*Config, error) {
	cfg := &Config{
		Server:    Server{Addr: ":8000"},
		Inference: Inference{URL: "http://127.0.0.1:8222", Timeout: time.Hour},
		Job:       Job{Dir: "./data"},
	}
	if path != "" {
		b, err := os.ReadFile(path)
		if err == nil {
			if err := yaml.Unmarshal(b, cfg); err != nil {
				return nil, err
			}
		}
	}
	if v := os.Getenv("INFERENCE_URL"); v != "" {
		cfg.Inference.URL = v
	}
	if v := os.Getenv("BACKEND_PORT"); v != "" {
		cfg.Server.Addr = ":" + v
	}
	if v := os.Getenv("DATA_DIR"); v != "" {
		cfg.Job.Dir = v
	}
	if cfg.Inference.Timeout <= 0 {
		cfg.Inference.Timeout = time.Hour
	}
	return cfg, nil
}
