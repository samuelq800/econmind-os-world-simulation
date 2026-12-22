# World display image loading, round 2

This is a static frontend candidate. It does not change World commands, admission, persistence, or release gates.

- Two display-only WebP renditions are built for all 70 country scenes from the final published UI aliases, including the verified corrections. Phones normally use the smaller image. The original overlay coordinates are unchanged.
- Immersive maps, rooms and journeys use separate WebP art. The atlas dialog does not request its globe until it opens.
- The legacy atlas paints the pinned small terrain overview. The partition still validates against the canonical terrain source hash. If the derivative is absent or invalid, the original verified PNG remains the fallback.
- Original source and branded HTML, PNGs, source archives and the existing World homepage artwork are left unchanged. Only the display URLs in five built copies of the legacy scripts are derived. Missing replacement anchors fail the build.
- The complete archive and the 1,000,000,000-byte publication artifact cap are still verified. Names `720` and `1440` represent the target maximum widths, not guaranteed dimensions.

## Reproduce

Build with the repository-pinned Node and pnpm versions using `pnpm --filter @econmind/world-web build`. Compare cold browser resource sizes on `/?atlas=explorer&country=54&view=scene`, `/season1-immersive/` and `/season1-immersive/countries/`. Open the atlas dialog and confirm only that action downloads the globe.
