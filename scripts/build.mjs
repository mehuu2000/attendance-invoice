import { cp, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const output = new URL("../dist/", import.meta.url);
const source = new URL("../public/", import.meta.url);
const template = await readFile(new URL("invoice-template.xlsx", source));
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(source, output, {
  recursive: true,
  filter: (path) => !path.endsWith("invoice-template.xlsx"),
});
await writeFile(new URL("invoice-template.js", output), `export default "${template.toString("base64")}";\n`);
const library = new URL("../node_modules/fflate/", import.meta.url);
await copyFile(new URL("esm/browser.js", library), new URL("fflate.js", output));
await copyFile(new URL("LICENSE", library), new URL("fflate-LICENSE.txt", output));
