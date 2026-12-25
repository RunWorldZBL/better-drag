# Better Drag

A headless, zero-telemetry gesture library for Web, React and React Native. The planned core is framework independent with no runtime dependencies.

[简体中文](README.zh-CN.md) · [Project decisions](docs/project/README.md) · [Architecture](docs/architecture.md) · [Documentation](https://github.com/RunWorldZBL/better-drag-docs)

## Development setup

This is an engineering baseline. No library package has been released. Use Node.js 24.21.0 and pnpm 10.33.1. With Node available in PATH or the default nvm directory, run from the repository root:

```sh
./tools/dev doctor
./tools/dev install --frozen-lockfile
./tools/dev check
./tools/dev check:all
```

The last command adds a headless browser probe. Install Chrome or set `CHROME_PATH` to a Chromium executable. For Windows and native prerequisites see [Environment](docs/environment.md).

`check` validates the repository and its vendored skills, checks types, runs Node tests and builds a React input fixture. The core and React Native type probes compile separately. Browser checks exercise mouse, emulated touch and keyboard input. No product feature or real-device performance is certified by these probes.

## Contributing

Read the [glossary](GLOSSARY.md), [decisions](docs/adr/) and [workflow](docs/agents/workflow.md). Use [this repository’s Issues](https://github.com/RunWorldZBL/better-drag/issues) for new work. Keep private records out of commits.

[MIT](LICENSE) · [Third-party skills license](.agents/skills/LICENSE)
