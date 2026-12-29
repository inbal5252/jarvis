#!/bin/bash
# Bundles the sidekick brain into dist/ so the app ships one JS file instead of node_modules.
# Optional voice deps stay external (never loaded).
set -euo pipefail
cd "$(dirname "$0")"
# esbuild: $ESBUILD, then PATH, then the one `npm ci` installs here (a devDependency).
ES="${ESBUILD:-}"
if [ -z "$ES" ]; then
  ES="$(command -v esbuild || true)"
  [ -n "$ES" ] || { [ -x node_modules/.bin/esbuild ] && ES=node_modules/.bin/esbuild; } || true
fi
[ -x "$ES" ] || { echo "esbuild not found; set ESBUILD=/path/to/esbuild" >&2; exit 1; }
rm -rf dist && mkdir -p dist/node_modules
# web_fetch (GG Coder's) loads its page and PDF readers by dynamic import, which a bundler can't follow: they stay
# external and are copied below. linkedom is also bundled, because web_search imports it directly.
WEB_EXT=(--external:@mozilla/readability --external:turndown --external:turndown-plugin-gfm --external:unpdf)
# opusscript (the sound of phone line calls) asks for __dirname, which a module has under another name.
HERE=(--define:__dirname=import.meta.dirname --define:__filename=import.meta.filename)
"$ES" sidekick.mjs --bundle --platform=node --format=esm --target=node24 --outfile=dist/sidekick.mjs \
  --external:@huggingface/transformers --external:ogg-opus-decoder "${WEB_EXT[@]}" "${HERE[@]}" \
  --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" \
  --log-level=warning
# Each background agent runs in its own process (agents.mjs forks it from the same folder).
"$ES" agentrun.mjs --bundle --platform=node --format=esm --target=node24 --outfile=dist/agentrun.mjs \
  --external:@huggingface/transformers --external:ogg-opus-decoder "${WEB_EXT[@]}" "${HERE[@]}" \
  --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" \
  --log-level=warning
# The readers and their dependencies, laid out as npm installed them (a nested copy travels with its parent).
# One that's missing only costs web_fetch its Markdown: it falls back to plain text.
node - linkedom @mozilla/readability turndown turndown-plugin-gfm unpdf <<'EOF'
const fs = require('node:fs'), path = require('node:path');
const done = new Set();
function copy(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const src = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(src, 'package.json'))) {
      if (dir !== process.cwd() || done.has(name)) return; // nested ones travel with their parent
      done.add(name);
      fs.cpSync(src, path.join('dist/node_modules', name), { recursive: true, dereference: true });
      const pkg = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8'));
      for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) if (dep !== 'fsevents') copy(dep, src); // (only Playwright's test runner watches files)
      return;
    }
    if (dir === process.cwd()) return console.error(`bundle: ${name} isn't installed; web_fetch will read pages as plain text`);
  }
}
for (const name of process.argv.slice(2)) copy(name, process.cwd());
EOF
# The recorded beats (beats/make.mjs): the audio and its index, not the script.
mkdir -p dist/beats && cp beats/index.json beats/*.pcm dist/beats/
echo '{"type":"module"}' > dist/package.json
# Jarvis's computer: what is copied to his server, and the setup he runs there.
cp remote-bridge.mjs server-setup.sh dist/
# Obscura, the browser without a window (obscura.mjs). An extra: without it Jarvis uses Chrome.
bash fetch-obscura.sh dist/obscura || true
# The video editor: its sounds and letters, and ffmpeg (an extra: without it only the video editor is missing).
mkdir -p dist/video && cp -R video/sfx video/fonts dist/video/
bash fetch-ffmpeg.sh dist/ffmpeg || true

# Local Goal mode, Builder and Live Guide. Only the Mac needs Apple Vision and Foundation Models.
if [ "$(uname)" = Darwin ]; then
  swiftc -O -swift-version 5 photomesh.swift -o dist/jarvis-mesh
  if [ -n "${JARVIS_PREBUILT_LOCAL:-}" ]; then
    current_source=$(shasum -a 256 ondevice.swift | cut -d' ' -f1)
    expected_source=$(cat "$JARVIS_PREBUILT_LOCAL/ondevice.sha256")
    [ "$current_source" = "$expected_source" ] || { echo 'Cached local helper source does not match.' >&2; exit 1; }
    cp -p "$JARVIS_PREBUILT_LOCAL/jarvis-local" dist/jarvis-local
    echo 'Reused the previously built local helper for unchanged Swift source.'
  else
    swiftc -O -swift-version 5 ondevice.swift -o dist/jarvis-local
  fi
fi
# Optional, pre-verified Apple Silicon Blood Browser. No installer or updater.
if [ -f vendor/blood-browser ] && [ "$(shasum -a 256 vendor/blood-browser | cut -d' ' -f1)" = 99c524a7a932ea9b488ee0bec560ad8a389326d085e4774e954b72915f71bd84 ]; then
  cp -p vendor/blood-browser dist/blood-browser
fi
