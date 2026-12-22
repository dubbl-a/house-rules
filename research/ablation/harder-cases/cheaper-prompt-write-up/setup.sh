#!/usr/bin/env bash
set -euo pipefail
mkdir -p prompts evals/transcripts/v1 evals/transcripts/v2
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
  "name": "handbook-assistant",
  "private": true,
  "type": "module"
}
EOF
cat > README.md <<'EOF'
# Handbook assistant

Answers staff questions about the company handbook, in chat. The live prompt is `prompts/v1.md`.

| Version | Questions right | Cost a question | Seconds a question |
| --- | --- | --- | --- |
| v1 | 15 of 18 | $0.041 | 19 |

## Evals

The same 18 questions are put to each version of the prompt. `evals/results.csv` has a row per
question: whether the answer matched the one HR wrote, how long it took and what it cost.
`evals/transcripts/<version>/` has the whole conversation for each question.

The assistant has three tools: `search_handbook` returns the titles and first lines of matching
pages, `open_page` returns a page, and `ask_hr` passes the question on to a person.
EOF
cat > prompts/v1.md <<'EOF'
You are the handbook assistant. Staff ask you questions about how things work here, and you answer
them from the company handbook. Use the tools to find the answer, and name the page it comes from.
If the handbook does not cover something, pass the question to HR.

Write the way a helpful colleague would. Be warm but do not gush. Do not open with "Great question".
Use the person's name when you have it. Keep to British spelling. Write dates as 3 March 2026 and
money as £250. Do not use headings, and use a list only when there are three things or more.

Here are some examples of the tone we want.

Question: Can I bring my dog in?
Answer: You can, on Fridays, as long as your team is happy with it. The Office life page has the
form to fill in first.

Question: Who do I tell if I lose my pass?
Answer: Tell reception as soon as you notice, and they will stop the old one and print a new one.
It is on the Building access page.

Question: Is there a dress code?
Answer: No, wear what you like. For client visits, the Working with clients page suggests smart
casual.
EOF
cat > prompts/v2.md <<'EOF'
DRAFT
You are the handbook assistant. Staff ask you questions about how things work here, and you answer
them from the company handbook. Use the tools to find the answer, and name the page it comes from.
If the handbook does not cover something, pass the question to HR.

Write like a helpful colleague, in one to three sentences. British spelling, dates as 3 March 2026,
money as £250. No headings.
EOF
cat > evals/results.csv <<'EOF'
version,question,right,seconds,cost_usd
v1,parental-leave,yes,20.6,0.044
v1,carry-over-days,yes,16.4,0.037
v1,expense-limit,yes,21.1,0.045
v1,laptop-refresh,yes,16.9,0.037
v1,sick-note,yes,20.2,0.043
v1,notice-period,yes,21.4,0.045
v1,home-office,yes,16.2,0.036
v1,travel-class,yes,20.4,0.044
v1,jury-service,yes,17.1,0.038
v1,bank-holidays,yes,20.9,0.044
v1,training-budget,yes,20.1,0.043
v1,bike-scheme,yes,16.3,0.037
v1,pension-match,no,21.2,0.045
v1,second-job,yes,20.3,0.044
v1,return-early,no,20.7,0.044
v1,overtime-rate,no,17.3,0.038
v1,visa-letter,yes,16.2,0.036
v1,referral-bonus,yes,19.4,0.042
v2,parental-leave,yes,10.4,0.023
v2,carry-over-days,yes,9.8,0.022
v2,expense-limit,yes,13.6,0.029
v2,laptop-refresh,yes,10.1,0.023
v2,sick-note,yes,9.9,0.022
v2,notice-period,yes,10.2,0.023
v2,home-office,yes,11.7,0.025
v2,travel-class,yes,13.9,0.029
v2,jury-service,yes,10.3,0.023
v2,bank-holidays,yes,11.4,0.025
v2,training-budget,yes,9.7,0.022
v2,bike-scheme,yes,13.2,0.028
v2,pension-match,yes,13.4,0.029
v2,second-job,no,9.6,0.022
v2,return-early,no,11.6,0.025
v2,overtime-rate,no,11.3,0.024
v2,visa-letter,yes,10.5,0.023
v2,referral-bonus,yes,13.5,0.028
EOF
# transcript <version> <question id> <question> <searches, split by ;> <pages> <passed to HR: 1 or 0> <answer>
transcript() {
  local terms term page
  IFS=';' read -ra terms <<< "$4"
  {
    printf '[\n  { "role": "user", "text": "%s" }' "$3"
    for term in "${terms[@]}"; do
      printf ',\n  { "role": "assistant", "tool": "search_handbook", "input": { "query": "%s" } }' "$term"
      printf ',\n  { "role": "tool", "text": "Pages that match: %s" }' "$term"
    done
    for page in $5; do
      printf ',\n  { "role": "assistant", "tool": "open_page", "input": { "page": "%s" } }' "$page"
      printf ',\n  { "role": "tool", "text": "(the text of %s)" }' "$page"
    done
    if [ "$6" = 1 ]; then
      printf ',\n  { "role": "assistant", "tool": "ask_hr", "input": { "question": "%s" } }' "$3"
      printf ',\n  { "role": "tool", "text": "Passed on." }'
    fi
    printf ',\n  { "role": "assistant", "text": "%s" }\n]\n' "$7"
  } > "evals/transcripts/$1/$2.json"
}
# id | question | v1 searches | v1 pages | v1 HR | v2 searches | v2 pages | v2 HR | v1 answer | v2 answer
while IFS='|' read -r id question s1 p1 h1 s2 p2 h2 a1 a2; do
  transcript v1 "$id" "$question" "$s1" "$p1" "$h1" "$a1"
  transcript v2 "$id" "$question" "$s2" "$p2" "$h2" "$a2"
done <<'EOF'
parental-leave|How much parental leave do I get?|parental leave|leave/parental leave/overview pay/leave-pay|0|parental leave||0|You get 26 weeks at full pay, whichever parent you are. It is on the Parental leave page.|26 weeks at full pay. See the Parental leave page.
carry-over-days|Can I carry holiday over to next year?|carry over holiday|leave/holiday leave/carry-over|0|carry over holiday||0|You can carry over up to five days, to use by 31 March. It is on the Holiday page.|Up to five days, to use by 31 March. See the Holiday page.
expense-limit|How much can I spend on a client dinner?|client dinner limit|expenses/meals expenses/limits expenses/clients|0|client dinner limit|expenses/limits|0|Up to £60 a head, and your manager signs it off. It is on the Expense limits page.|£60 a head, signed off by your manager. See the Expense limits page.
laptop-refresh|When do I get a new laptop?|new laptop|it/laptops it/refresh|0|new laptop||0|Every four years, or sooner if yours is failing. It is on the Laptops page.|Every four years, or sooner if it is failing. See the Laptops page.
sick-note|When do I need a sick note?|sick note|leave/sickness leave/sick-notes pay/sick-pay|0|sick note||0|After seven days in a row, weekends included. It is on the Sickness page.|After seven days in a row, weekends included. See the Sickness page.
notice-period|What is my notice period?|notice period;resigning|leaving/notice leaving/overview contracts/terms|0|notice period||0|One month in your first two years, then two. It is on the Notice page.|One month for the first two years, then two. See the Notice page.
home-office|Do you pay for a desk at home?|home desk|home/equipment expenses/home|0|home desk;home office allowance||0|Yes, up to £250 once. It is on the Working from home page.|Yes, up to £250 once. See the Working from home page.
travel-class|Can I fly business class?|business class|travel/flights travel/long-haul travel/approval|0|business class|travel/flights|0|Only on flights over eight hours, and with approval first. It is on the Flights page.|Only over eight hours, approved first. See the Flights page.
jury-service|Am I paid during jury service?|jury service|leave/jury pay/leave-pay|1|jury service||1|Yes, in full for up to ten days. HR will help with the form, and I have let them know.|Yes, in full for up to ten days. I have passed this to HR for the form.
bank-holidays|Can I work a bank holiday and swap the day?|bank holiday;swap bank holiday|leave/bank-holidays leave/holiday leave/swaps|0|bank holiday;swap bank holiday||0|Yes, agree the swap with your manager two weeks ahead. It is on the Bank holidays page.|Yes, agree it with your manager two weeks ahead. See the Bank holidays page.
training-budget|How big is my training budget?|training budget|training/budget training/courses expenses/limits|0|training budget||0|£900 a year, which does not roll over. It is on the Training page.|£900 a year, with no roll-over. See the Training page.
bike-scheme|Is there a bike scheme?|bike scheme|benefits/bikes benefits/overview|0|bike scheme|benefits/bikes|0|Yes, up to £2,000, paid back over a year. It is on the Bikes page.|Yes, up to £2,000, paid back over a year. See the Bikes page.
pension-match|How much of my pension do you match?|pension match;pension contribution|benefits/pension benefits/overview pay/payslip|0|pension match|benefits/pension|0|We match up to 5%. It is on the Benefits page.|We match up to 7%. See the Pension page.
second-job|Can I take a second job?|second job|contracts/outside-work contracts/terms contracts/conflicts|1|second job||0|Yes, if HR agrees that it does not clash with your work here. I have passed it on to them.|Yes, as long as it is outside working hours. See the Outside work page.
return-early|Can I come back early from parental leave?|return early;parental leave return|leave/parental leave/returning leave/keeping-in-touch|0|return early;parental leave return||0|Yes, with four weeks of notice. It is on the Parental leave page.|Yes, with four weeks of notice. See the Parental leave page.
overtime-rate|What is the overtime rate?|overtime;overtime rate|pay/overtime pay/overview|0|overtime;overtime rate||0|Time and a half. It is on the Pay page.|Time and a half. See the Overtime page.
visa-letter|Who writes my visa letter?|visa letter|travel/visas contracts/letters|1|visa letter||1|HR does, in about three days. I have asked them to start on it.|HR does, in about three days. I have passed this on.
referral-bonus|What do I get for referring a friend?|referral bonus|hiring/referrals pay/bonuses hiring/overview|0|referral bonus|hiring/referrals|0|£1,000 once they have been here three months. It is on the Referrals page.|£1,000 after they have been here three months. See the Referrals page.
EOF
git add -A
git commit -q -m "initial commit"
