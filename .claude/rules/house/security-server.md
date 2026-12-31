---
paths:
  - "scripts/**"
  - "plugins/house/scripts/**"
  - "research/*/scripts/**"
---
<!-- house-managed v0.36.1 module=security source=modules/security/rules/security-server.md body-sha256=1c3033073b69ae65038a14679a1f11b27ee8852d8f24092ae6985d202cc06472 DO NOT EDIT: propose upstream (dubbl-a/house-rules), or copy your edit out and house render --apply --force-managed <path> -->
<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/security.md`. -->
# Security: server code

Take specifics such as password policy, header values, and cipher choices from the current first level of a maintained verification standard.
What a session may trust, install, and release is security.md's.

## Supply untrusted input as a parameter, never by building a string

Bind values into a query, encode output for its context, pass process arguments as a list, log a value as a field, validate at the trust boundary against what is allowed, and never evaluate input as code.
In the change that adds a sink, write a test that feeds it a quote, a tag, a newline, and a shell metacharacter and asserts each arrives inert. The security-guidance plugin and `/security-review` block nothing, so that test is the gate.
<!-- Anchor: that test. -->

## Never let a request choose what the server fetches, opens, loads, or runs

Resolve a requested address, file path, upload, or serialized object against an allowlist after normalizing it. Store an upload outside the served root under a name the server chose, and check its type and size. Never deserialize untrusted data with a mechanism that can run code, and bind request fields to an explicit list.
Enforced by a test per entry point that sends an internal address, a parent-directory path, an oversized or mistyped file, and an extra field, and asserts each is refused.
<!-- Anchor: that test. -->

## Authenticate every non-public function, and authorize every object on the server

Decide access on the server for every route and every object id a request names, check ownership and not only the login, deny by default, and make the check and the act one step.
Enforced by a test that requests each protected route unauthenticated and as the wrong user and asserts both fail.
<!-- Anchor: that test. -->

## Use vetted mechanisms for crypto, sessions, and transport

Use the platform or a vetted library with its defaults for password hashing, tokens, and encryption, never a hand-rolled scheme, a fast general-purpose hash for a password, or a non-cryptographic random source for a secret.
Keep a session or token short-lived and revocable, replace it at sign-in, and verify its signature, algorithm, and expiry on every use. Enforced by a test that presents an expired, a tampered, and a wrong-algorithm token and asserts each is refused.
Limit attempts on a credential, offer a second factor where the platform has one, send every connection over verified transport encryption, and never disable certificate checks, not even in a test helper.
<!-- Anchor: that test. -->

## Fail closed, and tell an outside caller little

Deny when a security decision errors, return a generic message to an untrusted caller, and log the detail on the server. The teach-the-fix rule (engineering.md, if enabled) is for an operator reading a tool's output, not for a response crossing the trust boundary.
Enforced by a test that forces each error path and asserts a denial and a response body with no stack trace, file path, or query text.
Log sign-ins, denials, and validation failures with who and when. Log ids, amounts, and outcomes, never a whole customer, charge, or row object. Keep secrets and personal data out of logs, addresses, caches, and responses, and collect and return only what the feature needs.
<!-- Anchor: that test. -->

## Ship secure defaults, and bound what one caller can consume

Ship with debug off, no default credential, nothing exposed that the feature does not need, and the framework's browser protections on (a content security policy, cookie flags, a cross-site request forgery defence). Limit request size, rate, and time per caller and any loop or allocation that input controls.
Enforced by a test that reads the production config and asserts each default, and one that exceeds each limit and asserts the refusal.
<!-- Anchor: those tests. -->
