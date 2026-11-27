import { rankPublicIntentVector } from "../server/public-assistant-vector-rank.js";

async function createEncoder() {
  const base = new URL("/cedar-intent/", window.location.origin);
  const runtime = new URL("transformers.min.js", base).href;
  const { env, pipeline } = await import(/* @vite-ignore */ runtime);
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = base.href;
  env.backends.onnx.wasm.wasmPaths = base.href;
  env.backends.onnx.wasm.numThreads = 1;
  return pipeline("feature-extraction", "multilingual-e5-small", {
    local_files_only: true,
    device: "wasm",
    dtype: "q8",
  });
}

let encoder;
export async function rankHours(text) {
  encoder ??= createEncoder();
  const encode = await encoder;
  const result = await encode(["query: " + text], {
    pooling: "mean",
    normalize: true,
    truncation: true,
    max_length: 128,
  });
  return rankPublicIntentVector(result.tolist()[0]);
}
