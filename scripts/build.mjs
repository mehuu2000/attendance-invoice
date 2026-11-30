import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const output = new URL("../dist/", import.meta.url);
const source = new URL("../public/", import.meta.url);
// Publish only application assets, even if a backup or receipt is placed in public.
const publicFiles = [
  "_headers", "index.html", "style.css", "icon.svg", "app.js", "attendance.js",
  "profile.js", "proof-images.js", "workbook.js", "evidence-sheet.js",
];
const template = await readFile(new URL("invoice-template.xlsx", source));
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all(publicFiles.map((name) => copyFile(new URL(name, source), new URL(name, output))));
await writeFile(new URL("invoice-template.js", output), `export default "${template.toString("base64")}";\n`);
const library = new URL("../node_modules/fflate/", import.meta.url);
await copyFile(new URL("esm/browser.js", library), new URL("fflate.js", output));
await copyFile(new URL("LICENSE", library), new URL("fflate-LICENSE.txt", output));
