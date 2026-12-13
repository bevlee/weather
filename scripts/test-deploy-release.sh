#!/usr/bin/env bash
# Exercise real shallow checkouts and pushes. Only the public HTTP replies and
# the time between checks are simulated.
set -euo pipefail
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
export remote="$fixture/origin.git" IMAGE=ghcr.io/bevlee/weather
export DIGEST="sha256:$(printf 'b%.0s' {1..64})"
export stable=$(printf 'a%.0s' {1..40})
export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.invalid
git init -q --bare -b production "$remote"
origin_git() { git --git-dir="$remote" "$@"; }
old_image="$IMAGE:$stable@sha256:$(printf 'a%.0s' {1..64})"
blob=$(sed -e "s|docker.io/bevdev1/weather-report|$old_image|" -e 's/minReadySeconds: 10/minReadySeconds: 15/' \
  deploy/deployment.yaml | origin_git hash-object -w --stdin)
tree=$(printf '100644 blob %s\tdeployment.yaml\n' "$blob" | origin_git mktree)
baseline=$(origin_git commit-tree "$tree" -m 'Working release')
candidate=$(origin_git commit-tree "$tree" -m 'Candidate')
origin_git update-ref refs/heads/main "$candidate"

sleep() { :; }
curl() {
  local tip build
  tip=$(origin_git rev-parse production)
  build=$GITHUB_SHA
  if [[ $(origin_git rev-parse "$tip:deployment.yaml") == "$blob" ]]; then
    build=$stable
  fi
  case "$scenario" in
    healthy)
      if [[ ! -f "$remote/first-check" ]]; then
        touch "$remote/first-check"
        return 22
      fi ;;
    superseded)
      if [[ ! -f "$remote/replacement" ]]; then
        # A different run can publish the same file under a new commit.
        origin_git commit-tree "$tip^{tree}" -p "$tip" -m Replacement > "$remote/replacement"
        origin_git update-ref refs/heads/production "$(cat "$remote/replacement")" "$tip"
      fi
      return 22 ;;
    unreachable|unchanged) return 28 ;;
    unready) if [[ "$build" != "$stable" ]]; then printf '503:%s' "$build"; return 22; fi ;;
    old-pod) build=$stable ;;
    mixed) if [[ "${!#}" == */_app/version.json ]]; then build=$stable; fi ;;
  esac
  if [[ "${!#}" == */_app/version.json ]]; then
    printf '{"version":"%s"}' "$build"
  else
    printf '200:%s' "$build"
  fi
}
export -f origin_git sleep curl
export blob scenario GITHUB_SHA

for scenario in healthy unchanged stale unready old-pod mixed superseded unreachable; do
  start=$baseline
  GITHUB_SHA=$candidate
  if [[ "$scenario" == unchanged ]]; then start=$healthy; fi
  if [[ "$scenario" == stale ]]; then GITHUB_SHA=$stable; fi
  origin_git update-ref refs/heads/production "$start"
  git clone -q --depth 1 -b production "file://$remote" "$fixture/$scenario"
  log="$fixture/$scenario.log"
  status=0
  bash scripts/deploy-release.sh "$fixture/$scenario" > "$log" 2>&1 || status=$?
  tip=$(origin_git rev-parse production)
  case "$scenario" in
    healthy)
      [[ $status == 0 && "$tip" != "$start" ]]
      origin_git show production:deployment.yaml | grep -Fq "$IMAGE:$candidate@$DIGEST"
      healthy=$tip ;;
    unchanged) [[ $status == 1 && "$tip" == "$start" ]] ;;
    stale) [[ $status == 0 && "$tip" == "$start" ]] ;;
    superseded)
      [[ $status == 1 && "$tip" == "$(cat "$remote/replacement")" ]]
      grep -q 'Skipping rollback' "$log" ;;
    *)
      [[ $status == 1 && $(origin_git rev-parse "$tip~2") == "$start" ]]
      [[ $(origin_git rev-parse "$tip^{tree}") == "$tree" ]]
      if [[ "$scenario" == unreachable ]]; then
        grep -q 'could not confirm recovery' "$log"
      else
        grep -q "confirmed it is healthy" "$log"
      fi ;;
  esac
  echo "PASS $scenario"
done
