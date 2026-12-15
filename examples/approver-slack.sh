#!/bin/sh
# Example KEYPEEK_APPROVER: asks a security channel in Slack to approve a risky tool call.
# keypeek itself never uses the network; this script does, and only because you configured it.
#
#   export KEYPEEK_APPROVER=/path/to/approver-slack.sh
#   export KEYPEEK_APPROVER_TIMEOUT=120          # seconds; keep below the hook timeout (150)
#   export SLACK_BOT_TOKEN=...  SLACK_CHANNEL=C0123456789
#
# stdin:  {"version":1,"risk":{"tool","kind","target","severity","keys?"},"cwd","user","at"}
#         (redacted previews only: never a full secret, never the command or file contents)
# stdout: last line {"decision":"allow"|"deny"|"ask","approver":"...","reason":"..."}
# A ✅ reaction allows, ❌ denies. No answer before the timeout means the user is asked locally.
# Needs curl and jq.
set -eu

req=$(cat)
summary=$(printf '%s' "$req" | jq -r '"\(.user) wants \(.risk.tool) on \(.risk.target) (\(.risk.kind), \(.risk.severity)) in \(.cwd). React ✅ to allow or ❌ to deny."')
api() { curl -sS -H "Authorization: Bearer $SLACK_BOT_TOKEN" -H 'Content-Type: application/json; charset=utf-8' "https://slack.com/api/$1" ${2:+-d "$2"}; }

ts=$(api chat.postMessage "$(jq -n --arg c "$SLACK_CHANNEL" --arg t "keypeek: $summary" '{channel:$c,text:$t}')" | jq -r '.ts // empty')
[ -n "$ts" ] || exit 1

while :; do
  sleep 3
  names=$(curl -sS -H "Authorization: Bearer $SLACK_BOT_TOKEN" "https://slack.com/api/reactions.get?channel=$SLACK_CHANNEL&timestamp=$ts" | jq -r '.message.reactions[]?.name')
  if printf '%s\n' "$names" | grep -qx x; then
    echo '{"decision":"deny","approver":"Slack security channel","reason":"rejected in Slack"}'; exit 0
  fi
  if printf '%s\n' "$names" | grep -qx white_check_mark; then
    echo '{"decision":"allow","approver":"Slack security channel"}'; exit 0
  fi
done
