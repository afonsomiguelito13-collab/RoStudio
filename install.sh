#!/usr/bin/env bash
set -Eeuo pipefail

REPO="afonsomiguelito13-collab/RoStudio"
BRANCH="main"
INSTALL_DIR="${HOME}/RoStudio"
TMP_DIR="$(mktemp -d)"
ARCHIVE="${TMP_DIR}/source.zip"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

fail() {
  printf 'Erro: %s\n' "$1" >&2
  exit 1
}

command -v curl >/dev/null 2>&1 || fail "curl é necessário para descarregar o RoStudio."
command -v unzip >/dev/null 2>&1 || {
  if command -v pkg >/dev/null 2>&1; then
    pkg install -y unzip
  elif command -v apt-get >/dev/null 2>&1; then
    if [ "$(id -u)" -eq 0 ]; then
      apt-get update
      apt-get install -y unzip
    elif command -v sudo >/dev/null 2>&1; then
      sudo apt-get update
      sudo apt-get install -y unzip
    else
      fail "Instala unzip com o gestor de pacotes do sistema e volta a executar."
    fi
  else
    fail "Não encontrei um gestor de pacotes suportado para instalar unzip."
  fi
}

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf 'Node.js não encontrado. A instalar...\n'
  if command -v pkg >/dev/null 2>&1; then
    pkg install -y nodejs-lts
  elif command -v apt-get >/dev/null 2>&1; then
    if [ "$(id -u)" -eq 0 ]; then
      apt-get update
      apt-get install -y nodejs npm
    elif command -v sudo >/dev/null 2>&1; then
      sudo apt-get update
      sudo apt-get install -y nodejs npm
    else
      fail "Instala Node.js 20 ou superior e npm, depois volta a executar."
    fi
  else
    fail "Sistema não suportado automaticamente. Instala Node.js 20+ e npm."
  fi
else
  printf 'Node.js já está instalado. A ignorar instalação.\n'
fi

command -v node >/dev/null 2>&1 || fail "A instalação do Node.js não ficou concluída."
command -v npm >/dev/null 2>&1 || fail "O npm não está disponível."
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
[ "$NODE_MAJOR" -ge 20 ] || fail "O RoStudio requer Node.js 20 ou superior. Versão detetada: $(node --version)."

printf 'A descarregar o código-fonte do RoStudio...\n'
curl -fL --retry 3 "https://codeload.github.com/${REPO}/zip/refs/heads/${BRANCH}" -o "$ARCHIVE"
unzip -q "$ARCHIVE" -d "$TMP_DIR"
SOURCE_DIR="${TMP_DIR}/RoStudio-${BRANCH}"
[ -d "$SOURCE_DIR" ] || fail "Não foi encontrada a pasta do código-fonte no ZIP."

mkdir -p "$INSTALL_DIR"
cp -a "$SOURCE_DIR/." "$INSTALL_DIR/"
[ -f "$INSTALL_DIR/package.json" ] || fail "O package.json não foi encontrado após a extração."

printf '\nRoStudio instalado em %s\n' "$INSTALL_DIR"
printf 'A iniciar o servidor local...\n'
cd "$INSTALL_DIR"
npm start
