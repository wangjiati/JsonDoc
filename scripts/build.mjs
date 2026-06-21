import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const sourcePath = resolve(root, "src", "main.ts");
const stylePath = resolve(root, "src", "styles.css");
const htmlPath = resolve(root, "index.html");
const outputPath = resolve(root, "build", "app.js");
const singleFilePath = resolve(root, "dist", "index.html");

await mkdir(dirname(outputPath), { recursive: true });

await build({
  entryPoints: [sourcePath],
  bundle: true,
  outfile: outputPath,
  format: "esm",
  platform: "browser",
  target: "es2022",
  sourcemap: false,
  logLevel: "silent"
});

const [html, css, script] = await Promise.all([
  readFile(htmlPath, "utf8"),
  readFile(stylePath, "utf8"),
  readFile(outputPath, "utf8")
]);
const singleFileHtml = html
  .replace(/<link rel="stylesheet" href="\.\/src\/styles\.css" \/>/, () => `<style>\n${css}\n</style>`)
  .replace(
    /<script type="module" src="\.\/build\/app\.js"><\/script>/,
    () => `<script type="module">\n${script}\n</script>`
  );

await mkdir(dirname(singleFilePath), { recursive: true });
await writeFile(singleFilePath, singleFileHtml, "utf8");

console.log(`Built ${outputPath}`);
console.log(`Built ${singleFilePath}`);
