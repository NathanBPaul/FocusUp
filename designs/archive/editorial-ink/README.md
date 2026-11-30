# Editorial Ink archive

Saved on 30 November 2026 from commit `21479da` before preparing the Copper & Sage replacement.

- `block-screen.css` is an exact copy of the implemented Editorial Ink styling.
- `block-screen.js` is an exact copy of the shared screen markup and countdown behavior at the time of archiving.
- `block-screen.test.js` preserves the corresponding countdown test. Its relative imports assume its original location in `tests/`.
- `02-editorial-ink.png` is the original design reference, rather than a screenshot of the latest implementation.

These archived files are not loaded by the extension. The active screen still uses `src/adapters/block-screen.css` and `src/adapters/block-screen.js` until the replacement is implemented.

To restore the appearance later, compare the archived CSS and screen markup with the active files. Keep any later countdown or redirect fixes when restoring the design. Restoring the test requires placing it back in `tests/`.
