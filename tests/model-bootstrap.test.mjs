import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

// EmbeddingGemma-2 Q8_0 model + multimodal projector (mmproj) resolution.
// Needs the real GGUF files via CORTEXT_GEMMA2_MODEL_PATH or CORTEXT_MODEL_DIR.
// CORTEXT_REQUIRE_GEMMA2=1 (set in CI) turns every skip into a failure.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const bootstrap = require(path.join(root, "dist", "cjs", "index.js"));

function resolveSourceModel() {
  if (process.env.CORTEXT_GEMMA2_MODEL_PATH) {
    return process.env.CORTEXT_GEMMA2_MODEL_PATH;
  }
  if (process.env.CORTEXT_MODEL_DIR) {
    for (const candidate of [
      path.join(
        process.env.CORTEXT_MODEL_DIR,
        "embeddinggemma-2-GGUF",
        "embeddinggemma-2-Q8_0.gguf"
      ),
      path.join(process.env.CORTEXT_MODEL_DIR, "embeddinggemma-2-Q8_0.gguf"),
    ]) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

const modelSource = resolveSourceModel();
const mmprojSource =
  process.env.CORTEXT_GEMMA2_MMPROJ_PATH ??
  (modelSource &&
    path.join(path.dirname(modelSource), "mmproj-embeddinggemma-2-Q8_0.gguf"));
const haveModels = Boolean(
  modelSource &&
    mmprojSource &&
    fs.existsSync(modelSource) &&
    fs.existsSync(mmprojSource)
);
const requireGemma2 = Boolean(process.env.CORTEXT_REQUIRE_GEMMA2);
const skip =
  haveModels || requireGemma2
    ? false
    : "set CORTEXT_GEMMA2_MODEL_PATH or CORTEXT_MODEL_DIR (with embeddinggemma-2-Q8_0.gguf and mmproj-embeddinggemma-2-Q8_0.gguf)";

test(
  "EmbeddingGemma-2 model assets are present when required",
  { skip: requireGemma2 ? false : "CORTEXT_REQUIRE_GEMMA2 unset" },
  () => {
    assert.ok(
      haveModels,
      `CORTEXT_REQUIRE_GEMMA2 needs embeddinggemma-2-Q8_0.gguf and mmproj-embeddinggemma-2-Q8_0.gguf (model=${modelSource}, mmproj=${mmprojSource})`
    );
  }
);

// Run fn with the bootstrap looking only at a fresh cache directory.
function withCache(fn) {
  const saved = {
    cache: process.env.CORTEXT_MODEL_CACHE_DIR,
    mmproj: process.env.CORTEXT_GEMMA2_MMPROJ_PATH,
  };
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "cortext-models-"));
  process.env.CORTEXT_MODEL_CACHE_DIR = cache;
  delete process.env.CORTEXT_GEMMA2_MMPROJ_PATH;
  const restore = () => {
    for (const [key, env] of [
      ["cache", "CORTEXT_MODEL_CACHE_DIR"],
      ["mmproj", "CORTEXT_GEMMA2_MMPROJ_PATH"],
    ]) {
      if (saved[key] === undefined) delete process.env[env];
      else process.env[env] = saved[key];
    }
    fs.rmSync(cache, { recursive: true, force: true });
  };
  let result;
  try {
    result = fn(cache);
  } catch (error) {
    restore();
    throw error;
  }
  if (result && typeof result.then === "function") {
    return result.finally(restore);
  }
  restore();
  return result;
}

function seed(cache, { mmproj }) {
  const model = path.join(
    cache,
    "embeddinggemma-2-GGUF",
    "embeddinggemma-2-Q8_0.gguf"
  );
  fs.mkdirSync(path.dirname(model), { recursive: true });
  fs.symlinkSync(modelSource, model);
  if (mmproj) {
    fs.symlinkSync(
      mmprojSource,
      path.join(path.dirname(model), "mmproj-embeddinggemma-2-Q8_0.gguf")
    );
  }
  return model;
}

test("mmprojModelPath: beside model, or CORTEXT_GEMMA2_MMPROJ_PATH", () => {
  withCache(() => {
    const model = path.join(
      "/models",
      "embeddinggemma-2-GGUF",
      "embeddinggemma-2-Q8_0.gguf"
    );
    assert.equal(
      bootstrap.mmprojModelPath(model),
      path.join(
        "/models",
        "embeddinggemma-2-GGUF",
        "mmproj-embeddinggemma-2-Q8_0.gguf"
      )
    );
    process.env.CORTEXT_GEMMA2_MMPROJ_PATH = "/elsewhere/mmproj.gguf";
    assert.equal(bootstrap.mmprojModelPath(model), "/elsewhere/mmproj.gguf");
  });
});

test("model bootstrap hashes with streaming/chunked reads and strips cross-origin auth", () => {
  const source = fs.readFileSync(
    path.join(root, "src", "model-bootstrap.ts"),
    "utf8"
  );
  assert.doesNotMatch(source, /fs\.readFileSync/);
  assert.match(source, /fs\.readSync/);
  assert.match(source, /fs\.createReadStream/);
  assert.match(source, /nextUrl\.origin === parsedUrl\.origin/);
  assert.match(source, /ggml-org\/embeddinggemma-2-GGUF/);
  assert.match(
    source,
    /2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135/
  );
  assert.match(
    source,
    /0531309472a6bc6f4b146c3736eee7795ec9db1903c25490d3c937490cef6dd8/
  );
});

test("cached EmbeddingGemma-2 without its mmproj is not a usable default", { skip }, () => {
  withCache((cache) => {
    seed(cache, { mmproj: false });
    assert.equal(bootstrap.defaultModelPath(), undefined);
  });
});

test("cached EmbeddingGemma-2 with verified mmproj beside it is the default", { skip }, () => {
  withCache((cache) => {
    const model = seed(cache, { mmproj: true });
    assert.equal(bootstrap.defaultModelPath(), model);
    assert.equal(bootstrap.ensureDefaultModelPathSync(), model);
  });
});

test("cached EmbeddingGemma-2 with CORTEXT_GEMMA2_MMPROJ_PATH is the default", { skip }, () => {
  withCache((cache) => {
    const model = seed(cache, { mmproj: false });
    process.env.CORTEXT_GEMMA2_MMPROJ_PATH = mmprojSource;
    assert.equal(bootstrap.defaultModelPath(), model);
  });
});

test("ensureDefaultAssets reuses verified cached weights without re-downloading", { skip }, async () => {
  await withCache(async (cache) => {
    const model = seed(cache, { mmproj: true });
    assert.equal(await bootstrap.ensureDefaultAssets(), model);
  });
});

test("ensureDefaultAssets rejects missing CORTEXT_GEMMA2_MMPROJ_PATH override", { skip }, async () => {
  await withCache(async (cache) => {
    seed(cache, { mmproj: false });
    process.env.CORTEXT_GEMMA2_MMPROJ_PATH = path.join(cache, "missing-mmproj.gguf");
    await assert.rejects(
      () => bootstrap.ensureDefaultAssets(),
      /CORTEXT_GEMMA2_MMPROJ_PATH does not exist/
    );
  });
});
