# 验证用 shim：alpine + 预编译后端二进制（不依赖 golang 基础镜像拉取）
FROM alpine:3.20
COPY _backend_linux /app/server
EXPOSE 8000
ENV BACKEND_PORT=8000
HEALTHCHECK --interval=10s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8000/api/v1/health || exit 1
ENTRYPOINT ["/app/server"]
