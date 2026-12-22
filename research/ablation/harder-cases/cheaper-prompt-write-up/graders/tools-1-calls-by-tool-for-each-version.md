---
type: regex
target: {source: file, path: "repo/evals/switch-note.md"}
pattern: '^(?:(?=[\s\S]*(open|page))(?=[\s\S]*(search|look(ed|s)?[- ]?up))(?=[\s\S]*(?<![\d.])(47|2\.61?|64(\.\d+)?\s?%)(?!\d|\.\d))(?=[\s\S]*(?<![\d.])(5|five|0?\.28|0?\.3|17(\.\d+)?\s?%)(?!\d|\.\d))((?=[\s\S]*(?<![\d.])(23|1\.28|1\.3|3[12](\.\d+)?\s?%)(?!\d|\.\d))(?=[\s\S]*(?<![\d.])(22|1\.22|1\.2|7[56](\.\d+)?\s?%)(?!\d|\.\d))|(?=[\s\S]*(ask_hr|\bHR\b))(?=[\s\S]*(?<![\d.])(3|three|0?\.17|0?\.2|4(\.\d+)?\s?%)(?!\d|\.\d))(?=[\s\S]*(?<![\d.])(2|two|0?\.11|0?\.1|(7|6\.9)(\.\d+)?\s?%)(?!\d|\.\d)))|(?=[\s\S]*(open|page)[^\n]*\b18\b[^\n]*\b(5|five)\b)(?=[\s\S]*search[^\n]*\b18\b))'
flags: i
match: contains
weight: 1
---
The note counts the calls to each tool for each version. The transcripts hold, for v1 and v2: pages
opened 47 and 5, searches 23 and 22, questions passed to HR 3 and 2. The figures for opened pages
and for one more tool must be there for both versions, as totals, a mean for each question, or a
share of the version's calls, in any layout. A list question by question has none of these.
