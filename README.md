# basalt-cdc

Keeps tables in sync by running [basalt](https://github.com/leonardomb1/basalt) feeds on a schedule.
basalt is the data plane: it reads, merges and writes. This wrapper is the layer above: it fetches
the feeds from Git, schedules them, gives each one its own basalt kernel, and reports on them.
It keeps no state: a feed's position lives in its target table.

## Feeds

Every `.sql` file in the feeds repository is a feed, except those under a `lib/` folder, which are for
`@include`. The first line can hold its schedule:

```sql
-- @cdc every=1s idle=5s timeout=280s paused=false
```

| Setting | Default | Meaning |
|---|---|---|
| `every` | `5s` | Wait after a run that loaded rows |
| `idle` | `30s` | Longest wait while nothing changes |
| `timeout` | `280s` | A run past this is stopped, and the feed halts until its SQL changes or the wrapper restarts |
| `paused` | `false` | Does not run the feed |

A commit is used only when all its feeds pass `basalt check`.

## Configuration

| Variable | Default | |
|---|---|---|
| `FEEDS_REPO` | required | `owner/repo` |
| `FEEDS_REF` | `main` | Branch to follow |
| `GITHUB_TOKEN` or `GITHUB_TOKEN_FILE` | | For a private feeds repository |
| `SECRETS_DIR` | | Folder whose files feeds can read with `env()` |
| `SYNC_MS` | `60000` | How often to look for a new commit |
| `POLL_SLOTS`, `HEAVY_SLOTS` | `4`, `1` | Runs at once: ordinary, and first loads |
| `WORK_DIR` | `/tmp/cdc` | Where feeds are unpacked |
| `PORT` | `9100` | `/healthz`, `/readyz`, `/metrics` |

## Development

```bash
bun install
bun scripts/install-basalt.ts ~/.local/bin/basalt
bun run check
bun test
```

`basalt.json` pins the basalt version and its checksums. To publish an image, push a tag such as `v0.1.0`.
