# Club Run publication — November 30, 2026

> **Preparation snapshot.** The state below records the initial November 30 preparation and blockers. The owner subsequently authorized the 40-minute native CI budget and continued release. See [PR #8](https://github.com/maksym1503/photo-veil/pull/8) for the latest protected-check, signing, Apple submission and live-publication handoff. Design approval remains final.

**Design approved; all five assets uploaded, processed, attached and ordered in version 1.1.1. Not yet submitted or publicly live.**

App: **Blur, Watermark & Metadata** · Bundle `com.maksym1503.veil` · ASC `6822230720`.

## Authoritative Apple state and path

Version **1.1** (`b5740f44-75ba-40d4-9f83-5aed1f8c98d8`) is READY_FOR_SALE / READY_FOR_DISTRIBUTION, with automatic release. Its two historical review submissions are COMPLETE; none is active. Its English localization originally had one large Dynamic Island screenshot gallery, with five legacy screenshots and no other localization/device override.

Apple's [Asset Library review workflow](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-assets-from-asset-library) permits standalone asset review after an approved app exists. However, asset approval does not make a released version's screenshot placements editable. The public placement API rejected attaching an approved-scope screenshot to live 1.1 with “Creating a placement is not permitted in AppStoreVersion's current state.” No live screenshot was deleted or changed. [Apple's screenshot management guidance](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets) limits screenshot edits to editable version states, distinct from live creative-header replacement.

The smallest authorized version update is **1.1.1 (build 10)**. Created version `e9f72612-b2ec-4005-9418-f0e62b326f9b`, PREPARE_FOR_SUBMISSION, **AFTER_APPROVAL** automatic public release. Existing 1.1 description, keywords, support URL and promotional text were copied unchanged. Only the required What's New entry states that the App Store screenshots were updated and app functionality is unchanged. Existing private review contact details remain complete; they are not recorded in this repository.

## Screenshot read-back

All five exact approved PNGs uploaded as **APP_SCREENSHOTS_AND_PREVIEWS**, processed successfully, and are assigned to English `en-US` localization `78061646-d885-4bac-b4af-7235dd6015e8`. Their placement group is **IPHONE_DYNAMIC_ISLAND_LARGE_PROFILE** (1320 × 2868), compatible with Apple's [screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications). Required smaller sizes use Apple's documented fallback scaling. The app is iPhone-only; no iPad screenshots or invented iPad UI were added.

Their exact 01–05 sequence was set with the placement-ordering API and independently read back. Copied legacy placements were removed only from the new draft; the old library images and live version remain intact. The new draft has exactly five screenshot placements, no alternate device-size override, and only the intended English localization. Apple’s screenshot read-back reports COMPLETE for all five; its source MD5 checksums match the approved files. Full-size images were downloaded from Apple’s CDN and visually inspected as an [Apple-delivered gallery preview](publication/2026-11-30/apple-delivered-gallery-preview.png). Preflight reports only one blocking issue: no build attached. Upload IDs and receipts are preserved in [publication evidence](publication/2026-11-30/approved-asset-uploads.json); the [final placement read-back](publication/2026-11-30/new-version-placements-final.json) records the approved IDs and order.

## Signing and protected workflow

The existing distribution identity/profile remain present, but its dedicated local signing keychain is locked. macOS rejected the saved signing-keychain credential (errSecAuthFailed, -25293). No password was printed, no replacement certificate/profile or provider was created, and no functionality/monetization/backend change was made. Owner was asked to unlock the existing keychain locally, never to send a password in chat. Until access is restored, build 10 cannot be signed/uploaded, attached or submitted. Version 1.1 remains live with its prior gallery, independently confirmed through Apple’s public US lookup (five legacy screenshots).

Repository branch: `release/club-run-approved-20261130`. Only approved artwork, approval/status documentation and the unavoidable project version/build values are changed. Protected checks and PR/merge state are recorded below when available. Branch protections must not be bypassed.

## Completion status

- Approved design: recorded permanently in [APPROVAL.md](APPROVAL.md), including SHA-256 hashes.
- Assets: all five processed and placed in the exact sequence; draft configuration verified.
- Binary: build 10 not signed/uploaded yet; existing-keychain access is required.
- Apple review: not submitted; do not describe the new set as waiting for review or approved by Apple.
- Public visibility: **not live**; current public version 1.1 is unchanged.
- Publication is authorized: after keychain access, use the existing distribution identity/profile, validate only the required release artifact/submission, attach the processed build, submit the version, and retain AFTER_APPROVAL release.
