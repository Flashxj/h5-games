// 将新版 three 打成 IIFE，挂到 globalThis.THREE，供 file:// 经典脚本使用
// 用法: npm run bundle:three
import * as esbuild from "esbuild";
import { mkdirSync, unlinkSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "lib");
const entry = join(outDir, "_three-entry.mjs");
const outfile = join(outDir, "three.min.js");

mkdirSync(outDir, { recursive: true });
writeFileSync(
  entry,
  `import * as THREE from "three";\nglobalThis.THREE = THREE;\n`
);

await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  format: "iife",
  outfile,
  minify: true,
  legalComments: "none",
  logLevel: "info",
});

try { unlinkSync(entry); } catch (_) {}

console.log("bundled -> lib/three.min.js (THREE = globalThis.THREE)");
