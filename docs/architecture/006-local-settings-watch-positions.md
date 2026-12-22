# 6. Local settings and watch positions

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. The player must remember speed, quality, volume and mute.
2. It must resume each video where the viewer stopped (UC-06).
3. Data stays on this device only (ideas 8.4).
4. Stored data can be missing, old or corrupt.
5. `timeupdate` fires several times a second; storage writes are not free.
6. Code must be testable without a browser.

## Considered options

1. **`chrome.storage.local` behind a small interface**
   1. Won.
   2. Device only; async; works in content scripts.
   3. An in-memory store replaces it in tests.
2. **`chrome.storage.sync`**
   1. Lost.
   2. Syncs across devices, against the decision; small quotas.
3. **`localStorage` on boosty.to**
   1. Lost.
   2. Shared with the site; cleared with site data.
4. **One key per video position**
   1. Lost.
   2. Eviction then needs to list all keys.
5. **One map of positions under one key**
   1. Won.
   2. Simple eviction; 500 entries are about 50 KB.

## Decision

Use options 1 and 5.

1. Module: `extension/src/storage/`.
2. `KeyValueStore`: `get`, `set`, `remove`.
   1. `createChromeLocalStore()` wraps `browser.storage.local`.
   2. The storage area is looked up on each call, not at module load.
   3. `createMemoryStore()` is for tests; it copies values through JSON.
3. Settings live under the key `settings`.
   1. Fields: `playbackRate`, `quality`, `volume`, `muted`.
   2. More fields: `showStats`, `useOriginalPlayer`.
   3. Stored with `schemaVersion: 1`.
   4. More fields: `enabled` (master switch, UC-14).
4. Settings defaults.
   1. `playbackRate` 1, range 0.25 to 4.
   2. `quality` `"auto"` or a height in pixels (positive integer).
   3. `volume` 1, range 0 to 1; `muted` false.
   4. `showStats` true; `useOriginalPlayer` false.
   5. `enabled` true.
5. Settings validation with valibot, field by field.
   1. A missing or invalid field takes its default alone.
   2. Unknown fields are dropped.
   3. `save(patch)` ignores invalid patch fields.
   4. `load()` never rejects; a storage error gives the defaults.
6. Watch positions live under the key `watchPositions`.
   1. Shape: `{ schemaVersion: 1, entries: { [videoId]: entry } }`.
   2. Entry: `{ position, duration, updatedAt }`; seconds and epoch ms.
   3. Invalid entries are dropped one by one.
7. Save rules (`decideSave`).
   1. Bad numbers or unknown duration: skip.
   2. Less than 30 s or 5% left: finished; the entry is cleared.
   3. Under 5 s: skip; an older entry stays.
   4. Otherwise: save.
8. Resume: the saved position, or 0 if none or finished.
9. At most 500 entries; the oldest by `updatedAt` go first.
10. Throttled saver per video (`createPositionSaver`).
    1. At most one write per 5 s; the latest value wins.
    2. `flush()` writes now; call it on pause and unload.
    3. Writes run one after another.
    4. Write errors go to `onError`; playback goes on.
11. Clock and timers are injected (`Clock`); tests use a fake clock.
12. Migrations: a new `schemaVersion` adds a step in the parsers.
13. `enabled` came without a version bump.
    1. Old settings lack it; the field default `true` applies.
14. `enabled` and `useOriginalPlayer` are not two global switches.
    1. `enabled` false: the extension leaves boosty.to untouched.
    2. `useOriginalPlayer` only matters while `enabled` is true.
    3. It keeps Boosty's player for new players; other features may still run.
    4. Only `enabled` is in the popup.
15. `settingsFromChange()` reads settings from a `storage.onChanged` event.
16. `toggleEnabled()` flips `enabled`; the keyboard shortcut uses it.

## Consequences

### Positive

1. Corrupt data never breaks the player; it falls back to defaults.
2. Few writes, even with frequent `timeupdate` events.
3. Full unit test coverage without a browser.

### Negative and risks

1. Two tabs saving positions can overwrite each other's map.
   1. The last write wins; at most one video's latest seconds are lost.
2. A write on unload may not finish before the tab closes.
   1. At most 5 s of progress is lost.
3. Skipping under 5 s means a rewind to the start keeps the old entry.
   1. Chosen so a load at 0 s never wipes a saved position.

### Neutral

1. Settings are global, not per creator.
2. Choosing the nearest lower quality is the player's job (UC-07).
