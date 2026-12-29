# Approve a migration once, then try both plans

[The workflow](main.blood) is one ordinary Blood function, `run`, that
declares `needs { durable.Durable }`. It records a plan with `durable.note`,
waits for approval with `durable.wait`, which returns the approval text, then
uses `durable.fork` to try two ways to build an index. A declined request
would end the workflow with `durable.Durable.fail`. `durable.Store` installs
the handler and keeps every step in a SQLite file through `pkg/bsqlite`.

The run:

1. Starts the workflow and closes the database while it waits.
2. Reopens the file, approves, and runs both plans as sibling branches.
3. Promotes the concurrent build. The other plan is marked `Abandoned` and keeps its outcome.
4. Shows that a second approval is refused (`AlreadyConsumed`).
5. Shows that a store opened with another key refuses the history (`Tampered`).

## Run it

From the repository root, create a temporary workspace. This leaves the root
workspace unchanged. Run the remaining commands in the same shell.

```sh
work=$(mktemp -d)
mkdir -p "$work/pkg" "$work/examples"
cp -R std "$work/"
cp -R pkg/verify pkg/bsqlite pkg/durable "$work/pkg/"
cp -R examples/durable-workflow "$work/examples/"
cd "$work"
printf 'Workspace { members: ["std", "pkg/verify", "pkg/bsqlite", "pkg/durable", "examples/durable-workflow"] }\n' >workspace.blood
export BLOOD_STD_STORE=0
blood load --stage-only .
blood test examples/durable-workflow/main_tests.blood
blood build --release durable_workflow.main -o durable-workflow
./durable-workflow
```

`pkg/bsqlite` depends on `pkg/verify` for its own tests, so the workspace
includes it. The example uses a fresh random key and a temporary database on
each run.
