# World map display derivatives

These WebP files are display-only and do not replace the pinned world terrain,
continent artwork, source publication, or any map geometry.

- The full-world overview uses a 1200 × 600 terrain thumbnail. At a closer
  zoom, it loads a 1774 × 887 detail bitmap without discarding the thumbnail
  before the request succeeds.
- The explorer's four continent overlays use 1050 × 700 WebP thumbnails. The
  standalone continent gallery still uses the original PNGs.

Regenerate from this directory with ImageMagick:

```sh
magick ../asterra-satellite-terrain-v8.png -resize '1200x600!' -strip -define webp:method=6 -quality 86 asterra-terrain-overview.webp
magick ../asterra-satellite-terrain-v8.png -strip -define webp:method=6 -quality 90 asterra-terrain-detail.webp
for continent in central east northwest southwest; do
  magick "../continent-scenes/$continent.png" -resize '1050x700!' -strip -define webp:method=6 -quality 84 "$continent-overview.webp"
done
```
