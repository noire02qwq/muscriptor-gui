# 验证用 shim：python + mock 推理（不拉 torch / muscriptor）
FROM python:3.11-slim
COPY scripts/mock_inference.py /app/mock_inference.py
EXPOSE 8222
ENV INFERENCE_PORT=8222
CMD ["python", "/app/mock_inference.py", "8222"]
