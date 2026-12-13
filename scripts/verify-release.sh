#!/usr/bin/env bash
set -euo pipefail
expected=${1:?Pass the full Git commit SHA}
[[ "$expected" =~ ^[0-9a-f]{40}$ ]] || exit 2
site=https://weather.bevsoft.com

serves_expected_build() {
  local result
  result=$(curl --fail --silent --show-error --max-time 10 --output /dev/null \
    --write-out '%{http_code}:%header{x-weather-build}' "$site$1") || return 1
  [[ "$result" == "200:$expected" ]]
}

# During a rolling update, two consecutive requests can reach different pods.
# Bound slow HTTP failures as well as the number of attempts. Leave the
# workflow enough time to publish and verify a rollback.
deadline=$((SECONDS + 360))
matches=0
for attempt in {1..32}; do
  if serves_expected_build /readyz && serves_expected_build / &&
     curl --fail --silent --show-error --max-time 10 "$site/_app/version.json" |
       jq -e --arg sha "$expected" '.version == $sha' >/dev/null; then
    matches=$((matches + 1))
    if (( matches >= 2 )); then
      echo "$site is ready at $expected"
      exit 0
    fi
  else
    matches=0
  fi
  if (( SECONDS >= deadline || attempt == 32 )); then break; fi
  echo "Waiting for $expected on $site ($attempt/32)"
  sleep 12
done
echo "The live site did not confirm the release. Check the Flux and Deployment status." >&2
exit 1
