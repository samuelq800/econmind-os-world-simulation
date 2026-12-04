/** Display derivatives only. The full PNG and official-source links stay unchanged. */
export function countryScenePreview(
  file: string,
  base: string,
  original: string | undefined,
  width: number,
  pixelRatio: number,
  optimized: boolean,
) {
  if (!optimized || !/^(?:0[1-9]|[1-6]\d|70)\.png$/u.test(file)) {
    return original;
  }
  const variant = width * pixelRatio > 850 ? 1440 : 720;
  return `${base}assets/country-scene-preview-v1/${file.slice(0, 2)}-${variant}.webp`;
}
