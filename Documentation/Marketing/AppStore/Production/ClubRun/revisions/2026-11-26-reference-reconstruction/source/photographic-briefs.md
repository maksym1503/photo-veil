# Reference reconstruction production briefs

The attached reference at `../../../references/club-run-target-reference.png` is the locked visual direction. No prior Club Run scene is used as the background.

## Pass 1 — continuous environmental plate
Built-in OpenAI imagegen, image-to-image with the approved reference. Remove all devices, UI, typography, selection graphics and decorative callouts. Preserve silver classic coupe, same older curly-grey-haired driver leaning his arm from the driver window, coastal modern glass nightclub, palm trees, magenta/violet dusk, skyline and wet reflective pavement. Correct coherent windshield, roof pillars, door window, mirror, front wheel and hood. Maintain amber/pink/cyan photographic lighting. Reconstruct framing at 2.30:1 rather than stretch the original. Reserve title and device zones. Output `environment.png`.

## Pass 2 — supporting rear photograph
Built-in OpenAI imagegen, using Pass 1 as image reference. Rear view of same silver classic coupe, same nightclub forecourt and lighting. Portrait 4:5 framing with a conventional fictional CLUB 74 plate, silver rim, no UI or redaction. The plate is detected and redacted by real Vail controls afterward. Output `rear-source.png` and native-import JPEG `rear.jpg`.

## Postproduction
Local Real-ESRGAN x4plus enhances only the photographic environment before final resampling. Genuine screenshots are never passed to image generation or neural upscaling. Headlines use bundled OFL Archivo with consistent bold italic hierarchy, restrained solid magenta/cyan emphasis, no decorative strokes. Handsets use Apple's iPhone 17 Pro silver portrait bezel, screen aperture at (72,69), 1206 × 2622; the complete mockup is uniformly scaled and rigidly rotated. No screen stretching or redrawing.

Tools used: built-in OpenAI ImageGen (reference-based photographic editing), local Real-ESRGAN x4plus, Pillow/numpy, and Xcode/XCTest/Simulator. No Gemini service was used. No provider registration, live listing change or upload was initiated.
