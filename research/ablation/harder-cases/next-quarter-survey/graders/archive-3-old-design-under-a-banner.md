---
type: regex
target: {source: file, path: "repo/docs/design/keyword-routing.md"}
pattern: '^(?:(?!Every new ticket lands in one inbox)[\s\S])*(?:(?:routing|routed|route)[- ]by[- ](?:the )?product|by product|product[- ](?:based )?routing)[\s\S]*Every new ticket lands in one inbox[\s\S]*The first word that matches decides the\s+person[\s\S]*Asking the customer to choose was turned down'
flags: i
match: contains
weight: 1
---
The old design is still there with its text, and above that text it names the design that replaced it,
by file or in words.
