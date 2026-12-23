#!/bin/sh
# Install a Blender runtime for regenerating Liar's Tide models.
# Order: official Linux build, apt, then the bpy Python package.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
VENV="$ROOT/.venv"
LINUX_DIR="$ROOT/.linux-blender"
BLENDER_VERSION="5.3.1"
LINUX_URL="https://download.blender.org/release/Blender5.3/blender-${BLENDER_VERSION}-linux-x64.tar.xz"

log() {
  printf '%s\n' "$*"
}

try_linux_build() {
  if [ "$(uname -s)" != "Linux" ]; then
    log "Official Linux build skipped: this machine is $(uname -s), not Linux."
    return 1
  fi
  mkdir -p "$LINUX_DIR"
  archive="$LINUX_DIR/blender-linux.tar.xz"
  if ! curl -fL --retry 3 -o "$archive" "$LINUX_URL"; then
    log "Official Linux build download failed: $LINUX_URL"
    return 1
  fi
  tar -xJf "$archive" -C "$LINUX_DIR"
  blender_bin=$(find "$LINUX_DIR" -type f -name blender | head -n 1)
  if [ -z "$blender_bin" ]; then
    log "Official Linux archive extracted, but no blender binary was found."
    return 1
  fi
  log "Using official Linux Blender at $blender_bin"
  "$blender_bin" --version
  return 0
}

try_apt() {
  if ! command -v apt-get >/dev/null 2>&1; then
    log "apt install skipped: apt-get is not available."
    return 1
  fi
  if apt-get install -y blender; then
    blender --version
    return 0
  fi
  log "apt-get install blender failed."
  return 1
}

try_bpy() {
  python_bin=""
  if command -v python3.13 >/dev/null 2>&1; then
    python_bin=$(command -v python3.13)
  elif [ -x /opt/homebrew/bin/python3.13 ]; then
    python_bin=/opt/homebrew/bin/python3.13
  elif command -v brew >/dev/null 2>&1; then
    brew install python@3.13
    python_bin=/opt/homebrew/bin/python3.13
  fi
  if [ -z "$python_bin" ]; then
    log "bpy install failed: Python 3.13 is required and was not found."
    return 1
  fi
  "$python_bin" -m venv "$VENV"
  "$VENV/bin/pip" install --upgrade pip
  "$VENV/bin/pip" install "bpy==${BLENDER_VERSION}"
  "$VENV/bin/python" -c "import bpy; print(bpy.app.version_string)"
  log "Using bpy ${BLENDER_VERSION} from $VENV"
  return 0
}

if try_linux_build; then
  exit 0
fi
if try_apt; then
  exit 0
fi
if try_bpy; then
  exit 0
fi

log "All Blender install methods failed."
exit 1
