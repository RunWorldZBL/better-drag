# Drag, drop and sort

The Web entry is `better-drag/dnd`. The optional `better-drag/dnd/model` entry exports pure TypeScript geometry and array operations for native, canvas and state-driven consumers. Neither entry reads browser globals during import.

## Reorder or transfer

```ts
import { sortable } from 'better-drag/dnd'

export function bindColumns() {
  const handles = [...document.querySelectorAll<HTMLElement>('[data-column]')].map(column =>
    sortable(column, {
      group: 'tasks',
      items: '[data-task]',
      selected: row => row.matches('[aria-selected=true]'),
      copy: event => event.altKey,
      accept: ({ from, to, items, copy }) =>
        from === to && !copy || to.children.length + items.length <= 6,
    })
  )
  return () => {
    for (const handle of handles) handle.destroy()
  }
}
```

For a single list call `sortable(container)`. Direct HTML children are sortable, including those added later. A selector limits eligible children. Unnamed lists are isolated. Use the same named group on both sides of a transfer. A selected row brings the other selected rows in DOM order. A `copy` predicate sees the final pointer-up or keyboard drop event. Holding or releasing Alt just before dropping can change the action. The target checks `accept` against that final action, including a previously blocked gap. Provide `clone` when copies need fresh business IDs or event listeners. Default deep DOM copies strip HTML IDs. If you use `cloneNode(true)` inside a custom factory, keep the source element order while assigning new IDs so the library can remove copied handle overrides. A factory that changes the tree should build fresh elements with their own styles and focus attributes.

`layout` accepts vertical (default), horizontal, grid or tree. Grid uses left-to-right rows in DOM order. For nonvirtual lists, default pointer insertion checks current row geometry in DOM order until the gap is known. For custom flows supply `insert(point, rects)`, which receives a fresh snapshot of all eligible rendered rows on each pointer update. All positions are client coordinates in CSS pixels. A gap index refers to the target **before** removal, from zero to the total row count inclusive.

During controlled pointer sorting, default vertical, horizontal and grid layouts collect eligible children in progressively larger batches, stopping once the gap is known. A gap near the end can still require the entire list. Each update starts a fresh scan so changes to selectors, order and layout take effect immediately. Automatic placement keeps the complete row snapshot for validation, including while a drop is pending. Trees, custom `insert`, `accept` or `placeholder` callbacks and keyboard navigation also keep the full sequence.

## State and virtual windows

```ts
import { sortable, transfer } from 'better-drag/dnd'

export function bindWindow(viewport: HTMLElement, renderWindow: (data: readonly number[]) => void) {
  let data = Array.from({ length: 10000 }, (_, i) => i)
  renderWindow(data)
  return sortable(viewport, {
    items: '[data-index]',
    virtual: { count: () => data.length, size: 40 },
    onDrop({ indices, index }) {
      data = transfer(data, indices, data, index).target
      renderWindow(data)
    }
  })
}
```

Use `mode: 'controlled'` for React or other state-owned lists. Virtual lists always use this mode. Each rendered row needs a zero-based absolute `data-index` or a `virtual.index` lookup. Render a full-size spacer and position visible rows inside the scrolling container. Use a number for constant size or an offset function over boundaries zero through count for variable sizes. Vertical and horizontal windows use the container's own scroll position. Source indices survive row recycling. Keep offscreen selection in application state. The built-in selector covers rendered rows. Each selected index must be unique and within the current count. Recycled row elements do not replace the original absolute indices.

A flattened tree stores preorder rows with nonnegative integer `data-depth`, starting at zero. Each row may descend at most one level from the preceding row. The built-in tree layout needs the entire preorder sequence to identify descendants. For a windowed tree, use a vertical virtual list and apply tree rules in your data model. Descendants travel with their root. Horizontal travel adjusts depth within one tree. On transfer to another tree, the pointer position requests indentation, clamped to a valid parent without capturing the following branch. A gap inside the moving branch is rejected. Style indentation from the depth attribute or render your own controlled tree. The default step is 24 px.

## Standalone zones and files

```ts
import { draggable, dropZone, fileDrop } from 'better-drag/dnd'

export function bindDrop(card: HTMLElement, tray: HTMLElement, showLocalNames: (files: readonly File[]) => void) {
  const source = draggable(card)
  const target = dropZone(tray, {
    accept: ({ item }) => !item.hasAttribute('aria-disabled'),
    onDrop: ({ item }) => tray.append(item)
  })
  const files = fileDrop(tray, {
    accept: file => file.type.startsWith('image/'),
    onFiles: accepted => showLocalNames(accepted)
  })
  return () => {
    source.destroy()
    target.destroy()
    files.destroy()
  }
}
```

Standalone zones deliver proposals and leave application changes to the callback. File drops use browser DataTransfer files only. No file contents are read or uploaded. Supply an ordinary file input for touch and keyboard devices.

## Touch handles in scrollable lists

Place a grip inside each row, for example `<span class="grip" aria-hidden="true">⠿</span>`. Give it a visible hit area using `display: inline-block` and a suitable size.

```ts
import { sortable } from 'better-drag/dnd'

export function bindColumn(column: HTMLElement) {
  return sortable(column, { touchHandle: '.grip' })
}
```

A finger can scroll the column over the row text and drag from the grip. Mouse, pen and keyboard still use the whole row. Better Drag sets `touch-action` only on the grip and adds no extra tab stop for it. Keep native scrolling enabled on the row and its ancestors.

For `const list = bindColumn(column)`, release the binding with `list.destroy()` on unmount. Both `sortable` and `draggable` accept `touchHandle`. A nonempty CSS selector matches the item or its descendants independently of `handle`. For example, `{ handle: '.title', touchHandle: '.grip' }` uses the title for mouse, pen and keyboard, and the grip for touch. Omitting `touchHandle` or calling `list.update({ touchHandle: null })` shares `handle` across inputs, defaulting to the whole item. Changing the class or data attributes on existing elements reassigns the grip on the next DOM mutation delivery. Use `list.update(...)` when external application state changes which items may be dragged. With `touchAxis: 'x'` the grip permits vertical scrolling. With `touchAxis: 'y'` it permits horizontal scrolling.

## Input, feedback and cancellation

- Use a `handle` selector for interactive rows. Dragging defaults to the whole item. Mouse, touch and pen thresholds are 3, 6 and 2 px. Set `touchAxis` to x or y to require that initial direction and preserve perpendicular scrolling. Additional contacts are ignored.
- Focus a row or handle. Space or Enter picks up and drops. Arrows move the gap, Home and End jump, Ctrl plus arrows cycles matching destinations. In trees Left and Right adjust depth. Escape cancels. Tab cancels and lets focus move on.
- Default pointer collision honors the topmost visible target. Choose overlap, closest or a scoring function returning a number or null. Nearest scrollable ancestors consume edge scrolling first, up to 720 px/s within 40 px. Set `autoScroll: false` to disable.
- The preview and insertion marker are inert fixed overlays under the document body. Style `[data-bd-preview]` and `[data-bd-placeholder]` in your application. The latter needs a background color to be visible. Both accept factories returning detached nodes or false to disable. The built-in marker can stay mounted while moving within one list. When CSS transitions have a duration or delay, the library replaces the marker so the new gap appears immediately. A custom placeholder factory runs for each accepted preview update, after the previous marker is removed.
- The source receives `onStart`, then `onMove(drag, proposal)` with null for a miss or veto. The target checks `accept` and receives `onDrop` before automatic mutation. A return value of false, an exception or a rejected promise cancels. Async handlers can observe `signal`. Automatic placement checks row identity, order and tree depths in both containers. A structural change while awaiting approval cancels with `stale`, even if the same DOM nodes remain attached. No speculative reorder is applied. The application owns rollback of its own side effects.
- The source receives either `onEnd` or `onCancel`. The latter includes a reason, press position and any error. If selection or virtual lookup throws during activation, `onCancel` reports `error` even before `onStart`. The selection may be incomplete. The document is ready for another drag before either terminal callback runs. The document serializes drag sessions, including pending acceptance. Each binding supports `cancel()`, `update(patch)`, `disable()`, `enable()` and `destroy()`. Cancel or destroy pending work on unmount.

## Reproduce

Run `node --test tests/dnd-model.test.ts` and `node tools/test-dnd.mjs` with the repository Node version. Chrome tests use pointer and keyboard input, CDP touch and pen emulation, a local test file and a recycling window. Physical devices, OS file managers and other browser engines need separate checks.
