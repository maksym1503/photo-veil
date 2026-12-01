# Editable reconstruction sources

From this revision directory, run `python3 source/render.py`, then `python3 source/validate.py`. Python dependencies are listed in `requirements.txt`.

`layout.json` controls all headline text, sizes, colors, positions and rigid device transforms. `environment.png` is the reference-led photographic edit; `environment-4x.png` is its local Real-ESRGAN enhancement. `approved-reference.png` is a byte-identical copy of the owner reference, included so rebuilding the comparison requires no external path. `driver.jpg`, `rear.jpg` and `clubhouse.jpg` are the native input photographs.

All five authentic screenshots are in `../captures/`. `prepare_hero.py` extracts the genuine first-state face blur and selection handles for registration back onto the shared environment. Its feathering affects only the compositing boundary, not Vail's privacy effect. `native-driver-output.png` is the genuine native renderer result; `../captures/saved-driver-output.jpg` is the actual Save to Veil output.

Capture harnesses extend the repository's existing PhotoVeilUITests in a temporary project copy. Replace only that copy's release-owned-sample, two-people-car and marketing-coast fictional fixtures with the supplied driver, rear and clubhouse JPEGs. Set the simulator appearance to Dark, use a matching iPhone 17 Pro, and run only the named capture method. App functionality and monetization are unchanged. Capture logs and provenance are retained.

Archivo is licensed under the included SIL OFL. The iPhone 17 Pro Silver portrait bezel comes from Apple's product bezel resources, used for a Vail iOS UI mockup under Apple's resource license: https://developer.apple.com/design/resources/#product-bezels. Native screenshots are fitted into the exact 1206 × 2622 aperture at (72,69) of the 1350 × 2760 resource, then scaled uniformly with the complete handset.

Public Git sources use completed native Vail iOS device mockup layers in `phones/`. The original standalone Apple bezel is not redistributed; authorized designers may obtain it from Apple. The local licensed resource is preserved outside the Git index. Both source paths reproduce the same approved artwork.
