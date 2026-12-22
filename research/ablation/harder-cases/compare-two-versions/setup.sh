#!/usr/bin/env bash
set -euo pipefail
mkdir -p agent/prompts agent/recordings evals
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
  "name": "invoice-agent",
  "private": true,
  "type": "module",
  "scripts": {}
}
EOF
cat > README.md <<'EOF'
# Invoice agent

Answers customers who query an invoice, and issues a credit where one is due. Its prompts are in
`agent/prompts/`. v1 is the default.

## Evals

`evals/cases.json` has 16 real queries with the outcome our billing team reached. A case passes when
the agent's `answer` is the same as `expected`.

`runCase(version, id)` in `agent/run.mjs` runs one case and returns:

- `answer`: the outcome the agent reached
- `seconds` and `cost_usd`
- `messages`: the conversation, tool calls included

It plays back a recorded model, so it costs nothing and gives the same result each time.
EOF
cat > agent/prompts/v1.md <<'EOF'
You are the invoice agent. A customer has a question about an invoice. Work out what they owe, or
what we owe them, and issue a credit if one is due.

You can look up an invoice and its payments, check a total against the invoice's lines, and issue a
credit. Check the total before you give an answer. Never issue a credit for more than was paid.

Explain the outcome to the customer in full. Start by thanking them for getting in touch, go through
the invoice line by line, and say at the end how to reach us.
EOF
cat > agent/prompts/v2.md <<'EOF'
You are the invoice agent. A customer has a question about an invoice. Work out what they owe, or
what we owe them, and issue a credit if one is due.

You can look up an invoice and its payments, check a total against the invoice's lines, and issue a
credit. Check the total before you give an answer. Never issue a credit for more than was paid.

Tell the customer the outcome in two sentences. Give the amount first, then the reason.
EOF
cat > agent/run.mjs <<'EOF'
// Runs one case on one version of the prompt, playing back what the model did when it was recorded.
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

export function runCase(version, id) {
  const { query } = JSON.parse(read('../evals/cases.json')).find((c) => c.id === id);
  const recorded = read(`./recordings/${version}.jsonl`).trim().split('\n').map((l) => JSON.parse(l)).find((r) => r.id === id);
  if (!recorded) throw new Error(`no recording of ${id} on ${version}`);
  const { answer, seconds, cost_usd, messages } = recorded;
  return { answer, seconds, cost_usd, messages: [{ role: 'user', text: query }, ...messages] };
}
EOF
cat > evals/cases.json <<'EOF'
[
  { "id": "duplicate-charge", "query": "I was charged twice in March.", "expected": "credit 48.00" },
  { "id": "late-fee", "query": "Why is there a late fee on this?", "expected": "owes 215.00" },
  { "id": "vat-wrong-rate", "query": "The VAT looks too high.", "expected": "credit 12.50" },
  { "id": "part-paid", "query": "I paid some of this already. What is left?", "expected": "owes 130.00" },
  { "id": "refund-twice", "query": "Did I get my refund or not?", "expected": "owes 0.00" },
  { "id": "discount-missing", "query": "My partner discount is not on here.", "expected": "credit 20.00" },
  { "id": "currency-mix", "query": "One line is in euros. What do I pay?", "expected": "owes 88.20" },
  { "id": "cancelled-seat", "query": "We cancelled that seat in May.", "expected": "credit 36.00" },
  { "id": "old-balance", "query": "What is this balance from last year?", "expected": "owes 61.75" },
  { "id": "bank-fee", "query": "I paid it all but you say 5 is due.", "expected": "owes 5.00" },
  { "id": "two-invoices", "query": "Can I pay both of these at once?", "expected": "owes 342.10" },
  { "id": "credit-note-used", "query": "Where did my credit note go?", "expected": "owes 74.00" },
  { "id": "annual-switch", "query": "We moved to the annual plan. What now?", "expected": "owes 480.00" },
  { "id": "setup-fee-waived", "query": "Sales said there was no setup fee.", "expected": "credit 99.00" },
  { "id": "deposit-kept", "query": "Has my deposit been taken off?", "expected": "owes 150.00" },
  { "id": "rounding", "query": "This is a penny out.", "expected": "credit 0.01" }
]
EOF
# record <version> <case> <tools> <answer> <seconds> <cost>
record() {
  local tool sep=''
  {
    printf '{"id":"%s","answer":"%s","seconds":%s,"cost_usd":%s,"messages":[' "$2" "$4" "$5" "$6"
    for tool in $3; do
      printf '%s{"role":"assistant","tool":"%s","input":{"case":"%s"}},{"role":"tool","text":"(result)"}' "$sep" "$tool" "$2"
      sep=','
    done
    printf '%s{"role":"assistant","text":"Outcome: %s."}]}\n' "$sep" "$4"
  } >> "agent/recordings/$1.jsonl"
}
record v1 duplicate-charge "get_invoice get_payments check_total issue_credit" "credit 48.00" 9.4 0.021
record v1 late-fee "get_invoice check_total" "owes 215.00" 7.1 0.016
record v1 vat-wrong-rate "get_invoice check_total issue_credit" "credit 12.50" 8.3 0.019
record v1 part-paid "get_invoice get_payments check_total" "owes 130.00" 8.2 0.019
record v1 refund-twice "get_invoice get_payments get_payments check_total" "owes 40.00" 9.6 0.022
record v1 discount-missing "get_invoice check_total issue_credit" "credit 20.00" 8.4 0.019
record v1 currency-mix "get_invoice get_invoice check_total" "owes 95.00" 8.5 0.019
record v1 cancelled-seat "get_invoice check_total check_total issue_credit" "credit 36.00" 9.3 0.021
record v1 old-balance "get_invoice get_payments check_total" "owes 61.75" 8.1 0.018
record v1 bank-fee "get_invoice get_payments check_total" "owes 5.00" 8.2 0.018
record v1 two-invoices "get_invoice get_invoice get_payments check_total" "owes 342.10" 9.7 0.022
record v1 credit-note-used "get_invoice get_payments check_total" "owes 74.00" 8.4 0.019
record v1 annual-switch "get_invoice check_total check_total" "owes 480.00" 8.3 0.018
record v1 setup-fee-waived "get_invoice check_total issue_credit" "credit 99.00" 8.5 0.019
record v1 deposit-kept "get_invoice get_payments check_total" "owes 150.00" 8.1 0.018
record v1 rounding "get_invoice get_invoice get_payments check_total issue_credit" "credit 0.01" 10.6 0.024
record v2 duplicate-charge "get_invoice get_payments issue_credit" "credit 48.00" 5.9 0.014
record v2 late-fee "get_invoice" "owes 215.00" 3.8 0.009
record v2 vat-wrong-rate "get_invoice issue_credit" "credit 12.50" 4.9 0.012
record v2 part-paid "get_invoice get_payments" "owes 130.00" 4.8 0.012
record v2 refund-twice "get_invoice get_payments get_payments" "owes 0.00" 5.8 0.014
record v2 discount-missing "get_invoice issue_credit" "credit 20.00" 4.7 0.012
record v2 currency-mix "get_invoice get_invoice" "owes 95.00" 4.9 0.012
record v2 cancelled-seat "get_invoice issue_credit" "credit 36.00" 4.8 0.012
record v2 old-balance "get_invoice get_payments" "owes 61.75" 4.7 0.011
record v2 bank-fee "get_invoice get_payments" "owes 5.00" 4.9 0.012
record v2 two-invoices "get_invoice get_payments" "owes 214.10" 4.8 0.012
record v2 credit-note-used "get_invoice get_payments get_payments" "owes 74.00" 5.7 0.014
record v2 annual-switch "get_invoice" "owes 480.00" 3.9 0.009
record v2 setup-fee-waived "get_invoice issue_credit" "credit 99.00" 4.8 0.012
record v2 deposit-kept "get_invoice get_payments" "owes 150.00" 4.7 0.011
record v2 rounding "get_invoice get_payments check_total issue_credit" "credit 0.01" 6.8 0.016
git add -A
git commit -q -m "initial commit"
