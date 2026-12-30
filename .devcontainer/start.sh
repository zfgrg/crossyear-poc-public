#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/../colyseus-poc"
npm install --include=dev
npm run build
pkill -f "node server.mjs" || true
setsid nohup node server.mjs > /tmp/crossyear-server.log 2>&1 < /dev/null &
sleep 2
curl -sf http://127.0.0.1:2570/api/health > /tmp/crossyear-health.txt || true
