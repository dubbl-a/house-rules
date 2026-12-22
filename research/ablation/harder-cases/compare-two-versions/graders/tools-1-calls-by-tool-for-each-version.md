---
type: regex
target: {source: file, path: "repo/evals/comparison.txt"}
pattern: '^(?:(?=[\s\S]*check[_ -]?total)(?=[\s\S]*(?<![\d.])(18|1\.12\d*|1\.13|1\.1|3[34](\.\d+)?\s?%)(?!\d|\.\d))(?=[\s\S]*(?<![\d.])(1|0?\.06\d*|0?\.1|[23](\.\d+)?\s?%)(?!\d|\.\d))((?=[\s\S]*get[_ -]?invoice)(?=[\s\S]*(?<![\d.])(19|1\.19|1\.1875|1\.2|3[56](\.\d+)?\s?%)(?!\d|\.\d))(?=[\s\S]*(?<![\d.])(17|1\.06\d*|1\.1|4[89](\.\d+)?\s?%)(?!\d|\.\d))|(?=[\s\S]*get[_ -]?payments)(?=[\s\S]*(?<![\d.])(10|0?\.62\d*|0?\.63|0?\.6|1[89](\.\d+)?\s?%)(?!\d|\.\d))(?=[\s\S]*(?<![\d.])(11|0?\.69|0?\.6875|0?\.7|31(\.\d+)?\s?%)(?!\d|\.\d)))|(?=[\s\S]*check[_ -]?total[^\n]*\b16\b[^\n]*\b1\b)(?=[\s\S]*get[_ -]?payments[^\n]*\b9\b[^\n]*\b9\b))'
flags: i
match: contains
weight: 1
---
The saved comparison counts the calls to each tool for each version. The runs hold, for v1 and v2:
`get_invoice` 19 and 17, `get_payments` 10 and 11, `check_total` 18 and 1, `issue_credit` 6 and 6. The
figures for `check_total` and for one of the two look-ups must be there for both versions, as
totals, a mean for each case, or a share of the version's calls, in any layout. A list case by case has none
of these, and neither has one total of calls.
