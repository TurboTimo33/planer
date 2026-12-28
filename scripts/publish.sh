#!/usr/bin/env bash
# Veröffentlicht nur die App (ohne persönliche Notizen) in ein eigenes GitHub-Repository.
# Aufruf: scripts/publish.sh <github-benutzername>
# Der lokale Projektordner und sein Git-Verlauf bleiben unverändert.
set -euo pipefail
USER_NAME="$1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/.publish"
PRIVATE=(AUFTRAG.md ENTSCHEIDUNGEN.md .claude)

mkdir -p "$OUT"
cd "$OUT"
if [ ! -d .git ]; then
  git init -q -b main
  git config user.name "Planer"
  git config user.email "planer@users.noreply.github.com"
  git config core.autocrlf false
  git remote add origin "https://github.com/$USER_NAME/planer.git"
fi
# Alles außer .git leeren und den aktuellen Stand neu einspielen
find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
git -C "$ROOT" archive HEAD | tar -x -C "$OUT"
for p in "${PRIVATE[@]}"; do rm -rf "$OUT/$p"; done
# Verweise auf die privaten Dateien aus dem README entfernen
sed -i 's/ Auftrag: \[AUFTRAG.md\](AUFTRAG.md), Abstimmungen: \[ENTSCHEIDUNGEN.md\](ENTSCHEIDUNGEN.md)\.//' README.md

git add -A
if git diff --cached --quiet; then
  echo "Nichts Neues zu veröffentlichen."
else
  git commit -q -m "Veröffentlichung $(date +%Y-%m-%d)"
fi
git push -u origin main
