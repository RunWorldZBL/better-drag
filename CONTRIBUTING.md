# Contributing to Better Drag

[简体中文](CONTRIBUTING.zh-CN.md) · [Try an example](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/examples/) · [Ask a question](https://github.com/RunWorldZBL/better-drag/discussions/categories/q-a)

A reproducible gesture is a useful first contribution. You can share a public example without building the library.

## Choose a starting point

| What you have | Where it belongs |
| --- | --- |
| A drag that fails or a regression | [Report a bug](https://github.com/RunWorldZBL/better-drag/issues/new?template=bug.yml) |
| A new use case or a missing option | [Describe the behavior](https://github.com/RunWorldZBL/better-drag/issues/new?template=use-case.yml) |
| A public project using the library | [Submit to Showcase](https://github.com/RunWorldZBL/better-drag/issues/new?template=showcase.yml) |
| A guide, translation, recipe or example | [Website repository](https://github.com/RunWorldZBL/better-drag-docs/issues/new/choose) |
| Help with an integration | [Community Q&A](https://github.com/RunWorldZBL/better-drag/discussions/categories/q-a) |

**Keep the report public-safe.** Remove access tokens, internal addresses, device IDs, customer data and logs from unrelated apps. Share only a minimal example with synthetic input. Never post sensitive vulnerability details in a public issue.

### Capture the gesture

1. Pick the closest [lab example](https://runworldzbl.github.io/better-drag-site/v/1.0.0/en/lab/nested/), adjust the controls and copy the share link. Open it in a fresh tab to confirm the settings.
2. Give the package version, input method, platform and browser or React Native version. Note what happened at the boundary, on release or on cancellation.
3. Separate observed behavior from your interpretation. A device, a simulator and a scripted event can behave differently. Mention a page change or interruption if you saw one.

For example, a useful report for a nested panel would include its travel limit, whether the user kept the pointer down and the first row that was visible before and after the drag.

### How Showcase works

We review public HTTPS projects with a working interaction and an identifiable use of Better Drag. The submitter must be able to authorize the listing. We check the link, version, attribution and consent before a site change is proposed. We only use the submitted text, project link and requested credit. Images need separate permission. Request corrections or removal on the same issue. A submission is public on GitHub, but never adds a site entry automatically.

## Make a small change

[Look for a first issue](https://github.com/RunWorldZBL/better-drag/labels/good%20first%20issue) or propose a focused change first. Good starter contributions include a reproducible touch sequence, a keyboard alternative for an example or a test for a cancelled drag. Discuss new APIs before implementation. Keep application-specific styling in the host. The core has no runtime dependencies or telemetry.

Use the versions and setup in [Environment](docs/environment.md). With Node 24.21.0 and pnpm 10.33.1 ready, run these commands at the repository root.

```sh
./tools/dev install --frozen-lockfile
./tools/dev exec npm ci --prefix tests/comparisons --ignore-scripts --no-audit --no-fund
./tools/dev check
```

For runtime or browser changes, follow [the complete checks](README.en.md#build-and-verify). See [native checks](docs/native.md) for platform-specific work. Add a focused regression test for the behavior you change. Include cleanup, keyboard use and cancellation when they apply.

Open a small PR against `main`. Link its issue and describe the user-visible outcome, the before and after behavior, the checks you ran and what remains untested. See the [glossary](GLOSSARY.md), [architecture](docs/architecture.md) and [workflow](docs/agents/workflow.md). Maintainers handle the project board and release steps.
