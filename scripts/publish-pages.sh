#!/bin/sh
# Публикует готовую папку .next-pages в ветку gh-pages. Рабочие файлы и основная ветка не меняются.
set -eu
cd "$(dirname "$0")/.."
# Сервер игр с друзьями. Он нужен только опубликованному сайту: тестовые сборки к нему не ходят.
FRIENDS_URL="${FRIENDS_URL:-wss://chess-friends.zsasqzsasq.workers.dev/}" npm run build:pages
index="$(mktemp -u)"
GIT_INDEX_FILE="$index" git --work-tree=.next-pages add -Af .
tree="$(GIT_INDEX_FILE="$index" git write-tree)"
rm -f "$index"
parent="$(git rev-parse -q --verify refs/heads/gh-pages || true)"
commit="$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "Сайт из $(git rev-parse --short HEAD)")"
git update-ref refs/heads/gh-pages "$commit"
git push origin gh-pages
