#!/usr/bin/env bash
# Copies the R4 core package from the local FHIR package cache into the running API container's
# package folder (FHIR_DATA_DIR/packages, the fhir-packages volume), so the API reads it instead of
# downloading it (ADR-0030). CI only; the package was checked against its pinned SHA-256 when the
# unit tests downloaded it. Files are copied readable; the API only reads them.
set -euo pipefail

package="hl7.fhir.r4.core#4.0.1"
source_dir="${FHIR_PACKAGE_CACHE:-$HOME/.fhir/packages}/$package"
target_dir="/app/.fhir/packages"

if [[ ! -f "$source_dir/package/package.json" ]]; then
  echo "seed-fhir-core: $package is not in the local cache; the API will download it"
  exit 0
fi
docker compose exec -T api mkdir -p "$target_dir"
docker compose cp "$source_dir" "api:$target_dir/$package"
docker compose exec -T api test -f "$target_dir/$package/package/package.json"
echo "seed-fhir-core: $package copied into the API's package folder"
