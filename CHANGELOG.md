# Changelog

All notable changes to `@augmem/cortext` (this repository: **cortext.ts**) are
documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project aims to follow [Semantic Versioning](https://semver.org/).

## [3.0.0] - 2026-12-10

Requires [`augmem/cortext.cpp` `v3.0.0`](https://github.com/augmem/cortext.cpp/releases/tag/v3.0.0)
(unified EmbeddingGemma-2 multimodal encoder backed by static `llama.cpp v1.1.0`
+ `libmtmd`, default 512-dimensional Matryoshka embeddings). Prebuilds are built
from the `v3.0.0` core tag across the five supported native targets.

### Breaking

- `CortextConfig` removes `affectRetrieval`, `reinforcementEnabled`, and
  `sequentialEdgesEnabled` to match `cortext.cpp@v3.0.0`.
- `CortextMemory` removes `contradiction` (and the engine prunes legacy JSON
  fields `output.threshold`, `mismatch`, `surprise`, `rarity`, `drift`,
  `contradiction`, `utility`, `periphery`, `coverage`, `valence`,
  `threshold_t`) and adds `arousal` (alongside `relevance`, `salience`,
  `composite_score`, `retrieved_count`, `used_count`).
- Replaced v2 AIST/LI model bootstrap helpers (`defaultAistModelPath`,
  `ensureDefaultAistModelPathSync`, `lateInteractionModelPath`) and env vars
  (`CORTEXT_AIST_MODEL_PATH`, `CORTEXT_LI_MODEL_PATH`) with EmbeddingGemma-2
  helpers (`defaultModelPath`, `ensureDefaultModelPathSync`,
  `ensureDefaultAssets`, `mmprojModelPath`, `modelCacheDir`) and env vars
  (`CORTEXT_GEMMA2_MODEL_PATH`, `CORTEXT_GEMMA2_MMPROJ_PATH`,
  `CORTEXT_MODEL_DIR`, `CORTEXT_EMBEDDING_DIM`, `CORTEXT_GEMMA2_GPU_LAYERS`).
- Dropped the `win32-arm64` prebuild target to match `cortext.cpp@v3.0.0`'s
  5-target native matrix (`darwin-arm64`, `darwin-x64`, `linux-arm64`,
  `linux-x64`, `win32-x64`).

### Changed

- `ensureDefaultAssets()` downloads and verifies `embeddinggemma-2-Q8_0.gguf`
  and `mmproj-embeddinggemma-2-Q8_0.gguf` directly from
  `ggml-org/embeddinggemma-2-GGUF` on Hugging Face using streaming/chunked
  SHA-256 verification, a 300s download timeout, and cross-origin
  `Authorization` header stripping on redirects.
- Updated CMake prebuild flags to `-DCORTEXT_DISABLE_OPENTELEMETRY=ON` and
  `-DGGML_OPENMP=OFF` (removing obsolete v2 AIST/clang-cl flags) and updated
  CI/release runners to `ubuntu-24.04`, `ubuntu-24.04-arm`, `macos-15`,
  `macos-15-intel`, and `windows-2022`.

## [2.0.0] - 2026-10-20

Requires [`augmem/cortext.cpp` `v2.0.0`](https://github.com/augmem/cortext.cpp/releases/tag/v2.0.0)
(engine v5, per-blob content timestamps and reference-time retrieval). The
major version follows the engine's, whose C ABI broke; prebuilds are built from
the `v2.0.0` core tag, and older addons do not implement these options.

### Breaking

- `CortextConfig.proceduralEnabled` is removed, as are the Soft Anchors
  config, stats and memory fields.
- Recalled memories are no longer trimmed to 3 KiB each: they come back whole
  unless `evidenceBudgetBytes` is set.
- `CortextMemory.content` is a list of typed payloads
  (`{ size_bytes, mimetype, base64, timestamp }`), one per stored signal.
- The engine now requires the AIST late-interaction reranker
  (`AIST-87M-LI.gguf`) whenever an AIST model is present, and throws without
  it. Provide it beside the AIST model or through `CORTEXT_LI_MODEL_PATH`.
- The release pipeline's required core symbols now include the
  `evidenceBudgetBytes`, `referenceMs` and `asOf` options, so prebuilds can no
  longer be produced from a core tag that predates them.

### Fixed

- Prebuilt addons are built for a portable CPU baseline instead of the build
  runner (`GGML_NATIVE=OFF`): x86-64-v3 (AVX2, FMA, F16C, BMI2) on x64,
  ARMv8.2-A with dotprod and FP16 on Linux arm64, the Apple M1 baseline on
  macOS arm64, and ARMv8-A on Windows arm64. Native builds used
  `-march=native` / `-mcpu=native`, and on Windows arm64 ggml's SVE feature
  probe never returned, hanging the release build.

### Added

- `ProcessOptions.evidenceBudgetBytes`: a per-call evidence budget in bytes
  (text counts its UTF-8 bytes, every other payload 480 bytes).
- `CortextContext.standing_memory`: standing directives returned outside the
  retrieved top-k.
- `memory.modality` can be `"mixed"`; each `content` entry carries its own
  `mimetype`, and `memory.mimetype` is that of the first signal.
- `CortextMemoryContent.timestamp`: when each payload happened, in ms since
  the Unix epoch (0 when unknown).
- `ProcessOptions.referenceMs` and `ProcessOptions.asOf`: a query reference
  time; with `asOf`, memories that start after it are hidden. Only ephemeral
  (query) calls read them.
- `ensureDefaultAssets()` downloads, checksums and reassembles the LI reranker
  beside the cached AIST model (from the Git shards in `augmem/cortext.cpp` at
  `v2.0.0`); `defaultAistModelPath()` only reports a model whose reranker
  resolves. New `lateInteractionModelPath()` helper.
- Tests for each surface above, plus `processTextWithMedia` storing the text
  for empty media and keeping typed `text/*` and binary payloads.

## [1.3.3] - Unreleased

### Changed

- `1.3.3` is the first intended published package release carrying the Node
  text-media N-API wrapper and its matching six-platform prebuilds.
- Release ownership moved to the TypeScript repository's six-runner CMake
  N-API prebuild pipeline. Addons are provenance-checked against the exact
  `augmem/cortext.cpp` `v1.3.3` core tag before publishing.
- Generated prebuilds and manifests are release artifacts and are not tracked
  in the source checkout.

## [1.3.2] - Canceled pre-publish dry run

### Notes

- Validation dry runs were canceled before npm or GitHub publication while
  the core Node text-media and native build fixes were completed. No
  `@augmem/cortext@1.3.2` package or release was published.

## [1.3.1] - Canceled pre-publish dry run

### Notes

- Validation dry runs were canceled before npm or GitHub publication while
  the core Node text-media and native build fixes were completed. No
  `@augmem/cortext@1.3.1` package or release was published.

## [1.3.0] - 2026-08-06

### Added

- `processTextWithMedia` and `processTextWithMediaJson` for retaining caller
  supplied text media bytes with a MIME type, including safe TypeScript
  overloads for `Media` objects and raw `Uint8Array` values.

### Release provenance

- Release baseline: merged PR [#1](https://github.com/augmem/cortext.ts/pull/1)
  at commit `351db23d032fa50fec15cb9b5c0b12fb9f961c0a`.
- The N-API prebuilds must be built from the matching
  [`augmem/cortext.cpp` `v1.3.0` tag](https://github.com/augmem/cortext.cpp/tree/v1.3.0);
  older native addons do not implement the text-media entry point.
- Shared core/model assets come from the matching
  [`cortext-assets-1.3.0.tar.gz`](https://github.com/augmem/cortext.cpp/releases/download/v1.3.0/cortext-assets-1.3.0.tar.gz)
  release asset. See `README.md` for the prebuild staging command.

## [1.2.4] - 2026-07-24

### Added

- Standalone **cortext.ts** repository for TypeScript/JavaScript bindings.
- Dual-package publish layout: CJS (`require`) + ESM shim (`import`) + `.d.ts`.
- TypeScript sources for `Cortext`, config/context types, model bootstrap, and
  native N-API loader.
- `npm run vendor:prebuilds` to stage platform `cortext.node` artifacts.
- Contract and API tests via `node:test`.
- CI and npm release GitHub Actions workflows.

### Notes

- Binding version **1.2.4** tracks Cortext engine **v1.2.4**.
- Continuity: package name remains `@augmem/cortext` (same as the former
  monorepo `bindings/javascript` publish path).
