// These are presentation-only derivatives. The dedicated continent view
// continues to use the full original images from continent-scene-urls.ts.
import central from '../assets/map-display/central-overview.webp';
import east from '../assets/map-display/east-overview.webp';
import northwest from '../assets/map-display/northwest-overview.webp';
import southwest from '../assets/map-display/southwest-overview.webp';

export const continentOverviewUrls: Readonly<Record<string, string>> = {
  'central.png': central,
  'east.png': east,
  'northwest.png': northwest,
  'southwest.png': southwest,
};
