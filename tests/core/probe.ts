// These expected errors fail if a DOM or Node ambient type leaks into the core.
// @ts-expect-error The core compiles without the DOM.
type BrowserLeak = typeof window
// @ts-expect-error The core compiles without Node globals.
type NodeLeak = typeof process
export type Probe = [BrowserLeak, NodeLeak]
