import type { GesturePoint, GestureRect, GestureTransform } from './types.ts'

/** Rotate a point clockwise by degrees around an optional pivot (default 0,0). */
export function rotatePoint(
  point: GesturePoint,
  degrees: number,
  pivot: GesturePoint = { x: 0, y: 0 },
): GesturePoint {
  const angle = (degrees * Math.PI) / 180
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const dx = point.x - pivot.x,
    dy = point.y - pivot.y
  return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos }
}

/** Apply a similarity transform to a point. */
export function transformPoint(point: GesturePoint, transform: GestureTransform): GesturePoint {
  const { x, y } = rotatePoint(point, transform.rotation)
  return { x: x * transform.scale + transform.x, y: y * transform.scale + transform.y }
}

/** Compass direction of a handle on the initial unrotated rectangle. */
export type ResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

/** Independent logical-pixel limits. The two axes must admit the requested aspect ratio. */
export interface ResizeOptions {
  /** Preserve the starting ratio, or supply an explicit positive width/height. */
  aspectRatio?: boolean | number
  /** Keep the center fixed instead of fixing the opposite edge or corner. */
  fromCenter?: boolean
  /** Minimum width (0). */
  minWidth?: number
  /** Minimum height (0). */
  minHeight?: number
  /** Maximum width (unbounded). */
  maxWidth?: number
  /** Maximum height (unbounded). */
  maxHeight?: number
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value) || !Number.isFinite(min) || min < 0 || !(min <= max))
    throw new RangeError('Invalid or incompatible dimensions')
  return Math.min(max, Math.max(min, value))
}
function validateRect({ x, y, width, height }: GestureRect) {
  if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0)
    throw new RangeError('Invalid rectangle')
}

/** Resize from the starting rectangle and total displacement. Corners project onto the ratio diagonal. */
export function resizeRect(
  rect: GestureRect,
  handle: ResizeHandle,
  delta: GesturePoint,
  options: ResizeOptions = {},
): GestureRect {
  validateRect(rect)
  const {
    minWidth = 0,
    maxWidth = Infinity,
    minHeight = 0,
    maxHeight = Infinity,
    aspectRatio,
    fromCenter = false,
  } = options
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  const factor = fromCenter ? 2 : 1
  let width = rect.width + factor * sx * delta.x
  let height = rect.height + factor * sy * delta.y
  if (aspectRatio !== false && aspectRatio !== undefined) {
    const ratio = aspectRatio === true ? rect.width / rect.height : aspectRatio
    if (!Number.isFinite(ratio) || ratio <= 0 || minWidth < 0 || minHeight < 0)
      throw new RangeError('Invalid resize constraints')
    const projected =
      sx && sy ? (width * ratio + height) / (ratio * ratio + 1) : sx ? width / ratio : height
    height = clamp(
      projected,
      Math.max(minHeight, minWidth / ratio),
      Math.min(maxHeight, maxWidth / ratio),
    )
    width = height * ratio
  } else {
    width = clamp(width, minWidth, maxWidth)
    height = clamp(height, minHeight, maxHeight)
  }
  const x = rect.x + (rect.width - width) * (fromCenter ? 0.5 : (1 - sx) / 2)
  const y = rect.y + (rect.height - height) * (fromCenter ? 0.5 : (1 - sy) / 2)
  return { ...rect, x, y, width, height }
}

/** Compose in application order, applying first to an input point, then next. */
export function composeTransforms(
  first: GestureTransform,
  next: GestureTransform,
): GestureTransform {
  return {
    ...transformPoint(first, next),
    scale: first.scale * next.scale,
    rotation: first.rotation + next.rotation,
  }
}

/** Reverse a translation, rotation and nonzero uniform scale. */
export function inverseTransform(transform: GestureTransform): GestureTransform {
  const { x, y, rotation, scale } = transform
  if (!Number.isFinite(1 / scale) || !Number.isFinite(scale))
    throw new RangeError('Non-invertible scale')
  return {
    ...rotatePoint({ x: -x / scale, y: -y / scale }, -rotation),
    scale: 1 / scale,
    rotation: -rotation,
  }
}

/** Transform each member's center, size and clockwise rotation while retaining its metadata. */
export function transformGroup<T extends GestureRect & { rotation?: number }>(
  rects: readonly T[],
  transform: GestureTransform,
): Array<Omit<T, keyof GestureRect | 'rotation'> & GestureRect & { rotation: number }> {
  if (!Number.isFinite(transform.scale) || transform.scale < 0)
    throw new RangeError('Expected non-negative scale')
  return rects.map((rect) => {
    validateRect(rect)
    const center = transformPoint(
      { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
      transform,
    )
    const width = rect.width * transform.scale,
      height = rect.height * transform.scale
    return {
      ...rect,
      x: center.x - width / 2,
      y: center.y - height / 2,
      width,
      height,
      rotation: (rect.rotation ?? 0) + transform.rotation,
    }
  })
}

/** Snap parameters for axis-aligned rectangles. */
export interface AlignmentOptions {
  /** Maximum distance on either axis (6 logical pixels). */
  threshold?: number
  /** Desired separation between adjacent edges (0 logical pixels). */
  gap?: number
}

/** Snap each axis to its nearest guide. Ties prefer earlier targets. */
export function alignRect(
  rect: GestureRect,
  targets: readonly GestureRect[],
  options: AlignmentOptions = {},
): GestureRect {
  const { threshold = 6, gap = 0 } = options
  if (!Number.isFinite(threshold) || threshold < 0 || !Number.isFinite(gap) || gap < 0)
    throw new RangeError('Invalid alignment options')
  validateRect(rect)
  for (const target of targets) validateRect(target)
  function nearest(axis: 'x' | 'y', size: 'width' | 'height') {
    const start = rect[axis],
      length = rect[size]
    let result = start,
      best = Infinity
    for (const target of targets) {
      const first = target[axis],
        last = first + target[size]
      for (const guide of [
        first,
        last - length,
        first + (target[size] - length) / 2,
        first - gap - length,
        last + gap,
      ]) {
        const distance = Math.abs(start - guide)
        if (distance <= threshold && distance < best) {
          result = guide
          best = distance
        }
      }
    }
    return result
  }
  return { ...rect, x: nearest('x', 'width'), y: nearest('y', 'height') }
}

/** Split-pane size limits, as a shared value or per-pane array. */
export interface SplitOptions {
  /** Minimum length of each pane (0). */
  min?: number | readonly number[]
  /** Maximum length of each pane (unbounded). */
  max?: number | readonly number[]
}

/** Move the divider after index by delta, preserving the total and all nonadjacent sizes. */
export function resizeSplit(
  sizes: readonly number[],
  index: number,
  delta: number,
  options: SplitOptions = {},
): number[] {
  const left = sizes[index],
    right = sizes[index + 1]
  if (
    !Number.isInteger(index) ||
    left === undefined ||
    right === undefined ||
    sizes.some((value) => !Number.isFinite(value) || value < 0)
  )
    throw new RangeError('Invalid divider or sizes')
  function limit(values: SplitOptions['min'], i: number, fallback: number) {
    const value = typeof values === 'number' ? values : values?.[i]
    if (value === undefined) return fallback
    if (value < 0 || !Number.isFinite(value)) throw new RangeError('Invalid split limit')
    return value
  }
  const total = left + right
  const lower = Math.max(
    limit(options.min, index, 0),
    total - limit(options.max, index + 1, Infinity),
  )
  const upper = Math.min(
    limit(options.max, index, Infinity),
    total - limit(options.min, index + 1, 0),
  )
  const result = [...sizes]
  const size = clamp(left + delta, lower, upper)
  result[index] = size
  result[index + 1] = total - size
  return result
}
