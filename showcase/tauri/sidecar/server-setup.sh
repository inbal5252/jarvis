#!/bin/bash
# Jarvis's computer: run this once on the Ubuntu server (running it again is safe).
# Installs: Node 22, git, ffmpeg, Chromium and Tailscale.
set -u
export DEBIAN_FRONTEND=noninteractive
step() { echo; echo "== $1"; }
command -v apt-get >/dev/null || { echo "This script is for Ubuntu or Debian."; exit 1; }
step "Basics"
sudo apt-get update -y && sudo apt-get install -y ca-certificates curl git ffmpeg tar || exit 1
step "Node 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs || exit 1
fi
step "Chromium"
command -v chromium >/dev/null || command -v chromium-browser >/dev/null || sudo snap install chromium || sudo apt-get install -y chromium || echo "Chromium did not install. Jarvis works without it."
step "Tailscale"
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh || exit 1
mkdir -p "$HOME/jarvis/app" "$HOME/jarvis/jobs"
if ! tailscale status >/dev/null 2>&1; then
  echo "Open the link below and sign in with the SAME Tailscale account as your Mac:"
  sudo tailscale up --hostname=jarvis-server
fi
step "Done"
echo "Node $(node -v). Tailscale address: $(tailscale ip -4 2>/dev/null | head -1)"
