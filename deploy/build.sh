#!/bin/bash
# Builds the images of one version: deploy/build.sh <version>
set -euo pipefail
cd "$(dirname "$0")/.."

build() { # <program> <Dockerfile>
  docker build --file "$2" --tag "z8x-$1:$version" .
}
version=${1:?Which version?}
build web apps/web/Dockerfile
build worker apps/worker/Dockerfile
build migrate packages/adapters/postgres/Dockerfile
build backup deploy/backup/Dockerfile
