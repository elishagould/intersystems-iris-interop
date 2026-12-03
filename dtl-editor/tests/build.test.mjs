import assert from "node:assert/strict";
import test from "node:test";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildStatic } from "../build.mjs";

test("static DTL build includes shared browser packages, excludes mock data and enables authentication", async context => {
  const temporary = await mkdtemp(join(tmpdir(), "dtl-build-"));
  context.after(() => rm(temporary, { recursive: true, force: true }));
  const output = await buildStatic(join(temporary, "dist"));
  await access(join(output, "node_modules/@intersystems/iris-auth/vscode.js"));
  for (const name of ["index.html", "app.js", "api.js", "model.js", "condition.js", "layout.js", "node_modules/@intersystems/condition-editor/parser.js", "node_modules/@intersystems/condition-editor/view.js", "node_modules/@intersystems/condition-editor/model.js", "node_modules/@intersystems/condition-editor/index.css", "node_modules/@intersystems/editor-workflows/index.js", "node_modules/chevrotain/lib/chevrotain.js", "node_modules/@intersystems/interop-finder/index.js", "node_modules/@intersystems/interop-finder/model.js", "node_modules/@intersystems/interop-finder/index.css", "node_modules/@intersystems/iris-auth/index.js", "node_modules/lucide/dist/umd/lucide.min.js"]) await access(join(output, name));
  assert.match(await readFile(join(output, "condition.js"), "utf8"), /chevrotain\/lib\/chevrotain\.js/);
  for (const name of ["mock-data", "mock-api.mjs", "preview.mjs", "tests"]) await assert.rejects(access(join(output, name)), { code: "ENOENT" });
  const config = JSON.parse(await readFile(join(output, "config.json"), "utf8"));
  assert.equal(config.auth.enabled, true);
  assert.equal(Object.hasOwn(config, "defaultNamespace"), false);
});