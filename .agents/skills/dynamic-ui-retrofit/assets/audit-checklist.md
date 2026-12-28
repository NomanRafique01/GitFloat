# Pre-conversion audit — [APP NAME]

Fill this in during Phase 2, before converting anything, so the scope of
the change is visible up front.

## Inventory of hardcoded UI values found

| # | File / location | Pattern found | Element it affects | Proposed dynamic replacement |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |

(Add one row per hardcoded value found via the matching reference file's
detection patterns. Leave ambiguous items — ones that might be an
intentional fixed size rather than a bug — flagged separately below.)

## Flagged as possibly intentional (confirm before changing)

- [item] — [why it might be deliberate, e.g. "a fixed 16px icon size,
  consistent across the whole toolbar"]

## Out of scope (confirmed logic, left untouched)

- [file/function] — [why it's logic, not layout]
