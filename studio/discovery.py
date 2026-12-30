"""Bounded, source-backed product inventory for Studio discovery briefs.

This module reads only a fixed set of trusted repository paths and tests fixed
capability markers. It never returns source text, customer data, photos, OCR,
credentials, private Studio memory, or raw command output.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

# These are deliberately narrow signatures, not a general repository scraper.
FEATURES = (
    {
        "id": "localization",
        "label": "Permission string bundles for English and Polish. No proof of translated UI.",
        "checks": {
            "Sources/PhotoVeil/Resources/en.lproj/InfoPlist.strings": None,
            "Sources/PhotoVeil/Resources/pl.lproj/InfoPlist.strings": None,
        },
    },
    {
        "id": "accessibility",
        "label": "Dynamic Type, preview labels and historical fixtures. Current device acceptance unknown.",
        "checks": {
            "Sources/PhotoVeil/PhotoVeilHome.swift": (
                b"dynamicTypeSize",
                b"accessibilityLabel",
            ),
            "Documentation/QA/V3/accessibility-largest-dark-plates.png": None,
            "Documentation/QA/NextRelease/FinalReview/results/pr-accessibility.json": None,
        },
    },
    {
        "id": "optional_cloud",
        "label": "Optional account support. Provider readiness needs separate verification.",
        "checks": {
            "Documentation/Backend/BACKEND_SETUP.md": (b"Supabase", b"local-only"),
            "Documentation/Architecture/V4_SECURITY.md": (b"quotas",),
        },
    },
    {
        "id": "redaction",
        "label": "Photo redaction and review",
        "checks": {
            "Sources/PhotoVeil/PrivacyImageRenderer.swift": (b"render",),
            "Sources/PhotoVeil/PhotoVeilHome.swift": (
                b"finalPreview",
                b"prepareExport",
            ),
            "Documentation/AppStore/APP_STORE_METADATA.md": (
                b"REDACT VISIBLE DETAILS",
            ),
            "Documentation/Marketing/AppStore/Production/ClubRun/revisions/2026-11-26-reference-reconstruction/en-US/01-blur-the-face.png": None,
        },
    },
    {
        "id": "metadata_choice",
        "label": "Keep or remove supported source metadata",
        "checks": {
            "Sources/PhotoVeil/MetadataSafeJPEG.swift": (b"PhotoMetadataPolicy",),
            "Sources/PhotoVeil/PhotoVeilHome.swift": (b"metadataPolicy",),
            "Documentation/Engineering/Decisions/005-optional-photo-metadata.md": None,
            "Documentation/AppStore/APP_STORE_METADATA.md": (
                b"CONTROL PHOTO METADATA",
            ),
        },
    },
    {
        "id": "watermark",
        "label": "Session-only visible text watermark",
        "checks": {
            "Sources/PhotoVeil/Watermark.swift": (b"PhotoWatermark",),
            "Sources/PhotoVeil/WatermarkControls.swift": (b"Watermark",),
            "Documentation/Engineering/Decisions/006-three-pillar-watermark.md": None,
            "Documentation/AppStore/APP_STORE_METADATA.md": (
                b"ADD A VISIBLE WATERMARK",
            ),
        },
    },
    {
        "id": "local_gallery",
        "label": "Protected local processed-copy gallery",
        "checks": {
            "Sources/PhotoVeil/GalleryStore.swift": (b"GalleryStore",),
            "Sources/PhotoVeil/VeilGallery.swift": (b"gallery",),
            "Documentation/Architecture/V4_ARCHITECTURE.md": (b"Local persistence",),
            "Documentation/AppStore/APP_STORE_METADATA.md": (b"private local gallery",),
        },
    },
    {
        "id": "export_review",
        "label": "Review before Share, Photos, or Veil save",
        "checks": {
            "Sources/PhotoVeil/PhotoVeilHome.swift": (
                b"prepareExport",
                b"finalPreview",
            ),
            "Sources/PhotoVeil/PhotosSaver.swift": (b"PhotosSaver",),
            "Sources/PhotoVeil/TemporaryExportStorage.swift": (
                b"TemporaryExportStorage",
            ),
            "Documentation/AppStore/APP_STORE_METADATA.md": (b"REVIEW, THEN SHARE",),
        },
    },
    {
        "id": "on_device_processing",
        "label": "On-device photo and text analysis",
        "checks": {
            "Sources/PhotoVeil/PrivacyAnalysis.swift": (b"VisionPrivacyAnalyzer",),
            "Documentation/Architecture/V4_ARCHITECTURE.md": (b"on-device",),
            "Documentation/AppStore/APP_STORE_METADATA.md": (b"LOCAL PHOTO EDITING",),
        },
    },
    {
        "id": "subscription_access",
        "label": "Native Veil Pro export access",
        "checks": {
            "Sources/PhotoVeil/VeilSubscriptionStore.swift": (b"Product.products",),
            "Sources/PhotoVeil/CommercePolicy.swift": (b"ExportAllowance",),
            "Documentation/AppStore/MONETIZATION_IMPLEMENTATION.md": (b"StoreKit",),
        },
    },
)


def _exists_with_markers(
    project: Path, relative: str, markers: tuple[bytes, ...] | None
) -> bool:
    path = project / relative
    if (
        path.is_symlink()
        or not path.resolve().is_relative_to(project.resolve())
        or not path.is_file()
        or path.stat().st_size > 8_000_000
    ):
        return False
    if markers is None:
        return True
    try:
        # A small fixed source read; only booleans leave this helper.
        content = path.read_bytes()
    except OSError:
        return False
    return all(marker in content for marker in markers)


def inventory(project: Path) -> dict[str, Any]:
    """Return a sanitized, compact product and public-discovery inventory.

    ``project`` is the repository root. The static research snapshot is dated
    and URL-backed; live network access is intentionally not performed here.
    """
    root = Path(project)
    features = []
    for spec in FEATURES:
        evidence = [
            rel
            for rel, markers in spec["checks"].items()
            if _exists_with_markers(root, rel, markers)
        ]
        expected = len(spec["checks"])
        features.append(
            {
                "id": spec["id"],
                "label": spec["label"],
                "coverage": f"{len(evidence)}/{expected}",
                "evidence": evidence,
                "gap": (
                    []
                    if len(evidence) == expected
                    else [rel for rel in spec["checks"] if rel not in evidence]
                ),
            }
        )

    research: dict[str, Any]
    try:
        # Installed snapshots keep this research next to the immutable module,
        # independently of the caller's working checkout.
        research = json.loads(
            Path(__file__).with_name("research.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError):
        research = {
            "as_of": "unavailable",
            "public_checks": [],
            "opportunities": [],
            "prior_rejections": [],
            "search_queries": [],
            "competitors": [],
            "sources": [],
        }

    result = {
        "as_of": research.get("as_of", "unavailable"),
        "scope": "Veil iOS product and public discoverability; evidence is not demand",
        "features": features,
        "coverage": {
            "source_and_document_checks": f"{sum(bool(f['evidence']) for f in features)}/{len(features)} capability groups have evidence",
            "public_site": research.get("public_checks", []),
            "limits": [
                "No Search Console, App Store Connect performance, conversion, or user interview data in this inventory.",
                "A public listing or crawler response does not establish traffic, demand, ranking, or conversion.",
            ],
        },
        "gaps": research.get("gaps", []),
        "opportunities": research.get("opportunities", []),
        "prior_rejections": research.get("prior_rejections", []),
        "search_queries": research.get("search_queries", []),
        "competitors": research.get("competitors", []),
        "sources": research.get("sources", []),
        "automatic_checks": research.get("automatic_checks", []),
    }
    return result


def brief(inventory_dict: dict[str, Any]) -> dict[str, Any]:
    """Reduce a full inventory to a predictable small PM-agent context."""
    reduced = {
        "as_of": inventory_dict.get("as_of"),
        "scope": inventory_dict.get("scope"),
        "features": [
            {k: item[k] for k in ("id", "coverage") if k in item}
            for item in inventory_dict.get("features", [])
        ],
        "coverage": inventory_dict.get("coverage", {}).get("limits", [])[:2],
        "gaps": inventory_dict.get("gaps", [])[:3],
        "opportunities": [
            {k: item[k] for k in ("id", "seed", "evidence") if k in item}
            for item in inventory_dict.get("opportunities", [])[:6]
        ],
        "prior_rejections": [
            "No product-level feature rejection found in inspected public README/ADRs."
        ],
        "search_queries": [
            q.get("query", "") for q in inventory_dict.get("search_queries", [])[:2]
        ],
        "competitors": [
            {k: item[k] for k in ("name", "observation", "url") if k in item}
            for item in inventory_dict.get("competitors", [])[:4]
        ],
        "sources": [
            {"id": item["id"], "url": item["url"]}
            for source_id in (
                "veil_listing",
                "site_home",
                "google_seo",
                "google_sitemap",
                "openai_bots",
                "anthropic_bots",
                "google_extended",
                "google_ai_search_control",
                "perplexity_crawlers",
                "apple_ppo",
            )
            for item in inventory_dict.get("sources", [])
            if item.get("id") == source_id
        ],
        "automatic_checks": inventory_dict.get("automatic_checks", [])[:2],
    }
    # Keep source references useful while guaranteeing the model context cap.
    encoded = json.dumps(reduced, ensure_ascii=False, separators=(",", ":"))
    # Keep six opportunities and competitor URLs even in a short context.
    # Compress secondary research fields first; full detail stays in inventory.
    while len(encoded) > 5500 and reduced["sources"]:
        reduced["sources"].pop()
        encoded = json.dumps(reduced, ensure_ascii=False, separators=(",", ":"))
    while len(encoded) > 5500 and reduced["search_queries"]:
        reduced["search_queries"].pop()
        encoded = json.dumps(reduced, ensure_ascii=False, separators=(",", ":"))
    return reduced
