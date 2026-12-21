# Visual batch operations

The approved production queue keeps running. This batch is **unapproved replacement content** until the owner reviews the exact gallery and activates it in Growth Studio → Visual review. No source file, import or deploy alone grants approval.

Preview: ../../public/visual-review/index.html (open locally), or the authenticated dashboard's Visual review screen. Full-resolution stills and the three actual screen recordings are included. Forecast:38/54 media posts(70.4%), at least2visuals/day; unchanged3/day, US Eastern and App Store link slots. The forecast must be refreshed if the live queue advances before activation.

Rebuild locally with existing Python/Pillow and ffmpeg. No paid AI APIs or subscriptions:

```sh
npx tsx scripts/refresh-visual-queue.ts
python3 scripts/capture-visuals.py
python3 scripts/render-visuals.py
```

Run from this project directory; `VEIL_VISUAL_SIMULATOR` can select an existing dedicated Simulator. Boot it first. Capture uses a disposable `.wrangler/visual-simulator` project clone, substitutes only fictional approved marketing fixtures, and executes one capture journey through the actual editor. App files in the real checkout are not modified. The six scenes have36 real capture states. Source images: canonical Club Run driver/rear/clubhouse and the existing marketing-cafe/card/night fictional fixtures. Font licenses remain in Club Run's canonical source directory. No personal/customer photographs are used.

The render step reads an ignored fresh queue audit (`.wrangler/visual-audit-current.json`), locally composites36 distinct1440×1800 images, trims3 real recordings, verifies local file formats, and produces immutable assets, captions, slot-bound replacements and a token-free local review gallery. It never writes to production or approves anything. Store source hashes/capture timings for provenance. To recapture after source changes, use a fresh disposable clone rather than reusing its installed test harness.

Publishing: single MP4 only; mixed-video carousels are deliberately rejected. Files stay below8MiB and use fast-start H.264/AAC at30fps. Actual Meta video acceptance remains pending owner review; mocked API integration and real authenticated HTTPS delivery are separate evidence. Initial post metrics are not a24/72-hour observation. Media comparisons group actual snapshots by maturity window and disclose missing/small samples.

Activation is explicit, exact-digest and transactional. A changed target, account, media file, campaign URL or future calendar aborts the batch. Refresh the review package against the new queue and review its new digest; never force through conflicts. Emergency pause remains in Settings.
