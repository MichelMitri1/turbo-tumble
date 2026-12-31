#!/bin/bash
cd "$(dirname "$0")/../.."; npx esbuild tools/bloodwork/try-stiff.ts --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:three --outdir=tools/bloodwork/.run --out-extension:.js=.mjs --log-level=error && node tools/bloodwork/.run/try-stiff.mjs
