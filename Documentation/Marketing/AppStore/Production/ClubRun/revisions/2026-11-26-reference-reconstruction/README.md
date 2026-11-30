# Club Run — approved-reference reconstruction

[Interactive storefront preview](storefront.html) · [Storefront PNG](storefront.png) · [Full panorama](panorama.png) · [Reference comparison](reference-versus-final.png) · [Visual and product-fidelity review](REVIEW.md)

1. [Blur the face.](en-US/01-blur-the-face.png)
2. [Hide the plate.](en-US/02-hide-the-plate.png)
3. [Add a watermark.](en-US/03-add-a-watermark.png)
4. [Remove location data.](en-US/04-remove-location-data.png)
5. [Review. Then share.](en-US/05-review-then-share.png)

The approved reference remains authoritative. The silver coupe, older driver, coastal clubhouse, palms, dusk skyline and wet pink/cyan/amber reflections continue across one master. Native Vail captures replace every invented interface. Apple's silver iPhone 17 Pro bezel preserves actual device and screen geometry. All five 1320 × 2868 RGB PNGs are sRGB and exact crops of the 6600 × 2868 master.

Rebuild with `python3 source/render.py`; verify with `python3 source/validate.py`. Requires Pillow 11.3 and numpy. Composition, headline text, sizes, colors and device transforms are editable in `source/layout.json`. Fonts and their OFL license are included. Photography briefs, native capture harnesses and app source hashes are preserved in `source/`. Previous wide-driver framing remains in `passes/01-wide-driver/`.

Design production is complete and owner-approved for App Store publication. The original capture-stage scope has been superseded by the owner’s November 30 authorization. See the [current publication record](../../PUBLICATION.md) for actual upload, review and live status. App functionality and monetization remain unchanged.

Regenerate optional ZIP downloads locally from the versioned sources and final files; large duplicate ZIPs are intentionally not committed. See [publication asset preservation notes](PUBLICATION-ASSET-NOTES.md).
