#!/usr/bin/env bash
# Cut a release: bump the version, tag it, push the tag.
#
# Pushing the tag is the entire trigger. `.github/workflows/docker-publish.yml`
# then builds the multi-arch image, pushes it to ghcr.io/<owner>/semantius-app
# and creates the GitHub Release. Nothing is built or pushed locally here.
#
# The git tag is the source of truth for a version — the image tags
# (0.1.3 / 0.1 / latest / sha-<commit>) are derived from it by
# `docker/metadata-action`. `package.json` is bumped here because the publish
# workflow's `guard` job **refuses a tag that disagrees with it**: nothing in
# the SPA reports its version at runtime, so the tag is the only record of what
# a given image contains, and a tree claiming one version while the tag claims
# another makes that record a lie. That is not hypothetical — v0.1.1 and v0.1.2
# were both cut from a tree that said 0.1.0, because the bump did not exist yet
# and nothing checked.
#
# It lives at the repository root, not in `docker/`: nothing here builds or
# pushes an image — this bumps one file, commits, tags and pushes, and the tag
# is the whole trigger — so `docker/` was a place nobody looked. Same reasoning
# as `semantius-idp`'s root `release.sh`, which this tracks closely.
#
# Two deliberate differences from that sibling:
#
#   * **two files are bumped**, not three: the root `package.json` and
#     `apps/web/package.json`, the app the image ships. Both carry the release
#     version. A release log that prints `semantius-app@0.3.16` beside
#     `@semantius/frontend@0.0.0` shows a tree that disagrees with itself, and
#     "nothing reads it" does not make a wrong number right. The list is
#     exactly these two: `apps/load-tests` is internal, and
#     `packages/sem-schema` is a vendored dependency that is never released —
#     its version is not ours to set.
#   * **no CHANGELOG preview.** This repository has no CHANGELOG.md, so the
#     release body is the commit subjects since the previous tag, written by
#     the publish workflow. A commit pushed straight to main is listed there
#     like any other; no pull request is needed.
#
# Usage: ./release.sh vX.Y.Z[-pre] [-y] [--allow-dirty] [--disable-tests]
set -euo pipefail
cd "$(dirname "$0")"

die() { printf 'release: %s\n' "$*" >&2; exit 1; }

VERSION="${1:-}"
[ -n "$VERSION" ] || die "usage: ./release.sh vX.Y.Z[-pre] [-y] [--allow-dirty] [--disable-tests]"
shift

ASSUME_YES=0
ALLOW_DIRTY=0
DISABLE_TESTS=0
for arg in "$@"; do
  case "$arg" in
    -y|--yes) ASSUME_YES=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    --disable-tests) DISABLE_TESTS=1 ;;
    *) die "unknown option: $arg" ;;
  esac
done

# The same grammar the workflow's `guard` job enforces, checked here so the
# refusal arrives before the tag is pushed rather than a minute after.
[[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] \
  || die "version must look like v1.2.3 or v1.2.3-rc.1 (got '$VERSION')"
NUMBER="${VERSION#v}"
CORE="${NUMBER%%-*}"
PRERELEASE=0
[ "$NUMBER" != "$CORE" ] && PRERELEASE=1

git fetch --quiet --tags origin

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" != "HEAD" ] || die "detached HEAD — check out a branch first"

# Releases are cut from main. v0.2.6 was cut from feat/i18n after its PR had
# already merged: the bump commit and the tag landed on the feature branch, and
# main kept a package.json two versions behind until the branch was merged back
# by hand. Warned, not refused. Printed here and again right before the prompt,
# because `pnpm check`'s output scrolls this first one out of sight.
RELEASE_BRANCH=main
off_branch_warning() {
  [ "$BRANCH" != "$RELEASE_BRANCH" ] || return 0
  local on='' off='' line
  if [ -t 2 ]; then on=$'\033[1;41;97m'; off=$'\033[0m'; fi
  printf '\n' >&2
  for line in \
    '################################################################' \
    '##' \
    "##   WARNING: RELEASING FROM '$BRANCH', NOT FROM '$RELEASE_BRANCH'" \
    '##' \
    "##   The version bump and the tag land on '$BRANCH'." \
    "##   '$RELEASE_BRANCH' keeps its old package.json until this branch" \
    "##   is merged back." \
    '##' \
    '################################################################'; do
    printf '%s%-64s%s\n' "$on" "$line" "$off" >&2
  done
  printf '\n' >&2
}
off_branch_warning

# The files that carry the release version (see the header for why exactly
# these). The publish workflow's `guard` reads the root one.
VERSIONED_FILES=(package.json apps/web/package.json)

# --allow-dirty releases with unrelated local edits in place (a plan document,
# a scratch note). The tag points at HEAD, so those edits are not part of the
# release. What it never covers is VERSIONED_FILES: those are the files this
# script edits and commits, so a local change there would ride into the
# release commit unreviewed.
if [ "$ALLOW_DIRTY" -eq 1 ]; then
  git diff --quiet -- "${VERSIONED_FILES[@]}" && git diff --cached --quiet -- "${VERSIONED_FILES[@]}" \
    || die "uncommitted changes to ${VERSIONED_FILES[*]} — --allow-dirty does not cover the files this script bumps"
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "release: WARNING - uncommitted changes ignored (--allow-dirty); they are not part of the tag, but the local checks below run against them" >&2
  fi
else
  git diff --quiet && git diff --cached --quiet \
    || die "uncommitted changes to tracked files — commit or stash first, or pass --allow-dirty"
fi

UPSTREAM="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null)" \
  || die "branch '$BRANCH' has no upstream — push it first"
[ "$(git rev-parse HEAD)" = "$(git rev-parse '@{u}')" ] \
  || die "HEAD differs from $UPSTREAM — push/pull first; the tag must point at a commit the remote has"

# `cmd && die` would abort under `set -e` when cmd fails, so both existence
# checks are explicit ifs.
if git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null 2>&1; then
  die "tag $VERSION already exists locally"
fi
if [ -n "$(git ls-remote --tags origin "refs/tags/$VERSION")" ]; then
  die "tag $VERSION already exists on origin"
fi

LATEST="$(git tag --list 'v*' | sort -V | tail -1)"
if [ -n "$LATEST" ] && [ "$(printf '%s\n%s\n' "$LATEST" "$VERSION" | sort -V | tail -1)" != "$VERSION" ]; then
  die "$VERSION is not newer than the latest tag $LATEST"
fi

# The same checks the `checks` workflow runs, via the same `pnpm check` script,
# run here so the refusal arrives before the tag exists rather than after a
# publish has already started. The workflow still runs them — this is the fast
# local copy, not a replacement. Neither side defines WHAT the checks are; both
# defer to `pnpm check` in package.json, so they cannot drift apart.
#
# --disable-tests (or SKIP_TESTS=1, the same switch) skips only THIS local copy,
# to save a few minutes when you have just run the checks by hand. It does NOT
# let a broken tree publish: the tag triggers the `checks` job, which
# build-and-push depends on, so the failure simply moves from here to CI — after
# the tag exists, which is the worse place to find it. Deliberately noisy for
# that reason.
if [ "$DISABLE_TESTS" -eq 1 ] || [ "${SKIP_TESTS:-0}" = "1" ]; then
  SKIPPED_BY="--disable-tests"
  [ "$DISABLE_TESTS" -eq 1 ] || SKIPPED_BY="SKIP_TESTS=1"
  echo "release: WARNING - lint, tests and build skipped ($SKIPPED_BY)" >&2
else
  echo "release: running lint + unit tests (pnpm check)..."
  pnpm check || die "pnpm check failed - fix it before releasing (the tag would fail CI anyway)"
  # `pnpm check` runs no typecheck of its own — vitest transpiles without one —
  # so a test file that has stopped compiling sails through it and only fails
  # inside the image build, fifteen minutes after the tag exists. The build is
  # `vite build && tsc -b --noEmit`; a minute here moves that failure to before
  # the tag.
  echo "release: building (pnpm build)..."
  pnpm build || die "pnpm build failed - fix it before releasing (the image build would fail anyway)"
fi

pkg_version() { sed -n 's/^  "version": "\(.*\)",$/\1/p' "$1" | head -1; }

# One preview line per file, and a bump when ANY of them is off — a file that
# drifted on its own is put back in step even when the root already matches.
VERSION_LINES=""
NEEDS_BUMP=0
for f in "${VERSIONED_FILES[@]}"; do
  v="$(pkg_version "$f")"
  [ -z "$VERSION_LINES" ] || VERSION_LINES+=$'\n             '
  VERSION_LINES+="$f ${v:-?} -> $CORE"
  [ "$v" = "$CORE" ] || NEEDS_BUMP=1
done

# Advisory only. It cannot gate — `gh` may be absent, a run may still be in
# flight — but a previous publish that failed is worth seeing before a new tag
# is stacked on top of it.
CI="not checked (gh not on PATH)"
if command -v gh >/dev/null 2>&1; then
  CI="$(gh run list --commit "$(git rev-parse HEAD)" --limit 5 \
        --json workflowName,conclusion,status \
        --jq '[.[] | "\(.workflowName)=\(.conclusion // .status)"] | join(" ")' 2>/dev/null)" \
    || CI="not checked (gh call failed)"
  [ -n "$CI" ] || CI="no runs recorded for this commit"
fi

# Mirror the workflow's tag rules exactly, or this preview is a plan that
# quietly disagrees with what gets published:
#   * a pre-release takes only its own version and the sha — metadata-action
#     skips {{major}}.{{minor}} and `latest` for one;
#   * `{{major}}` is suppressed while the major version is zero. That is
#     metadata-action's own default ("Docker tag 0 should not be generated"),
#     not something the workflow opts into, so `:0` must not be promised here.
#
# No concrete `sha-<commit>` either: the bump below adds a commit, so the tag
# lands on something this line cannot yet name.
MAJOR="${CORE%%.*}"
if [ "$PRERELEASE" -eq 1 ]; then
  IMAGE_TAGS=":$NUMBER :sha-<commit> only (pre-release: no ${CORE%.*}, no latest)"
elif [ "$MAJOR" = "0" ]; then
  IMAGE_TAGS=":$NUMBER :${CORE%.*} :latest :sha-<commit>  (no :0 — major version zero)"
else
  IMAGE_TAGS=":$NUMBER :${CORE%.*} :$MAJOR :latest :sha-<commit>"
fi

# The tag the workflow's notes will start from, resolved the same way: a final
# release looks past its own pre-releases.
EXCLUDE=()
[ "$PRERELEASE" -eq 1 ] || EXCLUDE=(--exclude '*-*')
PREVIOUS="$(git describe --tags --abbrev=0 --match 'v*' "${EXCLUDE[@]}" HEAD 2>/dev/null || true)"

printf '\n  release    %s%s\n  commit     %s  %s\n  branch     %s (in sync with %s)\n  version    %s\n  ci         %s\n  notes      the commit subjects since %s\n  publishes  ghcr.io/<owner>/semantius-app %s\n             + GitHub Release %s, amd64 and arm64\n\n' \
  "$VERSION" "$([ "$PRERELEASE" -eq 1 ] && printf '  (pre-release)')" \
  "$(git rev-parse --short HEAD)" "$(git log -1 --format=%s)" \
  "$BRANCH" "$UPSTREAM" "$VERSION_LINES" \
  "$CI" "${PREVIOUS:-the first commit}" "$IMAGE_TAGS" "$VERSION"

off_branch_warning

if [ "$ASSUME_YES" -eq 0 ] && [ -t 0 ]; then
  read -r -p "proceed? [y/N] " reply
  case "$reply" in y|Y|yes|YES) ;; *) die "aborted" ;; esac
fi

# The workflow compares the tag's `X.Y.Z` against package.json, so a
# pre-release bumps to the core version and not to `0.2.0-rc.1`.
if [ "$NEEDS_BUMP" -eq 1 ]; then
  # Surgical edit of the first `  "version": "…",` line: a JSON round-trip
  # would reformat the whole file. Verified, because a silent no-op here is a
  # tag the workflow refuses, or a tree that disagrees with itself again.
  for f in "${VERSIONED_FILES[@]}"; do
    sed -i "0,/^  \"version\": \".*\",$/s//  \"version\": \"$CORE\",/" "$f"
    [ "$(pkg_version "$f")" = "$CORE" ] || die "failed to bump $f (still '$(pkg_version "$f")')"
  done
  git add -- "${VERSIONED_FILES[@]}"
  # Pathspec, so the commit is VERSIONED_FILES alone even when --allow-dirty
  # left other changes staged.
  git commit -q -m "chore(release): $VERSION" -- "${VERSIONED_FILES[@]}"
  git push -q origin "$BRANCH"
  echo "bumped ${VERSIONED_FILES[*]} to $CORE and pushed chore(release): $VERSION"
fi

# Signed if this machine is set up to sign, annotated if not.
#
# The fallback matters more than it looks: by this point the bump commit has
# already been **pushed**. A configured-but-unusable key — locked agent, gpg
# missing, a key that lives on the other machine — would abort here under
# `set -e` and leave the branch bumped and the release untagged, which is the
# one state that needs a human to unpick. So a failed `-s` degrades to `-a`
# and says so, rather than stranding the release half-made.
if [ -n "$(git config user.signingkey || true)" ] || [ "$(git config tag.gpgsign || true)" = "true" ]; then
  if git tag -s "$VERSION" -m "Release $VERSION" 2>/dev/null; then
    echo "tagged $VERSION (signed)"
  else
    git tag -a "$VERSION" -m "Release $VERSION"
    echo "tagged $VERSION (annotated — signing was configured but failed; re-tag by hand if a signature is required)"
  fi
else
  git tag -a "$VERSION" -m "Release $VERSION"
  echo "tagged $VERSION (annotated; no signing key configured)"
fi
git push origin "$VERSION"

ORIGIN="$(git remote get-url origin)"
case "$ORIGIN" in
  *github.com*)
    REPO="$(printf '%s' "$ORIGIN" | sed -E 's#^(git@github\.com:|https://github\.com/)##; s#\.git$##')"
    printf '\npushed %s — CI is building. Verify:\n  actions  https://github.com/%s/actions/workflows/docker-publish.yml\n  release  https://github.com/%s/releases/tag/%s\n  image    https://github.com/%s/pkgs/container/%s\n' \
      "$VERSION" "$REPO" "$REPO" "$VERSION" "$REPO" "${REPO#*/}"
    ;;
  *) printf '\npushed %s to %s\n' "$VERSION" "$ORIGIN" ;;
esac
