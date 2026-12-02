import { accessSync } from "node:fs";

const logo = new URL(
  "../../../shared/cedar-brand/cedar-logo.png",
  import.meta.url,
);

export function loadPublicLogo(url) {
  if (url !== logo.href) return null;
  accessSync(logo);
  return {
    format: "module",
    source: `export default ${JSON.stringify(url)};`,
    shortCircuit: true,
  };
}
