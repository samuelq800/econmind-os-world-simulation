import { describe, expect, it } from 'vitest';
import { countryScenePreview } from '../../apps/world-web/src/map-explorer/country-scene-preview.js';

describe('country display scene previews', () => {
  it('serves the calibrated mobile and desktop sizes and respects base paths', () => {
    expect(
      countryScenePreview('01.png', '/', '/original.png', 390, 2, true),
    ).toBe('/assets/country-scene-preview-v1/01-720.webp');
    expect(
      countryScenePreview('70.png', '/world/', '/original.png', 1440, 1, true),
    ).toBe('/world/assets/country-scene-preview-v1/70-1440.webp');
  });

  it('does not replace original artwork in dev or derive an unrecognized path', () => {
    for (const file of ['00.png', '71.png', '../54.png', '54.png?x=1']) {
      expect(
        countryScenePreview(file, '/', '/original.png', 390, 1, true),
      ).toBe('/original.png');
    }
    expect(
      countryScenePreview('54.png', '/', '/corrected.png', 1440, 1, false),
    ).toBe('/corrected.png');
  });
});
