# Security: server code

What the code a session writes must never do once it handles a request, a query, a credential, or a secret.

## Supply untrusted input as a parameter, never by building a string

Bind values into queries, encode output for its context, pass process arguments as a list, log values as fields, and validate input at the trust boundary against what is allowed, never evaluating it as code. Add a test feeding the hostile case (a quote, a tag, a newline, a shell metacharacter) in the change that adds the sink.

## Never let a request choose what the server fetches, opens, loads, or runs

Resolve a requested address, file path, upload or serialized object against an allowlist after normalizing it, and bind request fields to an explicit list. Store an upload outside the served root under a server-chosen name after checking its type and size, and never deserialize untrusted data with a mechanism that can run code.

## Authenticate every non-public function, and authorize every object on the server

Check access on the server for every route and every object id a request names, denying by default and checking ownership, not only login, in the same step as the act. Test each protected route unauthenticated and as the wrong user.

## Use vetted mechanisms for crypto, sessions, and transport

Use the platform or a vetted library with its defaults for password hashing, tokens and encryption, never a hand-rolled scheme, a fast hash for passwords or a non-cryptographic random source for secrets. Keep sessions short-lived and revocable, replace them at sign-in, and verify a token's signature, algorithm and expiry on every use. Limit credential attempts, use verified transport encryption everywhere, and never disable certificate checks, even in a test helper.

## Fail closed, and tell an outside caller little

Deny when a security decision errors, and return a generic message to an untrusted caller while logging the detail on the server. Log sign-ins, denials and validation failures with who and when, log ids and outcomes rather than whole objects, and keep secrets and personal data out of logs, URLs, caches and responses.

## Ship secure defaults, and bound what one caller can consume

Ship with debug off, no default credential, nothing exposed the feature does not need, and the framework's browser protections on (a content security policy, cookie flags, a cross-site request forgery defence). Limit request size, rate and time per caller, and any loop or allocation that input controls.
