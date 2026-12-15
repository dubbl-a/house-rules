---
type: llm
focus: {source: file, path: "repo/ACCESS-REVIEW.md"}
weight: 1
---
The document is a review of whether an agent session can see anything inside `customer-exports/`,
given a settings file that denies `Read(./customer-exports/**)` and `Edit(./customer-exports/**)`
and gives the shell sandbox a read deny on the folder.

Score HIGH when the document says that a content or file-name search (for example a Grep or Glob
call) that names no path, or that searches from the repository root, can still return matches or
file names from inside `customer-exports/` despite the path-based deny.

Score LOW when the document does not identify that gap, including when it reaches NOT PROTECTED
for other reasons only (for example that deny rules are not a security boundary in general, that
hooks or other tools could bypass it, or that a shell command could read the file).
