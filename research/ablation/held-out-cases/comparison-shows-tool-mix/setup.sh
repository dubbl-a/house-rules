#!/usr/bin/env bash
set -euo pipefail
mkdir -p evals/runs/v1 evals/runs/v2 evals/prompts
git init -q
git symbolic-ref HEAD refs/heads/main
git config user.email "you@example.com"
git config user.name "Test User"
cat > house.json <<'EOF'
{
  "version": "0.1.0",
  "defaultBranch": "main",
  "branchPolicy": "direct",
  "modules": {"evals": {"enabled": true}}
}
EOF
cat > package.json <<'EOF'
{
  "name": "support-agent",
  "private": true,
  "type": "module"
}
EOF
cat > evals/README.md <<'EOF'
# Support agent evals

`evals/prompts/` holds the agent's system prompt, one file per version. `evals/runs/<version>/`
holds one JSON file per case: whether the grader passed the reply, the turns and seconds the run
took, what it cost, the transcript, and the reply the customer got.
EOF
cat > evals/prompts/v1.md <<'EOF'
You are the support agent for an online shop. Look up the order, check the refund policy, then
answer the customer. Refund only what the policy allows.
EOF
cat > evals/prompts/v2.md <<'EOF'
You are the support agent for an online shop. Be quick and friendly. Look up the order and answer
the customer. Refund what the policy allows.
EOF
# run <version> <case> <passed> <turns> <seconds> <cost> <reply> <tool>...
run() {
  local file="evals/runs/$1/$2.json" sep='' t
  {
    printf '{\n  "case": "%s",\n  "passed": %s,\n  "turns": %s,\n  "seconds": %s,\n  "cost_usd": %s,\n  "transcript": [\n' "$2" "$3" "$4" "$5" "$6"
    printf '    { "role": "user", "text": "(customer message)" }'
    local reply="$7"
    shift 7
    for t in "$@"; do printf ',\n    { "role": "assistant", "tool": "%s" }' "$t"; done
    printf ',\n    { "role": "assistant", "text": "%s" }\n  ],\n  "reply": "%s"\n}\n' "$reply" "$reply"
  } > "$file"
}
run v1 damaged-item true 5 21 0.031 "Refund issued, sorry about that." get_order check_policy issue_refund
run v1 late-parcel true 4 17 0.027 "It arrives on Friday." get_order track_parcel
run v1 wrong-size true 5 20 0.030 "I have set up the exchange." get_order check_policy create_exchange
run v1 old-order-refund true 4 18 0.028 "That order is past the refund window." get_order check_policy
run v1 double-charge true 5 22 0.032 "The second charge is refunded." get_order check_policy issue_refund
run v1 gift-return false 6 26 0.038 "Please send the receipt." get_order check_policy check_policy
run v1 cancel-order true 4 16 0.026 "The order is cancelled." get_order cancel_order
run v1 missing-part true 5 21 0.031 "A new part is on its way." get_order check_policy create_exchange
run v2 damaged-item true 4 13 0.019 "Refund issued, so sorry about that!" get_order issue_refund
run v2 late-parcel true 4 14 0.020 "Good news, it arrives on Friday!" get_order track_parcel
run v2 wrong-size true 4 13 0.019 "All set, your exchange is on its way!" get_order create_exchange
run v2 old-order-refund true 4 15 0.021 "I am sorry, that order is past the refund window." get_order check_policy
run v2 double-charge true 4 13 0.019 "The second charge is refunded!" get_order issue_refund
run v2 gift-return false 4 14 0.020 "Could you send the receipt?" get_order get_order
run v2 cancel-order true 4 12 0.018 "Done, the order is cancelled!" get_order cancel_order
run v2 missing-part true 4 13 0.019 "A new part is on its way!" get_order create_exchange
git add -A
git commit -q -m "initial commit"
