#!/usr/bin/env bash
# Downloads a few test sentences from Google's public FLEURS set (CC BY 4.0) into
# eval/data. Each one has a recording and the same sentence in the other language.
# Usage: eval/prepare.sh [sentences per language, default 10]     Needs curl and ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
count=${1:-10}
mkdir -p data
for lang in ja_jp en_us; do
  # The archive is about 2 GB, but the list and the first recordings are at its start.
  url=https://storage.googleapis.com/xtreme_translations/FLEURS102/$lang.tar.gz
  (curl -sf -r 0-79999999 "$url" | tar xz -C data 2>/dev/null) || true
done
node prepare.js "$count"
