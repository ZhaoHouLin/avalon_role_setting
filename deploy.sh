#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")"

# Build static assets for the GitHub Pages project-site path.
NUXT_APP_BASE_URL=/avalon_role_setting/ npm run generate

# Publish only generated files; keep the application source branch untouched.
cd .output/public
git init --quiet
git checkout -b gh-pages
git add -A
git commit -m 'deploy static site'
git push --force https://github.com/ZhaoHouLin/avalon_role_setting.git HEAD:gh-pages
