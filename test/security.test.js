import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import test from "node:test";

const run = promisify(execFile);

test("build excludes unapproved files and directories from public", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "invoice-build-security-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "scripts"));
  await cp(new URL("../scripts/build.mjs", import.meta.url), join(root, "scripts/build.mjs"));
  await cp(new URL("../public/", import.meta.url), join(root, "public"), { recursive: true });
  await mkdir(join(root, "public", "private"));
  await writeFile(join(root, "public", "private", "bank-details.json"), "PRIVATE_BUILD_CANARY");
  await writeFile(join(root, "public", "receipt.png"), "PRIVATE_BUILD_CANARY");
  await writeFile(join(root, "public", "profile.backup.json"), "PRIVATE_BUILD_CANARY");
  await mkdir(join(root, "node_modules", "fflate"), { recursive: true });
  await cp(new URL("../node_modules/fflate/esm/", import.meta.url), join(root, "node_modules/fflate/esm"), { recursive: true });
  await cp(new URL("../node_modules/fflate/LICENSE", import.meta.url), join(root, "node_modules/fflate/LICENSE"));

  await run(process.execPath, [join(root, "scripts/build.mjs")]);
  const files = await readdir(join(root, "dist"));
  assert.ok(files.includes("index.html") && files.includes("invoice-template.js") && files.includes("fflate.js"));
  assert.ok(!files.includes("private") && !files.includes("receipt.png") && !files.includes("profile.backup.json"));
  assert.ok(!files.includes("invoice-template.xlsx"));
  for (const file of files) {
    assert.ok(!(await readFile(join(root, "dist", file))).includes(Buffer.from("PRIVATE_BUILD_CANARY")));
  }
});
