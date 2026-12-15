#!/usr/bin/env bash
# Fail if a diff adds or changes an image over 200 KB outside public/.
#   scripts/check-image-size.sh              staged changes (git diff --cached)
#   scripts/check-image-size.sh BASE..HEAD   a commit range
set -euo pipefail

limit=$((200 * 1024))
if [ $# -eq 0 ]; then
  diff_args=(--cached)
  rev=""
else
  diff_args=("$1")
  rev="${1##*..}"
  rev="${rev:-HEAD}"
fi

fail=0
while IFS= read -r -d '' file; do
  case "$file" in public/*) continue ;; esac
  case "${file,,}" in *.png | *.jpg | *.jpeg | *.gif | *.webp) ;; *) continue ;; esac
  size=$(git cat-file -s "$rev:$file")
  if [ "$size" -gt "$limit" ]; then
    echo "FAIL $file is $size bytes (limit $limit outside public/)" >&2
    fail=1
  fi
done < <(git diff "${diff_args[@]}" --name-only --diff-filter=AM -z)

[ "$fail" -eq 0 ] && echo "PASS image size"
exit "$fail"
