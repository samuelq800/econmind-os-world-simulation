import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { publishPlayerPreviewUx } from './player-preview-ux.mjs';

const outputRoot = new URL('../apps/world-web/dist/', import.meta.url);
const sourceRoot = new URL(
  'season1-immersive/countries/assets/scenes/',
  outputRoot,
);
const previewRoot = new URL('assets/country-scene-preview-v1/', outputRoot);
const sizes = [
  { width: 720, quality: 80, maxBytes: 155_000 },
  { width: 1440, quality: 84, maxBytes: 315_000 },
];

async function encodeDisplayImage(source, width, quality, maxBytes) {
  const encode = (size, q) =>
    sharp(source)
      .resize({ width: size, withoutEnlargement: true })
      .webp({ quality: q, effort: 4 })
      .toBuffer();
  const originalWidth = (await sharp(source).metadata()).width;
  const target = Math.min(width, originalWidth);
  let data = await encode(target, quality);
  if (data.length <= maxBytes && data.length < source.length) return data;
  // Busy illustrations need fewer pixels instead of severe quality loss.
  const scaled = Math.min(
    target,
    Math.max(
      width < 720 ? 128 : width === 720 ? 384 : 760,
      Math.floor(target * Math.sqrt(maxBytes / data.length) * 0.93),
    ),
  );
  for (const q of [quality, quality - 12, quality - 24, 46]) {
    data = await encode(scaled, q);
    if (data.length <= maxBytes && data.length < source.length) return data;
  }
  throw new Error('DISPLAY_IMAGE_PREVIEW_BUDGET_EXCEEDED:' + width);
}

await publishPlayerPreviewUx(outputRoot);
await mkdir(previewRoot, { recursive: true });
let bytes = 0;
let atlasThumbnailBytes = 0;
for (let country = 1; country <= 70; country++) {
  const id = String(country).padStart(2, '0');
  // Use the published display alias after verified corrections, not the archive.
  const source = await readFile(new URL(id + '.png', sourceRoot));
  for (const { width, quality, maxBytes } of sizes) {
    const result = await encodeDisplayImage(source, width, quality, maxBytes);
    await writeFile(new URL(id + '-' + width + '.webp', previewRoot), result);
    bytes += result.length;
  }
  const thumbnail = await encodeDisplayImage(source, 256, 76, 24_000);
  await writeFile(new URL(id + '-256.webp', previewRoot), thumbnail);
  atlasThumbnailBytes += thumbnail.length;
}
if (atlasThumbnailBytes > 1_680_000)
  throw new Error('ATLAS_THUMBNAIL_TOTAL_BUDGET_EXCEEDED');
if (bytes > 33_000_000)
  throw new Error('COUNTRY_IMAGE_PREVIEW_TOTAL_BUDGET_EXCEEDED');
console.log(
  JSON.stringify({
    countryScenePreviews: 140,
    bytes,
    atlasThumbnails: 70,
    atlasThumbnailBytes,
  }),
);

// The old static entry points see the original art in dev and the derivative
// in the built site. Do not rewrite or republish the authoritative originals.
const immersive = new URL('season1-immersive/', outputRoot);
for (const relative of [
  ...[
    'academy',
    'cabinet',
    'clinic',
    'commons',
    'construction',
    'diplomacy',
    'exchange',
    'factory',
    'harbor',
    'power',
    'republic',
    'reserve',
    'treasury',
  ].map((name) => 'assets/' + name),
  ...['captain', 'finance', 'central_bank', 'industry', 'trade', 'social'].map(
    (name) => 'assets/journeys/' + name,
  ),
  'assets/lobby/season1-connected-world-globe',
]) {
  const original = await readFile(new URL(relative + '.png', immersive));
  const result = await encodeDisplayImage(original, 1440, 82, 390_000);
  await writeFile(new URL(relative + '.display-v1.webp', immersive), result);
  bytes += result.length;
}

const terrainOverview = await readFile(
  new URL(
    '../apps/world-web/src/assets/map-display/asterra-terrain-overview.webp',
    import.meta.url,
  ),
);
if (
  createHash('sha256').update(terrainOverview).digest('hex') !==
  '83fa7a313a3bfd3dc351f4b4700678093cefb3b977b898899253bc5ca2c3d4c4'
) {
  throw new Error('COUNTRY_SURROUNDINGS_DISPLAY_TERRAIN_HASH_MISMATCH');
}
await writeFile(
  new URL('assets/country-surroundings-v1.webp', outputRoot),
  terrainOverview,
);

// Derive only browser-facing artwork URLs in the built copies. Source JS and
// HTML (including the pinned branded pages) are untouched.
function replaceOne(source, before, after) {
  if (source.split(before).length !== 2)
    throw new Error('DISPLAY_ARTWORK_ANCHOR_MISMATCH:' + before);
  return source.replace(before, after);
}
async function derive(relative, transform) {
  const path = new URL(relative, immersive);
  await writeFile(path, transform(await readFile(path, 'utf8')));
}
await derive('game.js', (s) =>
  replaceOne(
    s,
    '<div class="world" aria-label="共和国互动地图">',
    '<div class="world" style="background-image:url(assets/republic.display-v1.webp)" aria-label="共和国互动地图">',
  ),
);
await derive('immersive.js', (s) => {
  const refs = /assets\/\$\{[^}]+\}\.png/gu;
  if ([...s.matchAll(refs)].length !== 5)
    throw new Error('IMMERSIVE_ARTWORK_REFERENCES_CHANGED');
  return s.replace(refs, (path) => path.replace(/\.png$/u, '.display-v1.webp'));
});
await derive('journey.js', (s) => {
  for (const anchor of [
    "role+'.png'",
    "[journeyRoom]+'.png'",
    'assets/journeys/${role}.png',
  ]) {
    if (!s.includes(anchor))
      throw new Error('JOURNEY_ARTWORK_REFERENCE_CHANGED');
    s = s.replaceAll(anchor, anchor.replace('.png', '.display-v1.webp'));
  }
  return s;
});
await derive('country-game.js', (s) =>
  replaceOne(
    s,
    'countries/${c().scene}',
    "../assets/country-scene-preview-v1/${countryScope}${innerWidth * devicePixelRatio > 850 ? '-1440.webp' : '-720.webp'}",
  ),
);
await derive('countries/countries.js', (s) => {
  s = replaceOne(
    s,
    'const asset=p=>new URL(p,base).href;',
    "const asset=p=>new URL(p,base).href;\nconst fastScene=()=>new URL('../../assets/country-scene-preview-v1/'+country.number+(innerWidth*devicePixelRatio>850?'-1440.webp':'-720.webp'),base).href;",
  );
  s = replaceOne(s, '${asset(country.scene)}', '${fastScene()}');
  s = replaceOne(
    s,
    '<img src="${asset(c.scene)}" alt="" loading="lazy">',
    `<img src="\${new URL('../../assets/country-scene-preview-v1/'+c.number+'-256.webp',base).href}" alt="" loading="lazy" decoding="async">`,
  );
  s = replaceOne(
    s,
    "src=asset(layer==='scene'?country.scene:country.detail)",
    "src=layer==='scene'?fastScene():asset(country.detail)",
  );
  s = replaceOne(
    s,
    '<img class="atlas-globe" src=',
    '<img class="atlas-globe" loading="lazy" decoding="async" data-src=',
  );
  s = replaceOne(
    s,
    'season1-connected-world-globe.png',
    'season1-connected-world-globe.display-v1.webp',
  );
  const open =
    "document.querySelector('#atlas-dialog').showModal();fillAtlas();";
  if (s.split(open).length !== 3)
    throw new Error('ATLAS_DIALOG_OPEN_ANCHORS_CHANGED');
  s = s.replaceAll(open, 'openAtlas();');
  return replaceOne(
    s,
    'function fillAtlas(){',
    "function openAtlas(){const dialog=document.querySelector('#atlas-dialog'),globe=dialog.querySelector('.atlas-globe');if(!globe.hasAttribute('src'))globe.src=globe.dataset.src;dialog.showModal();fillAtlas();}\nfunction fillAtlas(){",
  );
});
if (bytes + atlasThumbnailBytes > 41_000_000)
  throw new Error('DISPLAY_IMAGE_PREVIEW_TOTAL_BUDGET_EXCEEDED');
console.log(
  JSON.stringify({
    immersivePreviews: 20,
    totalDisplayImageBytes: bytes + atlasThumbnailBytes,
  }),
);
