#!/usr/bin/env bash
set -euo pipefail

production=${1:?Pass the separate production checkout}
manifest="$production/deployment.yaml"
[[ -d "$production/.git" && -f "$manifest" ]]
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ && "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]

release_git() {
  git -C "$production" -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' "$@"
}

remote_tip() {
  release_git ls-remote --exit-code origin "refs/heads/$1" | cut -f1
}

# Only append to the exact revision we started from. If a push lost its
# response, check whether it landed before retrying. Never force a push.
push_release() {
  local parent=$1 operation=$2 commit current attempt
  commit=$(release_git rev-parse HEAD)
  for attempt in 1 2 3; do
    if current=$(remote_tip production); then
      if [[ "$current" == "$commit" ]]; then return 0; fi
      if [[ "$current" != "$parent" ]]; then
        echo "::error::Production has changed. Skipping $operation."
        return 1
      fi
      if release_git push origin HEAD:refs/heads/production; then return 0; fi
    fi
    sleep 3
  done
  echo "::error::Unable to confirm the $operation on the production branch."
  return 1
}

[[ $(release_git branch --show-current) == production ]]
[[ -z $(release_git status --porcelain) ]]
previous=$(release_git rev-parse HEAD)
previous_build=$(sed -nE 's|^ *image: ghcr\.io/bevlee/weather:([0-9a-f]{40})@sha256:[0-9a-f]{64}$|\1|p' "$manifest")
if [[ ! "$previous_build" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::Cannot identify the current production build for rollback."
  exit 1
fi

main=$(remote_tip main)
if [[ "$main" != "$GITHUB_SHA" ]]; then
  echo "A newer commit is on main. Skipping this release."
  exit 0
fi

image="$IMAGE:$GITHUB_SHA@$DIGEST"
sed "s|image: docker.io/bevdev1/weather-report$|image: $image|" deploy/deployment.yaml > "$manifest"
grep -Fqx "          image: $image" "$manifest"
if release_git diff --quiet -- deployment.yaml; then
  echo "This manifest is already in production. Checking it without changing history."
  exec bash scripts/verify-release.sh "$GITHUB_SHA"
fi

release_git commit -m "Deploy weather $GITHUB_SHA" -- deployment.yaml
promoted=$(release_git rev-parse HEAD)
push_release "$previous" promotion
if bash scripts/verify-release.sh "$GITHUB_SHA"; then
  exit 0
fi

echo "::error::Release $GITHUB_SHA failed its live checks."
# Restore the exact manifest, including the immutable image digest.
release_git restore --source="$previous" --worktree -- deployment.yaml
release_git commit -m "Roll back weather to $previous_build after failed health checks for $GITHUB_SHA" -- deployment.yaml
push_release "$promoted" rollback
if bash scripts/verify-release.sh "$previous_build"; then
  echo "::notice::Rolled back to $previous_build and confirmed it is healthy."
else
  echo "::error::Restored the previous manifest, but could not confirm recovery of $previous_build."
fi
# The deployment failed even when the recovery succeeded.
exit 1
