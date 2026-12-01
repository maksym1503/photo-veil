# Club Run — production design approval

**Status: APPROVED FOR APP STORE PUBLICATION**
**Approval date: November 30, 2026**
**Approval authority: Application owner**

The application owner formally approved this exact revision and explicitly authorized repository commit/push/PR/merge, replacement of the App Store screenshot gallery, Apple asset review, and a minimal version/build update with automatic public release if Apple requires it. No further visual redesign is requested. This replaces the previous App Store screenshot set. It does not authorize functionality, subscription/pricing, monetization, privacy, backend, or unrelated listing-copy changes.

Approved source directory: `Documentation/Marketing/AppStore/Production/ClubRun/revisions/2026-11-26-reference-reconstruction/`.

## Locked sequence and SHA-256

1. Blur the face.
2. Hide the plate.
3. Add a watermark.
4. Remove location data.
5. Review. Then share.

| Order | Final PNG | SHA-256 |
| --- | --- | --- |
| 1 | `01-blur-the-face.png` | `ad05831d8345ce7cf4ed50881a8da6ce7098fd204bdb4e810744c416524625aa` |
| 2 | `02-hide-the-plate.png` | `a6edbc5c9ec7cf317547da87643ce2504ff81e9eab77145faf3f06c35d03485e` |
| 3 | `03-add-a-watermark.png` | `3453f6176bb11a0a6045ffce8d30970e1cd7315e6f5f2ef9576b10aaebe21d74` |
| 4 | `04-remove-location-data.png` | `02c7ac969badb8b1c600e7a8b6c4196de94e1f5cae49275c070771a2cc523049` |
| 5 | `05-review-then-share.png` | `30f078bcc5e2f99582697c44fb688863104d180d5e29948fb7fe1043dd101759` |

## Technical and review acceptance

Exactly five 1320 × 2868 PNGs, RGB with embedded sRGB profile and no transparency. They are pixel-identical to the five consecutive crops of the 6600 × 2868 sRGB panorama. Final file integrity, sequence, headline legibility and clipping were checked. The native capture journeys passed, including an actual Save to Veil. An independent reviewer found no blocking visual or functional inaccuracies. Real Vail Plates/Black Redact, custom “Confidential” text watermark, Keep/Remove metadata choice, and final Save/Share controls are captured from the application; no generated UI or unsupported privacy guarantees are used. Retained evidence: [visual/product review](revisions/2026-11-26-reference-reconstruction/REVIEW.md), [independent review](revisions/2026-11-26-reference-reconstruction/independent-review.md), [validation](revisions/2026-11-26-reference-reconstruction/validation.json), and [native provenance](revisions/2026-11-26-reference-reconstruction/captures/provenance.json).

## Commercial-use asset provenance

- The application owner supplied the visual reference and explicitly approved its adaptation and this final commercial App Store campaign. Its byte-identical reference and photographic generation briefs are preserved. This record documents the owner's authorization; it does not claim independent third-party ownership clearance beyond that authorization and the listed licenses.
- Staged environment, character and rear vehicle photograph: built-in OpenAI ImageGen outputs created for this campaign from that reference, with local Real-ESRGAN photographic enhancement. No stock photo, personal photograph, real-person endorsement or third-party award is asserted. Output use is subject to the applicable [OpenAI terms](https://openai.com/policies/terms-of-use/#content), including input rights and third-party rights; generated output is not claimed unique or human-photographed.
- Headlines: Archivo, bundled with its [SIL Open Font License](revisions/2026-11-26-reference-reconstruction/source/Archivo-OFL.txt), permitting commercial use and licensed font redistribution.
- Device presentation: Apple's official silver iPhone 17 Pro product bezel, used as an iOS application UI mockup under the Apple Design Resources license (LYL142, 06/21/2023, section 2A). Public repository sources retain completed Vail iOS mockup layers and the [official resource attribution](https://developer.apple.com/design/resources/#product-bezels), rather than redistributing the raw standalone bezel. The original local licensed resource and editable design history remain preserved.
- Application UI and custom watermark: authentic Vail simulator captures and the app's own renderer. “Confidential” is deliberately user-created visible text, distinct from the subscription preview watermark, with no guarantee of anonymity or copying prevention.

## Canonical status and preservation

This revision is the canonical approved production artwork. Earlier Club Run, Open Rehearsal and Editorial Calm sets are historical, not the current selected design. Sources, native captures, comparison, panorama, interactive preview and local design passes are preserved. Regenerable large ZIP download bundles are excluded from Git; source assets and exact final PNGs are versioned. Public delivery/publication status is recorded separately in [PUBLICATION.md](PUBLICATION.md), because design approval is not a claim that Apple has approved or published the replacement.
