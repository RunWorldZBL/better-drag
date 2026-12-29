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
