FROM python:3.13-slim AS certificates

FROM node:24-bookworm-slim
COPY --from=certificates /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt

RUN sed -i -e 's/^Components: main$/Components: main contrib/' \
        -e 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get -o APT::Update::Error-Mode=any update \
    && apt-get install -y --no-install-recommends \
        lame \
        open-jtalk=1.11-3 \
        open-jtalk-mecab-naist-jdic=1.11-3 \
        hts-voice-nitech-jp-atr503-m001=1.05-7 \
    && rm -rf /var/lib/apt/lists/*
