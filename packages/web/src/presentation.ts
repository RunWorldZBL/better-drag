import type { Bounds, Point } from '../../core/src/index.ts'
import type { WebDragOptions } from './types.ts'

/** Apply independent translate, leaving transform (including scale and rotate) untouched. */
export function presentation(element: HTMLElement, win: Window) {
  const { style } = element
  const translate = style.translate
  const touch = style.touchAction
  const focus = element.getAttribute('tabindex')
  let original: string[] | undefined
  let rendered: Point = { x: 0, y: 0 }
  let ownsFocus = false
  let ownsTouch = false
  let ownsPosition = false
  function release() {
    if (ownsPosition) style.translate = translate
    rendered = { x: 0, y: 0 }
    ownsPosition = false
    original = undefined
  }
  function draw(point: Point) {
    if (!point.x && !point.y) {
      release()
      return
    }
    if (!original) {
      const value = win.getComputedStyle(element).translate
      original = value === 'none' || !value ? [] : value.split(/\s+(?![^()]*\))/)
    }
    const offset = (v: number, unit?: string) => (unit ? `calc(${unit} + ${v}px)` : `${v}px`)
    style.translate = [offset(point.x, original[0]), offset(point.y, original[1]), original[2]]
      .filter(Boolean)
      .join(' ')
    rendered = point
    ownsPosition = true
  }
  function sync(options: WebDragOptions, enabled: boolean, point: Point) {
    const interactive = enabled && options.mode !== 'events'
    if (interactive && options.touchAction !== false) {
      style.touchAction =
        options.touchAction ??
        (options.axis === 'x' ? 'pan-y' : options.axis === 'y' ? 'pan-x' : 'none')
      ownsTouch = true
    } else if (ownsTouch) {
      style.touchAction = touch
      ownsTouch = false
    }
    if (interactive && options.keyboard !== false && focus === null && element.tabIndex < 0) {
      element.tabIndex = 0
      ownsFocus = true
    } else if ((!interactive || options.keyboard === false) && ownsFocus) {
      element.removeAttribute('tabindex')
      ownsFocus = false
    }
    if (!options.mode || options.mode === 'auto') draw(point)
    else release()
  }
  function bounds(options: WebDragOptions, point: Point): Bounds | undefined {
    if (typeof options.bounds === 'function') return options.bounds(element)
    if (options.bounds !== 'parent') return options.bounds
    const parent = element.parentElement
    if (!parent) return
    const rect = element.getBoundingClientRect()
    const area = parent.getBoundingClientRect()
    const pos = options.mode === 'controlled' ? point : rendered
    const left = area.left + parent.clientLeft - rect.left + pos.x
    const top = area.top + parent.clientTop - rect.top + pos.y
    return {
      left,
      top,
      right: left + Math.max(0, parent.clientWidth - rect.width),
      bottom: top + Math.max(0, parent.clientHeight - rect.height),
    }
  }
  return {
    bounds,
    draw,
    sync,
    destroy() {
      sync({ mode: 'events' }, false, rendered)
    },
  }
}
