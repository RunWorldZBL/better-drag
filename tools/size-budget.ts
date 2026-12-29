// Bytes after minification and gzip at level 9. Each entry is measured independently.
export const gzipLimits = {
  '.': 10240,
  'better-drag.min.js': 10240,
  './core': 6144,
  './web': 9728,
  './react': 10240,
  './vue': 10240,
  './gestures': 6656,
  './gestures/model': 5632,
  './dnd': 9216,
  './dnd/model': 1792,
  './async': 1536,
  './devtools': 7168,
  './full': 26624,
  'better-drag.full.min.js': 26624,
  './react-native': 11776,
}

export function checkSize(measured: Record<string, { gzip: number }>) {
  for (const [key, { gzip }] of Object.entries(measured)) {
    if (!Object.hasOwn(gzipLimits, key)) throw Error(`Unbudgeted entry ${key}`)
    const limit = gzipLimits[key as keyof typeof gzipLimits]
    if (!Number.isInteger(gzip) || gzip <= 0 || gzip > limit)
      throw Error(`${key} gzip size ${gzip} exceeds the ${limit} byte budget`)
  }
  for (const key of Object.keys(gzipLimits))
    if (!Object.hasOwn(measured, key)) throw Error(`Missing entry ${key}`)
}

// The final .tgz is measured after compression, independently of consumer bundles.
export function checkPackageSize(packBytes: number) {
  const limit = 70_000
  if (!Number.isInteger(packBytes) || packBytes <= 0 || packBytes > limit)
    throw Error(`Expected an npm tarball of 1–${limit} bytes, got ${packBytes}`)
}

// Recorded before standalone scripts moved out of npm. The two .min.js rows
// describe browser builds. Like the ESM entries, they overlap and are never summed.
const baseline = {
  version: '1.1.0-dev.0',
  source:
    'https://github.com/RunWorldZBL/better-drag-docs/blob/0fe4a5ee60b1c69e4c639c140dc1a92bc21170e3/vendor/artifact.json',
  packageBytes: 139_041,
  gzip: {
    '.': 9049,
    'better-drag.min.js': 9085,
    './core': 5310,
    './web': 8574,
    './react': 8843,
    './vue': 9221,
    './gestures': 6655,
    './gestures/model': 4701,
    './dnd': 8148,
    './dnd/model': 1292,
    './async': 1205,
    './devtools': 6242,
    './full': 24742,
    'better-drag.full.min.js': 24667,
    './react-native': 10074,
  } satisfies Record<keyof typeof gzipLimits, number>,
}

export function sizeReport(current: {
  packageBytes: number
  sizes: Record<string, { gzip: number }>
}) {
  checkPackageSize(current.packageBytes)
  checkSize(current.sizes)
  const compare = (before: number, after: number) => ({ before, after, delta: after - before })
  return {
    baseline: baseline.version,
    source: baseline.source,
    tarball: compare(baseline.packageBytes, current.packageBytes),
    entries: Object.entries(current.sizes).map(([entry, { gzip }]) => ({
      entry,
      ...compare(baseline.gzip[entry as keyof typeof gzipLimits], gzip),
    })),
  }
}
