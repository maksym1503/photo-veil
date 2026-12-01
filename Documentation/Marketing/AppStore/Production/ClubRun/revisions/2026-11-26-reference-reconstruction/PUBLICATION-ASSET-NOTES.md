# Asset preservation notes

The five approved exports are byte-identical to the owner-approved files. No design change accompanies publication. ZIP bundles remain local and are reproducible; they are not added to the public Git repository. Apple's standalone raw bezel is retained locally but excluded from Git. Completed Vail iOS UI mockup layers are included so the public editable composition still rebuilds without distributing that raw resource.

Native build/capture logs are losslessly archived as deterministic gzip files, with their original SHA-256 checksums in `captures/native-log-archives.json`; original local logs remain preserved. The font license notice has only trailing whitespace normalized.
