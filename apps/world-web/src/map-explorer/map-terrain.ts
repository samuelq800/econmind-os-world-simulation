import { useEffect, useState } from 'react';
import terrainPreviewUrl from '../assets/map-display/asterra-terrain-overview.webp';
import terrainDetailUrl from '../assets/map-display/asterra-terrain-detail.webp';

export { terrainDetailUrl, terrainPreviewUrl };

// This threshold is in the map's original coordinate space, not CSS pixels.
// The projection and all interactive overlays retain their original dimensions.
export const TERRAIN_DETAIL_CAMERA_WIDTH = 1250;

/** Keep the overview visible during a detail download or if it fails. */
export function useTerrainArtwork(detailRequested: boolean) {
  const [detailReady, setDetailReady] = useState(false);

  useEffect(() => {
    if (!detailRequested || detailReady) return;
    const detail = new Image();
    detail.onload = () => setDetailReady(true);
    detail.src = terrainDetailUrl;
    return () => {
      detail.onload = null;
    };
  }, [detailRequested, detailReady]);

  return detailRequested && detailReady ? terrainDetailUrl : terrainPreviewUrl;
}
