#!/bin/bash
# После выкладки и сброса кэша CDN тип на живом сайте должен совпасть.
# Иначе шаг красный: стили с text/plain браузер не применяет.
set -euo pipefail

origin=${SITE_ORIGIN:-https://biologica.estate}

check() {
  url=$1
  expect_code=$2
  expect_type=$3
  attempt=1
  while [ "$attempt" -le 15 ]; do
    headers=$(curl -sI --max-time 25 "$url" || true)
    code=$(printf '%s\n' "$headers" | awk 'BEGIN{c=""} /^HTTP/{c=$2} END{print c}')
    ctype=$(printf '%s\n' "$headers" | awk 'BEGIN{IGNORECASE=1} $1=="content-type:"{sub(/\r/,""); $1=""; sub(/^ /,""); print; exit}')
    case "$ctype" in
      "$expect_type"*) ok_type=1 ;;
      *) ok_type=0 ;;
    esac
    if [ "$code" = "$expect_code" ] && [ "$ok_type" = 1 ]; then
      echo "OK $code $ctype  $url"
      return 0
    fi
    echo "ещё не то (попытка $attempt): $url код=$code тип=$ctype, ждали $expect_code $expect_type"
    attempt=$((attempt + 1))
    sleep 10
  done
  echo "Проверка не прошла: $url" >&2
  printf '%s\n' "$headers" >&2
  return 1
}

check "$origin/site.css" 200 "text/css"
check "$origin/" 200 "text/html"
check "$origin/obekty/moya-legenda" 200 "text/html"
check "$origin/chat.html" 200 "text/html"
check "$origin/media/bionik.png" 200 "image/png"
check "$origin/media/kmv-wide.jpg" 200 "image/jpeg"
check "$origin/reviews/elena-breus.jpg" 200 "image/jpeg"
check "$origin/brand/biologika-logo-g2-footer.svg" 200 "image/svg+xml"
check "$origin/media/moya-legenda.jpg" 200 "image/jpeg"
