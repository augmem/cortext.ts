# cortext.ts v3.0.0 Release Metadata

This document records the source and packaging contract for the `v3.0.0`
release. It does **not** create the tag or publish the package.

## Version and baseline

- npm package: `@augmem/cortext@3.0.0`
- Git tag to create after review: `v3.0.0`
- Binding baseline: this reviewed TypeScript-owned prebuild pipeline branch
  (the immutable release SHA is resolved by CI before publication).
- Version surfaces: `package.json` and `package-lock.json` are both `3.0.0`.

## Native/core source of truth

The `v3.0.0` release moves the engine to the unified EmbeddingGemma-2
multimodal encoder (`llama.cpp v1.1.0` + `libmtmd`, default 512-dimensional
embeddings across text, audio, and image) and drops the legacy AIST/LI model
pipeline and `win32-arm64` target. Every shipped addon is built by
`.github/workflows/release.yml` from one exact
[`augmem/cortext.cpp` tag](https://github.com/augmem/cortext.cpp/tags). The
required matching tag is `v3.0.0`, which exposes the updated `CortextConfig`
and JSON schemas in `ffi/node/addon.cpp`. A pushed binding tag builds against
the core tag of the same version, and the workflow dispatch `core_tag` input
defaults to `v3.0.0`.

The TypeScript repository owns the orchestration only:

1. Each of the five host runners (`ubuntu-24.04`, `ubuntu-24.04-arm`,
   `macos-15`, `macos-15-intel`, `windows-2022`) checks out/downloads the
   requested core tag.
2. CMake is configured with `CORTEXT_BUILD_NODE_BINDINGS=ON`,
   `CORTEXT_DISABLE_OPENTELEMETRY=ON`, and `GGML_OPENMP=OFF`, and builds the
   `cortext_node` target.
3. A publish job checks out the exact core tag independently, verifies its
   commit and `ffi/node/addon.cpp` methods, then collects all five
   `cortext.node` files and writes `prebuilds/manifest.json` with the core tag,
   commit, SHA-256 hashes, N-API version, JS-visible symbol contract, native
   CMake target, runner toolchain, and ABI.
4. Publish and release upload run only after `check-prebuilds.mjs` passes.

No core addon source is copied into this repository. The old
`vendor:prebuilds` command remains only as a local compatibility helper and is
not used by release CI.

## Verification before tagging

```bash
npm ci
npm run typecheck
npm run build
npm test
npm run test:release
npm pack --dry-run
git diff --check
```

Release CI runs `npm run test:release` rather than the full model-inference
suite: this validates the package, declarations, wrapper contract, and
prebuild checks without downloading the EmbeddingGemma-2 GGUF weights. Full
`npm test` remains the local/model-equipped runtime suite.

Native verification is performed in the release workflow after the five matrix
artifacts are collected:

```bash
node scripts/check-prebuilds.mjs --core-tag v3.0.0 --core-commit <matching-core-commit>
```

The workflow packs exactly `@augmem/cortext@<version>`, verifies the tarball
filename/metadata, verifies the remote release tag resolves to the immutable
checkout SHA, and refuses to clobber an existing GitHub release asset.

Only after review and all checks pass should a maintainer create/push the
binding tag and allow `.github/workflows/release.yml` to publish. Do not merge,
tag, or publish from an implementation branch.
