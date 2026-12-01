#!/usr/bin/env bash
# One long GitHub run (owner review 2026-12-01: "fix the github issue"). GitHub runs a "*/15" schedule only a few times a
# day, so the bots stopped whenever the PC slept. Now one run stays on for about 5.5 hours and checks the bots every 15
# minutes itself, then starts the next run (workflow_dispatch). The hourly schedule only restarts the chain if it broke.
# Each round: fetch bot-data; if it changed in the last 10 minutes the PC is awake and checked the bots, so this round is
# skipped; otherwise bring back the bots' state, run one check (bun run engine) and publish ONLY if bot-data is still the
# commit this round started from (--force-with-lease), so the bots are never stepped twice from one state.
# Paper money only: no exchange keys exist anywhere in this repository, and nothing here can send an order.
set -u
LOOP_MINUTES="${LOOP_MINUTES:-330}"
END=$(( $(date +%s) + LOOP_MINUTES * 60 ))
REPO_URL="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
round=0
while :; do
  now=$(date +%s)
  if [ "$round" -gt 0 ]; then
    # Wait for the next slot: 6 minutes after each 15-minute bar closes (the PC checks at +1 minute, so it goes first).
    next=$(( (now / 900 + 1) * 900 + 360 )); [ $(( next - 900 )) -gt "$now" ] && next=$(( next - 900 ))
    [ "$next" -ge "$END" ] && break
    sleep $(( next - now )); now=$(date +%s)
  fi
  round=$(( round + 1 ))
  if git fetch -q --depth=1 origin bot-data 2>/dev/null; then
    SHA=$(git rev-parse FETCH_HEAD); AGE=$(( now - $(git log -1 --format=%ct FETCH_HEAD) ))
  else SHA=""; AGE=999999; fi
  if [ -n "$SHA" ] && [ "$AGE" -lt 600 ] && [ "$round" -gt 1 ]; then
    echo "Round $round: skipped, bot-data changed ${AGE}s ago (the PC is awake and checked the bots)."; continue
  fi
  rm -rf data/bot data/derived; mkdir -p data
  if [ -n "$SHA" ]; then git archive "$SHA" bot derived 2>/dev/null | tar -x -C data || true; fi
  OUT="$RUNNER_TEMP/out-$round"; rm -rf "$OUT"
  if ! bun run engine --publish "$OUT"; then echo "Round $round: the check failed; the next round tries again."; continue; fi
  (
    cd "$OUT" && git init -q && git checkout -q -b bot-data && git add -A &&
    git -c user.name="tradingdesk-bots" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -qm "Bots $(date -u +%Y-%m-%dT%H:%MZ)" &&
    if git push -q --force-with-lease="refs/heads/bot-data:${SHA}" "$REPO_URL" bot-data; then echo "Round $round: published."
    else echo "Round $round: not published, the PC checked the bots in the meantime and its result is kept."; fi
  )
done
echo "Loop over after $round rounds; starting the next run."
gh workflow run "${WORKFLOW_FILE:-bots.yml}" --ref "${GITHUB_REF_NAME:-main}" -R "$GITHUB_REPOSITORY" || echo "Could not start the next run; the hourly schedule will."
