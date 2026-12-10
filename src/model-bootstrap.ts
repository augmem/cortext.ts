import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";

// CJS emit provides __dirname. ESM loads through the CJS re-export shim.
declare const __dirname: string;

const GEMMA2_REPO = "ggml-org/embeddinggemma-2-GGUF";
const GEMMA2_REVISION = "main";
const GEMMA2_DIR = "embeddinggemma-2-GGUF";

const GEMMA2_MODEL_FILE = {
  filename: "embeddinggemma-2-Q8_0.gguf",
  sha256: "2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135",
  size: 309_855_456,
} as const;

const GEMMA2_MMPROJ_FILE = {
  filename: "mmproj-embeddinggemma-2-Q8_0.gguf",
  sha256: "0531309472a6bc6f4b146c3736eee7795ec9db1903c25490d3c937490cef6dd8",
  size: 554_821_056,
} as const;

const GEMMA2_CANDIDATE_NAMES = [
  "embeddinggemma-2-Q8_0.gguf",
  "embeddinggemma-2-BF16.gguf",
  "embeddinggemma-2-F16.gguf",
  "embeddinggemma-2.gguf",
] as const;

const DOWNLOAD_TIMEOUT_MS = 300_000;
const HASH_CHUNK_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;

function packageRoot(): string {
  return path.resolve(__dirname, "..", "..");
}

function hfUrl(repo: string, revision: string, filename: string): string {
  return `https://huggingface.co/${repo}/resolve/${revision}/${filename}?download=1`;
}

function sha256FileSync(filePath: string): string {
  const digest = crypto.createHash("sha256");
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  const fd = fs.openSync(filePath, "r");
  try {
    for (;;) {
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead === 0) {
        break;
      }
      digest.update(
        bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead)
      );
    }
  } finally {
    fs.closeSync(fd);
  }
  return digest.digest("hex");
}

function sha256FileAsync(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const digest = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath, {
      highWaterMark: HASH_CHUNK_BYTES,
    });
    stream.on("data", (chunk) => {
      digest.update(chunk);
    });
    stream.on("error", reject);
    stream.on("end", () => {
      resolve(digest.digest("hex"));
    });
  });
}

function verifyFileSync(
  filePath: string,
  expectedSha256: string,
  expectedSize: number
): boolean {
  if (!fs.existsSync(filePath)) {
    return false;
  }
  const stat = fs.statSync(filePath);
  return (
    stat.isFile() &&
    stat.size === expectedSize &&
    sha256FileSync(filePath) === expectedSha256
  );
}

async function verifyFileAsync(
  filePath: string,
  expectedSha256: string,
  expectedSize: number
): Promise<boolean> {
  if (!fs.existsSync(filePath)) {
    return false;
  }
  const stat = fs.statSync(filePath);
  return (
    stat.isFile() &&
    stat.size === expectedSize &&
    (await sha256FileAsync(filePath)) === expectedSha256
  );
}

export function modelCacheDir(): string {
  if (process.env.CORTEXT_MODEL_CACHE_DIR) {
    return path.resolve(process.env.CORTEXT_MODEL_CACHE_DIR);
  }

  let root: string;
  if (process.platform === "win32") {
    root =
      process.env.LOCALAPPDATA ||
      process.env.APPDATA ||
      path.join(os.homedir(), "AppData", "Local");
  } else if (process.platform === "darwin") {
    root = path.join(os.homedir(), "Library", "Caches");
  } else {
    root = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  }

  return path.join(root, "augmem", "cortext", "models");
}

/**
 * Path the engine resolves the multimodal projector from for an EmbeddingGemma-2
 * model: `CORTEXT_GEMMA2_MMPROJ_PATH` when set, else `mmproj-<model_filename>`
 * beside the model.
 */
export function mmprojModelPath(modelPath: string): string {
  const override = process.env.CORTEXT_GEMMA2_MMPROJ_PATH;
  if (override) {
    return path.resolve(override);
  }
  return path.join(
    path.dirname(modelPath),
    `mmproj-${path.basename(modelPath)}`
  );
}

function gemma2ModelPath(dir: string): string | undefined {
  const searchDirs = [
    path.join(dir, GEMMA2_DIR),
    path.join(dir, "embeddinggemma-2"),
    dir,
  ];
  for (const searchDir of searchDirs) {
    for (const filename of GEMMA2_CANDIDATE_NAMES) {
      const candidate = path.join(searchDir, filename);
      if (
        fs.existsSync(candidate) &&
        fs.existsSync(mmprojModelPath(candidate))
      ) {
        return candidate;
      }
    }
  }
  return undefined;
}

function cachedDefaultModelPath(): string | undefined {
  const cacheRoot = modelCacheDir();
  const modelPath = path.join(cacheRoot, GEMMA2_DIR, GEMMA2_MODEL_FILE.filename);
  const mmprojPath = mmprojModelPath(modelPath);
  if (
    verifyFileSync(
      modelPath,
      GEMMA2_MODEL_FILE.sha256,
      GEMMA2_MODEL_FILE.size
    ) &&
    // An explicit CORTEXT_GEMMA2_MMPROJ_PATH is the caller's file; only the
    // cached copy is verified against the pinned digest.
    (process.env.CORTEXT_GEMMA2_MMPROJ_PATH
      ? fs.existsSync(mmprojPath)
      : verifyFileSync(
          mmprojPath,
          GEMMA2_MMPROJ_FILE.sha256,
          GEMMA2_MMPROJ_FILE.size
        ))
  ) {
    return modelPath;
  }
  return undefined;
}

/**
 * Prefer package/repo/cache EmbeddingGemma-2 models when present. Does not
 * trigger a network download; call `ensureDefaultAssets()` explicitly to fetch
 * weights into the user cache.
 */
export function defaultModelPath(): string | undefined {
  const packageModel = gemma2ModelPath(path.join(packageRoot(), "models"));
  if (packageModel) {
    return packageModel;
  }
  // Sibling core checkout (augmem/cortext.cpp or legacy augmem/cortext)
  for (const repo of ["cortext.cpp", "cortext"]) {
    const repoModel = gemma2ModelPath(
      path.join(packageRoot(), "..", repo, "models")
    );
    if (repoModel) {
      return repoModel;
    }
  }
  return cachedDefaultModelPath();
}

export function ensureDefaultModelPathSync(): string | undefined {
  return defaultModelPath();
}

function requestToFile(
  url: string,
  dest: string,
  redirectCount = 0,
  sendAuth = true
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (redirectCount > MAX_REDIRECTS) {
      reject(
        new Error(`too many redirects while downloading ${path.basename(dest)}`)
      );
      return;
    }

    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "https:") {
      reject(
        new Error(
          `refusing non-HTTPS download URL for ${path.basename(dest)}: ${parsedUrl.protocol}`
        )
      );
      return;
    }

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = path.join(
      path.dirname(dest),
      `.${path.basename(dest)}.${process.pid}.${Date.now()}.tmp`
    );
    const headers: Record<string, string> = {
      "User-Agent": "cortext.ts-model-bootstrap/3.0",
    };
    const token = process.env.HF_TOKEN || process.env.HUGGINGFACE_HUB_TOKEN;
    if (sendAuth && token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let settled = false;
    let out: fs.WriteStream | null = null;

    const cleanup = (): void => {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Best effort cleanup after failed downloads.
      }
    };

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (out) {
        out.destroy();
      }
      cleanup();
      reject(err);
    };

    const req = https.get(parsedUrl, { headers }, (res) => {
      if (
        res.statusCode &&
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        typeof res.headers.location === "string"
      ) {
        res.resume();
        let nextUrl: URL;
        try {
          nextUrl = new URL(res.headers.location, parsedUrl);
        } catch (err) {
          fail(
            err instanceof Error
              ? err
              : new Error(`invalid redirect while downloading ${path.basename(dest)}`)
          );
          return;
        }
        // Strip Authorization when redirecting across origins (for example
        // huggingface.co -> CDN/XetHub signed download URLs).
        const nextSendAuth = sendAuth && nextUrl.origin === parsedUrl.origin;
        settled = true;
        requestToFile(
          nextUrl.toString(),
          dest,
          redirectCount + 1,
          nextSendAuth
        ).then(resolve, reject);
        return;
      }

      if (res.statusCode !== 200) {
        res.resume();
        fail(
          new Error(
            `HTTP ${res.statusCode} while downloading ${path.basename(dest)}`
          )
        );
        return;
      }

      out = fs.createWriteStream(tmp);
      res.on("error", (err) => {
        fail(err);
      });
      res.on("aborted", () => {
        fail(new Error(`download aborted for ${path.basename(dest)}`));
      });
      out.on("error", (err) => {
        fail(err);
      });
      out.on("finish", () => {
        if (settled) {
          return;
        }
        if (!res.complete) {
          fail(new Error(`incomplete download for ${path.basename(dest)}`));
          return;
        }
        out?.close((closeErr) => {
          if (closeErr) {
            fail(closeErr);
            return;
          }
          try {
            fs.renameSync(tmp, dest);
            settled = true;
            resolve();
          } catch (renameErr) {
            fail(
              renameErr instanceof Error
                ? renameErr
                : new Error(String(renameErr))
            );
          }
        });
      });
      res.pipe(out);
    });

    req.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
      req.destroy(
        new Error(`timeout while downloading ${path.basename(dest)}`)
      );
    });
    req.on("error", (err) => {
      fail(err);
    });
  });
}

async function ensureVerifiedFile(
  url: string,
  dest: string,
  expectedSha256: string,
  expectedSize: number
): Promise<void> {
  if (await verifyFileAsync(dest, expectedSha256, expectedSize)) {
    return;
  }
  const staged = path.join(
    path.dirname(dest),
    `.${path.basename(dest)}.${process.pid}.${Date.now()}.verified`
  );
  try {
    await requestToFile(url, staged);
    const stat = fs.statSync(staged);
    if (stat.size !== expectedSize) {
      throw new Error(
        `${path.basename(dest)} has size ${stat.size}, expected ${expectedSize}`
      );
    }
    const actualSha256 = await sha256FileAsync(staged);
    if (actualSha256 !== expectedSha256) {
      throw new Error(
        `${path.basename(dest)} has sha256 ${actualSha256}, expected ${expectedSha256}`
      );
    }
    fs.renameSync(staged, dest);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}

/**
 * Explicit download of the default EmbeddingGemma-2 Q8_0 GGUF model and its
 * multimodal projector (`mmproj-embeddinggemma-2-Q8_0.gguf`, placed beside it)
 * from Hugging Face (`ggml-org/embeddinggemma-2-GGUF`) into the user cache.
 *
 * With `CORTEXT_GEMMA2_MMPROJ_PATH` set, the projector is read from there
 * instead and must already exist.
 */
export async function ensureDefaultAssets(): Promise<string> {
  const cacheRoot = modelCacheDir();
  const modelPath = path.join(cacheRoot, GEMMA2_DIR, GEMMA2_MODEL_FILE.filename);
  await ensureVerifiedFile(
    hfUrl(GEMMA2_REPO, GEMMA2_REVISION, GEMMA2_MODEL_FILE.filename),
    modelPath,
    GEMMA2_MODEL_FILE.sha256,
    GEMMA2_MODEL_FILE.size
  );
  const mmprojPath = mmprojModelPath(modelPath);
  if (process.env.CORTEXT_GEMMA2_MMPROJ_PATH) {
    if (!fs.existsSync(mmprojPath)) {
      throw new Error(`CORTEXT_GEMMA2_MMPROJ_PATH does not exist: ${mmprojPath}`);
    }
  } else {
    await ensureVerifiedFile(
      hfUrl(GEMMA2_REPO, GEMMA2_REVISION, GEMMA2_MMPROJ_FILE.filename),
      mmprojPath,
      GEMMA2_MMPROJ_FILE.sha256,
      GEMMA2_MMPROJ_FILE.size
    );
  }
  return modelPath;
}
