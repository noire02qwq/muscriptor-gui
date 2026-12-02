# 验证用 shim：python 静态托管 + /api 反代（等价 nginx.conf 的职责）
FROM python:3.11-slim
COPY web/dist /usr/share/nginx/html
COPY scripts/verify/proxy.py /app/proxy.py
EXPOSE 80
ENV PORT=80 UPSTREAM=http://backend:8000
CMD ["python", "/app/proxy.py"]
