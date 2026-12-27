#!/usr/bin/env bash
# One-off: Muriel -> Phosphor. Rerun on a fresh Muriel checkout to port its later changes.
set -e
files=$(git ls-files | grep -vE '^(LICENSE|docs/|vendor/|package-lock.json|tools/rename-)|\.(png|jpg|webp|jar|ico|ttf|woff2?)$')
sed -i -E \
 -e 's#cloverscripts\.github\.io/riff-muriel#mckenyu7777.github.io/phosphor#g' \
 -e 's#cloverscripts/riff-muriel#McKenyu7777/phosphor#g' \
 -e 's#io\.github\.cloverscripts\.muriel#io.github.mckenyu7777.phosphor#g' \
 -e 's#riff-muriel#phosphor#g' -e 's#cloverscripts#McKenyu7777#g' \
 -e 's/MURIEL/PHOSPHOR/g' -e 's/Muriel/Phosphor/g' -e 's/muriel/phosphor/g' $files
sed -i -E '1,20s/"name": "muriel"/"name": "phosphor"/; s/"muriel": "cli.js"/"phosphor": "cli.js"/' package-lock.json
