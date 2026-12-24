# syntax=docker/dockerfile:1
# 翻唱服务的镜像。里面带有按 GPL-3.0 发布的 Seed-VC，因此镜像整体按 GPL-3.0 分发。
FROM python:3.12-slim

# 有 NVIDIA 显卡时改成 https://pypi.org/simple，换声就在显卡上算
ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu

LABEL org.opencontainers.image.licenses=GPL-3.0-only

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --index-url "$TORCH_INDEX" $(grep ^torch /tmp/requirements.txt) \
 && pip install --no-cache-dir -r /tmp/requirements.txt

# 只取推理要用的部分
ADD https://github.com/Plachtaa/seed-vc.git#51383efd921027683c89e5348211d93ff12ac2a8 /tmp/seed-vc
RUN mkdir -p /opt/seed-vc /weights && cd /tmp/seed-vc \
 && cp -r inference.py hf_utils.py LICENSE campplus_cn_common.bin modules configs /opt/seed-vc/ \
 && rm -rf /tmp/seed-vc /tmp/requirements.txt \
 && useradd --uid 10001 --no-create-home cover && chown cover /weights

COPY *.py /app/cover/
WORKDIR /app
USER cover
# 模型文件约 2.6 GB，第一次启动时下载到这里
VOLUME /weights
ENV HOME=/tmp PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8790/health', timeout=8)"]
CMD ["python", "-m", "cover"]
