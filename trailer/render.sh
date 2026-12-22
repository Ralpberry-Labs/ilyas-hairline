#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p public/clips
node capture.cjs public
for name in intro buzz copper curls punk squish outro; do
  ffmpeg -y -nostdin -loglevel error -framerate 24 -i "public/frames/$name/%04d.jpg" \
    -an -vf 'crop=628:752:128:0' -c:v libx264 -crf 16 -pix_fmt yuv420p "public/clips/$name.mp4"
done
python3 score.py
npx remotion render src/index.ts IlyasHairline ../public/launch.mp4 --crf=21 --pixel-format=yuv420p
