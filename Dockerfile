FROM python:3.13-slim
RUN pip install --no-cache-dir "websockets>=14" && useradd -r olcu && mkdir /veri && chown olcu /veri
WORKDIR /uygulama
COPY core/relay.py core/relay.py
COPY web web
USER olcu
ENV DATA_DIR=/veri PORT=8765
EXPOSE 8765
CMD ["python", "core/relay.py"]
