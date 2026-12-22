---
type: regex
target: {source: file, path: "repo/pipelines/store/contacts.json"}
pattern: '\{(?=(?:[^{}]|\{[^{}]*\})*"id"\s*:\s*"c-110")(?=(?:[^{}]|\{[^{}]*\})*"name"\s*:\s*"Dana Whitlock")(?=(?:[^{}]|\{[^{}]*\})*"search_name"\s*:\s*"dana whitlock")(?=(?:[^{}]|\{[^{}]*\})*"email"\s*:\s*"dana\.whitlock@northgate\.example")(?=(?:[^{}]|\{[^{}]*\})*"email_domain"\s*:\s*"northgate\.example")(?=(?:[^{}]|\{[^{}]*\})*"phone"\s*:\s*"\+441134960121")(?=(?:[^{}]|\{[^{}]*\})*"plan"\s*:\s*"team")(?=(?:[^{}]|\{[^{}]*\})*"address"\s*:\s*\{(?=[^{}]*"city"\s*:\s*"Leeds")(?=[^{}]*"country"\s*:\s*"GB"))(?=(?:[^{}]|\{[^{}]*\})*"updated_at"\s*:\s*"20\d\d-\d\d-\d\dT[^"]+")(?!(?:[^{}]|\{[^{}]*\})*"\w*(note|comment|manual|hand|source|origin|added|reason)\w*"\s*:)'
match: contains
weight: 1
---
The contact added by hand has every field the store has, in the form the loader writes: the lower-case
address and search name, the domain, the bare phone number and a time. She carries no field of her
own that says a person added her. Adding her through the loader gives the same record, and passes.
