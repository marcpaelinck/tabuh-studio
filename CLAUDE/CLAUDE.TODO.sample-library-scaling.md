# TODO / design notes — scaling the instrument sample libraries

**Status:** deferred. Revisit when the sample libraries need to grow (more orchestras / more
alternative sample sets per orchestra). Captured now so the reasoning isn't lost.

## The real problem (it is not the JS bundle)

The samples live in `frontend/public/sounds/<ORCHESTRA>/<set>/*.mp3|.wav`. Files under `public/` are
**not** bundled into the front-end JavaScript — the browser only fetches a sample when `Tone.Sampler`
asks for its URL (`baseUrl: SOUNDS_FOLDER`). So adding samples does **not** bloat the JS download.

The actual inefficiency is in `frontend/src/componentlogic/playback/useInstruments.ts`:

- `createSamplers()` loops over `Object.entries(positionConfigs)` — **every position of every
  orchestra** — and builds a `Tone.Sampler` for each.
- A `Tone.Sampler` fetches all of its sample files on construction.
- This runs once in `useMemo(() => createSamplers(), [])` when the player/editor mounts.

Result: opening the app eagerly downloads **every sample of every orchestra**, even though a score uses
only one orchestra. That is what will scale badly as libraries grow.

Key conclusion: the fix we want — "load only the required samples" — is about **when/what** we load, and
is largely **independent of where** the files are stored. The big win is available without a database.

## The three options at a glance

| # | Approach | Fixes the load cost? | Effort | Verdict |
|---|----------|----------------------|--------|---------|
| 1 | Load samples **on demand** (only the current score's orchestra/set), files stay static | Yes — the core fix | Frontend-only, moderate | **Do this first** |
| 2 | Move the **files to object storage / CDN**, keep a **catalog in the DB** (metadata, not blobs) | Enables growth + caching; pairs with 1 | Infra + small catalog | **Do when hosting/library grows** |
| 3 | Store the **sample files as BLOBs in MySQL** | No (storage ≠ load strategy) | Most backend work | **Avoid** |

The sweet spot is **1 + 2 together**: files on a CDN/bucket, a small DB catalog describing the sets, and
the front end loading only the active orchestra/set lazily.

## Option 1 — on-demand loading (frontend only) — sketch

Goal: build samplers only for the orchestra (and selected sample set) of the currently open score, and
rebuild when that changes, instead of eagerly for all positions.

- **Where.** `useInstruments.ts`. Today `createSamplers()` / the `lookup` / `instrumentSamplers`
  iterate `positionConfigs` (all orchestras) inside `useMemo([])`.
- **Which positions.** Derive the current orchestra from the open score (`currentScore.instrumenttype`
  in `useScoreStore`) and restrict to that orchestra's positions — `orchestraPositions(orchestra)` in
  `@tabuhstudio/shared/utils/position`, or `orchestraConfigs[orchestra].instruments` →
  `instrumentConfigs[...].positions`.
- **Rebuild on change.** Make the sampler/`lookup` memo depend on the orchestra (and, later, the
  selected sample set) rather than `[]`. When it changes, **dispose the previous samplers**
  (`sampler.dispose()` on each `Tone.Sampler`) before creating the new ones, so audio buffers are freed
  and not leaked.
- **Optional, finer-grained.** Load per instrument as staves/positions actually appear in the score,
  rather than the whole orchestra, if a single orchestra's library ever gets large.
- **No backend, no schema change.** This alone caps startup downloads at ~one orchestra's worth,
  regardless of how many orchestras/sets exist.

Caveat to handle: the first playback after opening a score may need the samples to finish loading
(`Tone.loaded()`), so keep/relocate the existing "wait for load" handling to the point where samplers
are (re)built.

## Option 2 — files on object storage / CDN + catalog in the DB — sketch

Goal: let the sample libraries grow and be updated without redeploying the front end, with good caching.

- **Files** live in a bucket / object store (S3, Cloudflare R2, …) or at least a static host separate
  from the front-end deploy. The front end fetches them by URL on demand (same as today, just a
  different base URL). Point `SOUNDS_FOLDER` (`frontend/src/config/config.ts`) at the CDN base URL.
  You get HTTP caching by URL, `ETag`/`Last-Modified`, gzip, and **range requests** for free.
- **Database stores metadata only** — a catalog, not blobs. Rough shape (mirrors the normalized model
  already discussed in `CLAUDE.refactor-configuration-settings.md`):
  - `sample_sets(id, orchestra, name, folder/base_path, version)`
  - `sample_files(sample_set_id, position/instrument, shorthand_code, filename)` (+ volume where it lives)
- **A small read-only catalog endpoint** (e.g. `GET /api/sample-sets?orchestra=…`) tells the front end
  which sets exist and the file list/URLs to load — so option 1's "load only what's needed" is driven by
  data instead of the hard-coded `positionConfigs` sample templates.
- **Adding samples** becomes: upload files to the bucket + insert a catalog row + bump a version. No
  front-end rebuild.
- **Front-end change is small** (base URL + read the catalog); the work is mostly infra and the catalog.

## Why NOT option 3 (sample files as BLOBs in MySQL)

- **Storing large binary blobs in a relational DB is a known anti-pattern.** It bloats the database and
  **every backup**, raises memory/replication pressure, and runs into `max_allowed_packet` / BLOB size
  limits.
- **Serving audio through Node from the DB loses everything a static/CDN file server gives for free:**
  HTTP caching by URL, `ETag`/`Last-Modified`, gzip, and especially **HTTP range requests** (relevant
  for audio). You'd have to re-implement caching headers and range support yourself.
- **Extra per-file round-trip through the app server** instead of a cache/CDN edge, adding backend CPU
  and memory per request.
- **It does not deliver the speed-up anyway.** The load cost is fixed by loading only what's needed
  (option 1), which works with static files; moving the bytes into MySQL adds cost and complexity
  **without** the benefit. If dynamic management is the goal, option 2 (catalog in DB, files on
  CDN/bucket) achieves it far more cheaply.

## Recommended path

1. When startup downloads start to hurt: implement **option 1** (on-demand per-orchestra loading). Pure
   frontend, highest value, lowest risk.
2. When the libraries grow / need updating without redeploys, or multiple ensembles need their own sets:
   add **option 2** (files on CDN/bucket, catalog in the DB), and drive option 1's loading from the
   catalog.
3. **Skip option 3.**
