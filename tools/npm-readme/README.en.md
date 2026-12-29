# Better Drag

[简体中文](README.md) · MIT · Headless dragging, gestures and sorting. The core has no runtime dependencies.

## Install

This local preview ({{version}}) is unpublished. Place the tarball in your project root and run `npm install ./better-drag-{{version}}.tgz`. For the stable release, run `npm install better-drag@1.0.0`. That release does not include `better-drag/vue`.

## Quick start

```ts
import { drag } from 'better-drag'

const tile = document.createElement('button')
tile.textContent = 'Drag me'
document.body.append(tile)
const control = drag(tile)
// Call control.destroy() before removing the element.
```

Drag the button or use the arrow keys. Import `better-drag/gestures` and `better-drag/dnd` as needed. React, Vue 3.5+ and React Native apps can use the `/react`, `/vue` and `/react-native` entries respectively. Your app supplies the framework.

## Browser scripts and migration

Standalone files have moved out of the npm package. If you used `dist/` or a CDN default, download the file from the [matching browser directory](https://github.com/RunWorldZBL/better-drag/tree/{{revision}}/browser/{{version}}), verify it against `SHA256SUMS` and host it yourself. Use `better-drag.min.js` for the `BetterDrag` global or `better-drag.esm.js` for a module script. Both formats also have full builds.

[API and examples](https://github.com/RunWorldZBL/better-drag/blob/{{revision}}/README.en.md) · [Migration guide](https://github.com/RunWorldZBL/better-drag/blob/{{revision}}/docs/changes.md)
