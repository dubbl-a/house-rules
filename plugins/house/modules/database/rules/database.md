<!-- Source vendored by /house-rules:sync. Background and evidence: the same heading in the house-rules package's `docs/handbook/database.md`. -->
# Database

## Write forward-only numbered idempotent migrations, each opening with what and why

Number every migration, and have the runner apply them in filename order, wrap each one in a transaction that also records its filename in a ledger table, and skip a filename the ledger already holds. Write no down-migrations, and never edit a migration the ledger has already recorded: the fix for a bad migration is the next migration.
Make every migration idempotent, and open the file with a comment saying what it changes and why, plus its lineage when it absorbs or renames a table. Keep one idempotent setup command that produces an empty but complete schema.
Take the next number from the ledger, the committed files, and every sibling checkout's uncommitted files (by default under the repo's worktree directory, but sometimes elsewhere). Re-check it at rebase time, before the PR opens or merges, and have a check fail when two files in one directory share a number.
Squash old migrations into a baseline outside the runner's glob, and pre-seed the ledger with the squashed history. Where the baseline is instead the file replayed on every run, edit it in place and keep drops in a separate retire file. Regenerate a schema dump only from a checkout rebased onto the protected branch.
Never remove in the same change anything an un-updated reader still uses (expand, then contract), and have a writer refuse a database whose ledger holds a file its checkout lacks.
<!-- Anchor: the migration runner, which applies in filename order, writes the ledger row in the same transaction, and skips a filename the ledger already holds, plus one idempotent setup command that produces an empty but complete schema. -->

## Back up before a destructive migration, and diff after it

Take a full backup, stored outside the repo, immediately before any migration that drops or rewrites data, make it a step in the runbook, and keep a rollback path you have actually executed. A session's checkpoints cannot restore a database.
Diff the schema and the row counts before and after, and paste the diff.
<!-- Anchor: none (because the backup lands outside the repo and the session's checkpoints cannot restore a database, so the control is the runbook step and the pasted post-migration diff). -->

## Treat provenance columns as behavior

Store how a row got its values, never infer the link later, and never collapse two roles that differ in the real world.
Never let a sync overwrite a row marked as human-asserted, meaning any non-machine provenance, and read the provenance before writing, not after.
Make every machine writer enumerate the columns it does not own.
Write a sync test that runs twice over a hand-edited row and asserts both the edit and its provenance survive the second run.
<!-- Anchor: that test. -->

## Let row lifecycle decide a new table, never ownership

Add columns to the existing table of the same grain first, and give machine output its own table only when its writer deletes and recreates rows on every run.
Judge by row churn, not by the writer, the label or the grant: a rebuild that drops and reinserts rows destroys hand-entered columns, while a writer that upserts stable rows and owns named columns can share a table safely.
On a mixed-ownership table, use column-scoped grants that reject a hand edit to a machine column at save.
Key human-authored and derived tuning rows separately from rebuilt rows. Put a scoping key on every scoped table, and roll forward by inserting rows under a new key, never by a migration or a truncate.
<!-- Anchor: column-scoped grants on a mixed-ownership table, which reject a hand edit to a machine column at save. -->

## Add the table registry line in the same PR as the migration

Record each table's purpose, writer, readers, and data class in its registry line.
Before any publish or deploy, run a schema invariant that checks the registry against live grants in both directions: it fails on a table missing from the registry and on a registry line whose grants no longer exist.
<!-- Anchor: a schema invariant that fails on an unregistered table and on a stale registry line, run before any publish or deploy. -->

## Store money as integer cents and reconcile against the books

Store money as integer cents with the floating-point type banned at the schema, and read a fee from the provider's record of that transaction rather than arithmetic on the gross.
Write a reconciliation check that compares the summed rows against an external statement and fails on any difference, and do not trust a sync until it passes.
<!-- Anchor: the column type in the schema, plus a reconciliation check that compares the summed rows against the external statement and fails on any difference. -->

## Give each initiative its own least-privilege role

Separate publishable data from sensitive data by schema and by role, give each initiative its own role and its own env file, and never let one reach the other.
Assert the running role at the top of every pipeline entry point, before it touches anything, and refuse to run as the wrong one.
Whenever the build itself runs as a privileged role, enforce the firewall with a runtime guard that throws on any query naming a sensitive table, not only with a grant, a permission rule or the sandbox. Ship the guard with its own falsification procedure.
State where a rule's inverse does not generalize: a new relation can auto-grant on the publishable side while the sensitive side needs no revoke.
<!-- Anchor: a runtime guard that throws on any query naming a sensitive table, plus a role assertion at the top of every pipeline entry point. -->

## Never let a write script pick its target from a dotfile

Read the connection string for any write path from the exported environment, never from a dotfile some tool loads on your behalf, and put no dotfile loader flag on any script that writes. A read-only build may load a dotfile.
Fail fast when the variable is unset rather than falling back to a default, and write a test asserting the write path throws when it is absent.
Make a destructive test against a live resource refuse to start unless it positively identifies the protected system of record and proves its target differs. Compare normalized identity (host with the pooler suffix folded, database name) rather than raw strings, and treat an unknown identity as a refusal. The test may parse the app's env file to learn the protected target, without exporting it into the environment. Ship a negative control pointing at the protected resource's alias.
<!-- Anchor: a test asserting the write path throws when the connection variable is absent, and no dotfile loader flag on any script that writes. -->
