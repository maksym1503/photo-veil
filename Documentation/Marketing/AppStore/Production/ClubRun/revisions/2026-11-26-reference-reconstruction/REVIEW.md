# Club Run — visual and product-fidelity review

Completed 30 November 2026. Complete; independently reviewed with no production-blocking findings. Delivered for owner visual acceptance. This is the retained design-stage review; later owner authorization and actual Apple publication status are recorded in [PUBLICATION.md](../../PUBLICATION.md).

## Visual direction

The approved reference controls this revision. The same silver classic coupe, older driver, arm-out posture, warm glass clubhouse, palms, violet/pink coastal sky and wet amber/cyan/magenta reflections remain in one connected panorama. Four staggered phones and the five headline positions retain the reference's rhythm. The driver photograph returns in the watermark and review screens. The supporting rear view uses the same vehicle design and location.

Changes have specific purposes: coherent coupe/window/roof geometry improves physical realism; genuine native Vail screenshots replace invented controls; the closer driver crop restores the reference's subject emphasis; an official Apple bezel and rigid transforms preserve physical screen geometry. Archivo's consistent bold italic hierarchy and solid accent colors refine the approved typography. Decorative underlines and both fake-control-like callouts are removed. No separate explanatory strip or unsupported privacy guarantee is added.

The environment was reconstructed from the approved image with built-in OpenAI ImageGen. Local Real-ESRGAN enhanced the photographic plate. No UI or headline text was generated. Pillow/numpy perform compositing and typography; Xcode/XCTest/Simulator produce genuine UI. No Gemini service was used. Briefs are preserved in `source/photographic-briefs.md`.

## Product fidelity

| Panel | Genuine evidence | Exact scope |
| --- | --- | --- |
| 01 Face | Native Faces selection and actual rendered blur, registered from its screenshot | Same driver and source as panels 03 and 05; native selection handles are preserved |
| 02 Plate | Native Plates workflow, Redact effect and Black color | Actual black coverage over the fictional plate; no invented tool state |
| 03 Watermark | Add watermark → Edit text → “Confidential”; genuine Light style and placement/adjustment controls | User-created image watermark, distinct from subscription preview marking; no invented logo feature |
| 04 Metadata | Real Keep metadata / Remove metadata choices; Remove selected | Keep preserves supported source fields, not every original tag; Remove omits source location/details |
| 05 Review | Real Ready to share, Source metadata removed, Watermark added, Save and Share | Same blurred and watermarked driver photo; a real Save to Veil succeeded and its flattened JPEG is retained |

The plate demonstration is a separate rear photograph. The driver review does not claim to include a plate edit. No entitlement was mocked; capture sessions use isolated local test storage. All 34 application Swift files match the working project; only capture harnesses and fictional photo resources were changed in a temporary project copy. Signing was local ad hoc only. App project settings and existing owner changes are preserved.

## Validation

The five-feature native capture journey passed (one test, zero failures). The tighter driver capture and Save journey passed separately (one test, zero failures). No comprehensive regression suite was run. Raw captures, native logs, saved JPEG and provenance are in `captures/`. The real saved output is 960 × 1200 and contains no GPS field.

Each final panel is 1320 × 2868 RGB PNG with an embedded sRGB profile. The master is 6600 × 2868; panels are pixel-identical to its five corresponding crops. All four joins belong to the same continuous image. Full resolution and storefront previews are reviewed visually in addition to these checks. `validation.json` records dimensions, profiles, hashes and crop equality. Chrome also loaded every preview image and passed the search/product/phone sizing controls, reference-comparison toggle, and mobile page-overflow check; desktop/mobile evidence and `preview-validation.json` are retained.

## Independent review

A separate reviewer (`reviewer`, gpt-6.1-sol, medium effort) inspected the locked reference, comparison, panorama, storefront, all five full-resolution panels and saved JPEG. It reported no findings and no production-blocking visual or product inaccuracies. It independently confirmed the 34 app source hashes, exact sRGB master crops, both passing native journey logs, and the saved JPEG dimensions/hash/absence of GPS. It did not rerun the native journeys. The coordinator implemented, captured and performed final QA; no CTO or ADR was needed for this STANDARD artwork-only task.

Both download ZIPs pass CRC integrity checks. The working-art archive was extracted to a separate directory and rebuilt without repository-relative dependencies; all five panels, panorama, previews and comparison are pixel-identical to the delivered files. Evidence: `package-validation.json`.

## Review limits and owner action

The campaign is staged generated photography. Close inspection can still reveal synthetic material detail; no claim is made that this is a documentary photograph or a named production car. Native control microcopy needs product-page or full-resolution viewing; headlines carry the narrative at search size. Official frontal bezels use restrained rigid tilts rather than the reference's distorted perspectives.

Owner visual acceptance remains separate from technical validation. No live listing change, upload, release or merge was part of this original design-stage review. Later publication work follows the owner’s explicit authorization; see the current publication record.
