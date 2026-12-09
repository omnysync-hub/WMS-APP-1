#!/usr/bin/env bash
# Firebase Test Lab — Robo runs for the Workman Field Companion.
#
# *** NOTHING IN THIS SCRIPT CREATES A FIREBASE PROJECT OR ACCOUNT ***
# It assumes `gcloud` is already signed in to a project Muhammad has
# approved (Spark plan is enough — see the quota plan in
# maestro/README.md, "Firebase Test Lab execution pack").
#
# Usage:
#   MAESTRO_USERNAME=demo.technician MAESTRO_PASSWORD='...' \
#     bash maestro/ftl/run-ftl.sh daily
#   MAESTRO_USERNAME=demo.technician MAESTRO_PASSWORD='...' \
#     bash maestro/ftl/run-ftl.sh weekly /path/to/app.apk
#
# The APK defaults to the local EAS preview build output; pass an
# explicit path as $2 when you have one. The robo script is generated
# into a temp file OUTSIDE the repo with the demo credentials
# substituted — credentials are never written into the repo.
#
# SAFETY: Robo is an uncontrolled crawler. Run it ONLY against the
# demo.technician account. It may tap real controls and mutate demo
# data (accept/start the seeded job, etc.) — re-seed/reset the demo
# data after a Robo day. NEVER point it at a real technician account.
set -euo pipefail

MODE="${1:-daily}"
APK="${2:-./app-preview.apk}"
: "${MAESTRO_USERNAME:?set MAESTRO_USERNAME (demo account)}"
: "${MAESTRO_PASSWORD:?set MAESTRO_PASSWORD (demo account)}"
[ -f "$APK" ] || { echo "APK not found: $APK" >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE="$SCRIPT_DIR/robo-script-login.json"
ROBO_TMP="$(mktemp -t robo-login-XXXXXX.json)"
trap 'rm -f "$ROBO_TMP"' EXIT
# Substitute credentials into the temp copy (never into the repo).
sed -e "s/__DEMO_USERNAME__/${MAESTRO_USERNAME//&/\\&}/g" \
    -e "s/__DEMO_PASSWORD__/${MAESTRO_PASSWORD//&/\\&}/g" \
    "$TEMPLATE" > "$ROBO_TMP"

run_robo() {
  local model="$1" version="$2" dir="$3"
  echo "== Robo: $model (Android $version) -> results dir $dir"
  gcloud firebase test android run \
    --type robo \
    --app "$APK" \
    --robo-script "$ROBO_TMP" \
    --device "model=$model,version=$version" \
    --timeout 15m \
    --results-dir "$dir"
}

STAMP="$(date +%Y%m%d-%H%M)"
case "$MODE" in
  daily)
    # Spark quota plan (15 runs/day = 10 virtual + 5 physical):
    # 2 virtual (oldest-supported control + current control)
    # + 1 physical (the weakest phone in the matrix).
    # CATALOGUE ADAPTATION 2026-12-09 (from the first live FTL pass,
    # checked against `gcloud firebase test android models list`):
    # walleye/Pixel6 model ids no longer exist in Test Lab; a10 now
    # offers API 29 only. Closest equivalents, same intent + quota
    # classes (the weekly block below still lists the old ids —
    # re-check the catalogue before a weekly run):
    #   walleye 26  -> MediumPhone.arm 26 (virtual, oldest-OS floor)
    #   Pixel6 33   -> MediumPhone.arm 33 (virtual, current control)
    #   a10 30      -> a10 29 (physical Galaxy A10, weakest)
    run_robo MediumPhone.arm 26 "daily-$STAMP-mediumphone-api26"
    run_robo MediumPhone.arm 33 "daily-$STAMP-mediumphone-api33"
    run_robo a10             29 "daily-$STAMP-galaxya10-api29"
    ;;
  weekly)
    # Full matrix: 3 physical + 2 virtual.
    run_robo a10     30 "weekly-$STAMP-galaxya10-api30"
    run_robo a20     30 "weekly-$STAMP-galaxya20-api30"
    run_robo blueline 28 "weekly-$STAMP-pixel3-api28"
    run_robo walleye 26 "weekly-$STAMP-pixel2-api26"
    run_robo Pixel6  33 "weekly-$STAMP-pixel6-api33"
    ;;
  *)
    echo "usage: $0 [daily|weekly] [apk-path]" >&2
    exit 2
    ;;
esac

echo
echo "Results: open the console URL printed by each run, or browse the"
echo "results bucket (gsutil ls gs://<results-bucket>/<results-dir>)."
echo "Each run folder holds the Robo video, screenshots and logcat."
echo "Reminder: re-seed/reset demo data after Robo runs (see README)."
