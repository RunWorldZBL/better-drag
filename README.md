![Better Drag](docs/brand/cover.png)

# Better Drag

[简体中文](README.zh-CN.md) · [Website and examples](https://github.com/RunWorldZBL/better-drag-docs) · [Design decisions](docs/project/README.md) · [Performance](docs/performance.md) · [MIT](LICENSE) · [Acceptance tracker](docs/project/traceability.md)

Move any element with a pointer or keyboard. Add constraints, momentum, multi-touch gestures or sorting when the interaction calls for them. You supply the markup, drawing and application state. Written in TypeScript. The core has **no runtime dependencies**. No telemetry.

## Try a drag

This is a **private development preview**. Download the package from the matching documentation version or build it from this checkout. In a consuming app, install the archive from its local path.

```sh
npm install ./better-drag-1.0.0-dev.3.tgz
```

```ts
import { drag } from 'better-drag'

const tile = document.createElement('button')
tile.textContent = 'Move me'
document.body.append(tile)
const control = drag(tile)

// Call control.destroy() before removing the element.
```

Drag in any direction, including diagonally. Release to stop. Arrow keys move a focused item, Shift takes larger steps, and Escape cancels. A small movement before activation still allows a click. A full drag back to the starting point suppresses the click.

```ts
control.updateOptions({
  bounds: 'parent',
  inertia: { friction: 6, maxSpeed: 2400 },
  snap: { grid: 16, threshold: 8 },
  bounce: true,
  onSettled(event) {
    if (event.commit) console.log(event.position)
  },
})
```

Use `onRelease` for the end of direct input and `onSettled` for the final position. A cancellation has its own reason and policy. To coordinate a panel and list, explicitly choose continuous transfer or a fresh press with `handoff.mode`. See [Web and React](docs/web.md).

## Make a long list easy to scroll

```ts
import { sortable } from 'better-drag/dnd'

export function bindTasks(list: HTMLElement) {
  return sortable(list, { touchHandle: '.grip' })
}
```

Put a `.grip` inside each sortable row. On touch screens, drag the grip to reorder and swipe the row text to scroll. Keyboard and mouse users can still move the row. [Touch options and keyboard controls](docs/dnd.md)

The optional preview queue can flush a single control on release while other controls retain their delays. See the [preview examples](docs/tools.md) and [changes](docs/changes.md).

## Choose an entry

| Import | Use it for |
| --- | --- |
| `better-drag` | Web bindings plus the portable drag core |
| `better-drag/core` | Sessions, velocity, geometry, motion presets, constraints |
| `better-drag/web` | Element or group bindings, live selectors, handoff and plugins |
| `better-drag/react` | `useDrag` and an unstyled `Draggable` |
| `better-drag/react-native` | Native responders, hooks and components for [iOS and Android](docs/native.md) |
| `better-drag/gestures` | [Recognition, composition, transforms, resizing and alignment](docs/gestures.md) |
| `better-drag/dnd` | [Lists, grids, trees, virtual lists, drop zones and file input](docs/dnd.md) |
| `better-drag/gestures/model`, `better-drag/dnd/model` | Portable algorithms without browser bindings |
| `better-drag/async` | Cancelable work and latest-result previews |
| `better-drag/devtools` | Local observation, command recording and deterministic replay |
| `better-drag/full` | All non-framework entries for the browser |

The React and React Native adapters use optional peer dependencies. A web-only consumer does not install either framework. The package includes ESM, declarations and standalone browser builds. Copy `dist/better-drag.min.js` or `dist/better-drag.full.min.js` to your own assets or a versioned CDN location. Both expose `BetterDrag`. For ES module scripts use the matching `.esm.js` file.

## Build and verify

Use Node.js 24.21.0, pnpm 10.33.1 and Chrome. See [Environment](docs/environment.md) for setup and [Release checks](docs/integration.md) for the two repositories.

```sh
./tools/dev install --frozen-lockfile
./tools/dev check:all
```

The archive, entry sizes and SHA-256 are in `.artifacts/`. This checks types, models, browser input, gestures, sorting, a clean npm consumer and tree shaking. Native projects, multi-engine benchmarks and the [two-hour memory test](tests/performance/soak.md) run separately. Simulated touch and clock samples cannot establish physical device performance.

Read the [glossary](GLOSSARY.md), [architecture](docs/architecture.md) and [workflow](docs/agents/workflow.md) before contributing. Track work in [GitHub Issues](https://github.com/RunWorldZBL/better-drag/issues).
