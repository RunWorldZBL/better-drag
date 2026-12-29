[![Better Drag · Pick it up. Make it fly.](docs/brand/readme.png)](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/)

<p align="center">
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/examples/">🚀 <strong>Play live</strong></a> &nbsp; · &nbsp;
  <a href="#quick-start">Quick start</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/api/">API reference</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/performance/">Benchmarks</a> &nbsp; · &nbsp;
  <a href="README.md">简体中文</a>
</p>

**Your interface just learned to fly.** Fling a tile across the screen. Catch it in midair. Then try pinching and twisting a poster. You decide how things glide, where they snap, and what happens when you let go.

Better Drag is a headless, framework-agnostic gesture library. Call `drag(tile)` from JavaScript or TypeScript. **5,310 B gzipped core, zero runtime dependencies, zero telemetry.** [MIT](LICENSE).

[![Inertia, grid snapping, and two-finger transforms. Open the live demos.](docs/brand/showcase.gif)](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/examples/)

<p align="center">
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/inertia/">01　Inertia</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/snap/">02　Snap to grid</a> &nbsp; · &nbsp;
  <a href="https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/transform/">03　Pinch &amp; rotate</a>
</p>

## 10,000 handles. One flick. Just 0.2 ms at P95.

[![10,000 bindings, one active. Release P95 fell from 11.1 ms to 0.2 ms.](docs/brand/release.png)](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/performance/#compare)

**1.0.0 ships the dev.4 runtime.** On the same Mac in Chrome 159, we dragged one of 10,000 pan targets 80 times per version. P95 synchronous `pointerup` time fell **98.2%**, from **11.1 ms in dev.3 to 0.2 ms in dev.4**. Both measured 0.2 ms with one target. Timing ends at bubbling and excludes queueing, momentum and display latency.

[Explore the numbers](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/performance/#compare) · [Full results and trade-offs](docs/performance.md) · [Raw release samples](reports/release-cost.json)

## Quick start

[Frameworks and tested versions](docs/frameworks.md) · Vue 3, React, Angular, Svelte, SolidJS and React Native

[TypeScript](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/typescript) · [React](https://github.com/RunWorldZBL/better-drag/tree/main/examples/starters/react) · [Download both ZIPs](https://github.com/RunWorldZBL/better-drag/releases/tag/v1.0.0)

At the panel limit, try [one continuous drag](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/nested/?distance=90&handoff=continuous) or [a second press](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/nested/?distance=90&handoff=discrete).

```sh
npm install better-drag
```

[npm 1.0.0](https://www.npmjs.com/package/better-drag/v/1.0.0) · For offline use, run `npm pack better-drag@1.0.0` while online, copy the archive into your app, then run `npm install ./better-drag-1.0.0.tgz`.

**Vue 3 preview** · Run `./tools/dev build` in this repository. Copy the archive from `.artifacts` and install it with `npm install ./better-drag-1.1.0-dev.1.tgz`. This local build adds `better-drag/vue` for Vue 3.5+. The npm release above still supports Vue via the Web API.

```ts
import { drag } from 'better-drag'

const tile = document.createElement('button')
tile.textContent = 'Move me'
document.body.append(tile)
const control = drag(tile)

// Call control.destroy() before removing the element.
```

Drag in any direction, including diagonally. Release to stop. Arrow keys move a focused item, Shift takes larger steps, and Escape cancels. A small movement before activation still allows a click. A full drag back to the starting point suppresses the click.

### Give it momentum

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

## See how far a drag can go

| Playground | Try this |
| --- | --- |
| [Nested panel](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/nested/) | Pull the panel to its limit. Pass the remaining travel to the list, or require another press. |
| [Multi-select board](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/board/?gripOnly=true&capacity=6) | Select three cards, then drag a six-dot handle to move the whole group. |
| [Photo controls](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/photo/) | Drag the spot of light, then slide the rulers to change exposure and warmth. |
| [Virtual list](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/virtual/) | Render a small window of rows while targeting positions in the whole list. |
| [Async preview](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/preview/?compareKeys=true&flushOnRelease=true&debounce=500&latency=120) | Let go of the slider. Preview A starts immediately while B waits for the debounce timer. |

**[All 27 interactive examples →](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/examples/)**　Tune a gesture on your phone, check the curves and copy the code.

<details>
<summary><strong>Choose from 13 preview entry points</strong></summary>

| Import | Use it for |
| --- | --- |
| `better-drag` | Web bindings plus the portable drag core |
| `better-drag/core` | Sessions, velocity, geometry, motion presets, constraints |
| `better-drag/web` | Element or group bindings, live selectors, handoff and plugins |
| `better-drag/react` | `useDrag` and an unstyled `Draggable` |
| `better-drag/vue` | Vue 3 · `useDrag`, `vDrag`, `useDragEffect` (1.1.0-dev.1) |
| `better-drag/react-native` | Native responders, hooks and components for [iOS and Android](docs/native.md) |
| `better-drag/gestures` | [Recognition, composition, transforms, resizing and alignment](docs/gestures.md) |
| `better-drag/dnd` | [Lists, grids, trees, virtual lists, drop zones and file input](docs/dnd.md) |
| `better-drag/gestures/model`, `better-drag/dnd/model` | Portable algorithms without browser bindings |
| `better-drag/async` | Cancelable work and latest-result previews |
| `better-drag/devtools` | Local observation, command recording and deterministic replay |
| `better-drag/full` | All non-framework entries for the browser |

React, Vue and React Native are optional peers supplied by the app. Web projects can use the library without a framework.

**Using a browser script**　Choose a basic or full build, either a global script or an ES module, from [GitHub browser downloads](browser/README.md). Save the file, check it against `SHA256SUMS` and serve it from your own static directory. Starting with 1.1.0-dev.1, npm packages omit `dist/` and the default CDN script. Published 1.0.0 remains unchanged.

</details>

## Build and verify

Use Node.js 24.21.0, pnpm 10.33.1 and Chrome. See [Environment](docs/environment.md) for setup and [Release checks](docs/integration.md) for the two repositories.

```sh
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev check:all
```

The archive, entry sizes and SHA-256 are in `.artifacts/`. This checks types, models, browser input, gestures, sorting, a clean npm consumer and tree shaking. Native projects, multi-engine benchmarks and the [two-hour memory test](tests/performance/soak.md) run separately. Simulated touch and clock samples cannot establish physical device performance.

## Community

[Ask a question](https://github.com/RunWorldZBL/better-drag/discussions/categories/q-a) · [Report a bug](https://github.com/RunWorldZBL/better-drag/issues/new?template=bug.yml) · [Submit a project](https://github.com/RunWorldZBL/better-drag/issues/new?template=showcase.yml) · [Contributing](https://github.com/RunWorldZBL/better-drag/blob/main/CONTRIBUTING.md)

Read the [glossary](GLOSSARY.md), [architecture](docs/architecture.md) and [workflow](docs/agents/workflow.md) before contributing. Track work in [GitHub Issues](https://github.com/RunWorldZBL/better-drag/issues).

[Changelog](docs/changes.md) · [Design decisions](docs/project/README.md) · [Acceptance tracker](docs/project/traceability.md) · [Docs source](https://github.com/RunWorldZBL/better-drag-docs) · [MIT](LICENSE)
