import { mkdir, copyFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import {
  checksum,
  intentModel,
  intentModelDirectory,
} from "./intent-model.mjs";

export function browserIntentAssets() {
  return {
    name: "cedar-browser-intent-assets",
    apply: "build",
    async writeBundle({ dir }) {
      const model = process.env.CEDAR_INTENT_MODEL_DIR ?? intentModelDirectory;
      const checks = await Promise.all(
        intentModel.files.map(async ({ path, sha256 }) => {
          const digest = await checksum(join(model, path));
          if (digest && digest !== sha256)
            throw Error("Intent model checksum mismatch: " + path);
          return digest === sha256;
        }),
      );
      if (!checks.every(Boolean)) {
        if (process.env.CEDAR_INTENT_MODEL_DIR)
          throw Error("Pinned intent model files are missing");
        this.warn(
          "Browser intent model unavailable. Optional hours matching will use Reception.",
        );
        return;
      }
      const require = createRequire(import.meta.url);
      const runtime =
        process.env.CEDAR_BROWSER_INTENT_RUNTIME_DIR ??
        dirname(require.resolve("@huggingface/transformers"));
      const ortRuntime = dirname(
        createRequire(join(runtime, "../package.json")).resolve(
          "onnxruntime-web",
        ),
      );
      const target = resolve(dir, "cedar-intent");
      const files = [
        [
          join(ortRuntime, "ort.bundle.min.mjs"),
          join(target, "ort.bundle.min.mjs"),
        ],
        ...intentModel.files.map(({ path }) => [
          join(model, path),
          join(target, "multilingual-e5-small", path),
        ]),
        ...[
          "transformers.min.js",
          "ort-wasm-simd-threaded.jsep.mjs",
          "ort-wasm-simd-threaded.jsep.wasm",
        ].map((file) => [join(runtime, file), join(target, file)]),
      ];
      await Promise.all(
        files.map(async ([source, destination]) => {
          await mkdir(dirname(destination), { recursive: true });
          await copyFile(source, destination);
        }),
      );
    },
  };
}
