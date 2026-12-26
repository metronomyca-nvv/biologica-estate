#!/bin/bash
# yc storage s3 cp сам подставляет Content-Type и для .css и .svg ставит text/plain.
# Браузер такой стиль не применяет. Тип задаём по расширению на каждый файл.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
bucket=${YC_BUCKET:-biologika-site}
print_only=0
if [ "${1:-}" = "--print" ]; then
  print_only=1
fi

content_type() {
  case "$1" in
    *.css) printf '%s\n' 'text/css; charset=utf-8' ;;
    *.js|*.mjs) printf '%s\n' 'application/javascript; charset=utf-8' ;;
    *.html|*.htm) printf '%s\n' 'text/html; charset=utf-8' ;;
    *.svg) printf '%s\n' 'image/svg+xml' ;;
    *.jpg|*.jpeg) printf '%s\n' 'image/jpeg' ;;
    *.png) printf '%s\n' 'image/png' ;;
    *.webp) printf '%s\n' 'image/webp' ;;
    *.gif) printf '%s\n' 'image/gif' ;;
    *.ico) printf '%s\n' 'image/x-icon' ;;
    *.json) printf '%s\n' 'application/json; charset=utf-8' ;;
    *.pdf) printf '%s\n' 'application/pdf' ;;
    *.mp3) printf '%s\n' 'audio/mpeg' ;;
    *.mp4) printf '%s\n' 'video/mp4' ;;
    *.webm) printf '%s\n' 'video/webm' ;;
    *.woff2) printf '%s\n' 'font/woff2' ;;
    *.woff) printf '%s\n' 'font/woff' ;;
    *.ttf) printf '%s\n' 'font/ttf' ;;
    *.txt) printf '%s\n' 'text/plain; charset=utf-8' ;;
    *.xml) printf '%s\n' 'application/xml; charset=utf-8' ;;
    *) printf '%s\n' '' ;;
  esac
}

cache_control() {
  case "$1" in
    text/html*|text/css*|text/plain*|application/javascript*|application/json*|application/xml*)
      printf '%s\n' 'public, max-age=60' ;;
    *)
      printf '%s\n' 'public, max-age=86400' ;;
  esac
}

fail=0
while IFS= read -r -d '' file; do
  rel=${file#./}
  ctype=$(content_type "$rel")
  if [ -z "$ctype" ]; then
    echo "Нет Content-Type для $rel" >&2
    fail=1
    continue
  fi
  cache=$(cache_control "$ctype")
  if [ "$print_only" = 1 ]; then
    printf '%s\t%s\t%s\n' "$rel" "$ctype" "$cache"
    continue
  fi
  yc storage s3 cp "$file" "s3://${bucket}/${rel}" \
    --content-type "$ctype" \
    --cache-control "$cache"
done < <(find . -type f \
  -not -path './.git/*' \
  -not -path './.github/*' \
  -not -path './scripts/*' \
  -not -path './dist/*' \
  -not -path './seo/*' \
  -not -name '.nojekyll' \
  -not -name '.gitignore' \
  -not -name '*.md' \
  -print0)

if [ "$fail" != 0 ]; then
  exit 1
fi
