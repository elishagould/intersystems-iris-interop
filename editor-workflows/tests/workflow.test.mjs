import assert from "node:assert/strict";
import test from "node:test";
import { createEditorWorkflow, isClassName, joinClassName, splitClassName } from "../index.js";

test("class-name helpers split and validate qualified class names", () => {
  assert.deepEqual(splitClassName("Demo.Transforms.Example"), { packageName: "Demo.Transforms", name: "Example" });
  assert.equal(joinClassName(" Demo.Transforms ", " Example "), "Demo.Transforms.Example");
  assert.equal(isClassName("Demo.Transforms.Example"), true);
  assert.equal(isClassName("not-qualified"), false);
  assert.throws(() => joinClassName("Demo", "Nested.Example"), /single class/);
});

test("workflow dispatches open, PUT save, POST new/save-as, compile and test", async () => {
  const calls = [];
  const workflow = createEditorWorkflow({
    load: async name => ({ ClassName: name }),
    put: async (name, payload) => { calls.push(["PUT", name, payload]); return payload; },
    post: async (name, payload) => { calls.push(["POST", name, payload]); return payload; },
    compile: async (name, payload) => { calls.push(["compile", name, payload]); return { success: true }; },
    getTestCase: async name => { calls.push(["test-case", name]); return { inputMessage: "sample" }; },
    test: async (name, payload) => { calls.push(["test", name, payload]); return { success: false }; }
  });
  const draft = { ClassName: "Demo.Transforms.Example", Actions: [] };
  assert.deepEqual(await workflow.open(draft.ClassName), { ClassName: draft.ClassName });
  assert.deepEqual(await workflow.save(draft.ClassName, draft), draft);
  assert.deepEqual(await workflow.saveAs("Demo.Transforms.Copy", draft), draft);
  assert.deepEqual(await workflow.create("Demo.Transforms.New", draft), draft);
  assert.deepEqual(await workflow.compile(draft.ClassName, draft), { success: true });
  assert.deepEqual(await workflow.getTestCase(draft.ClassName), { inputMessage: "sample" });
  assert.deepEqual(await workflow.test(draft.ClassName, draft), { success: false });
  assert.deepEqual(calls.map(([method]) => method), ["PUT", "POST", "POST", "compile", "test-case", "test"]);
  draft.Actions.push({ ClassName: "Changed" });
  assert.equal(calls[0][2].Actions.length, 0);
  assert.throws(() => workflow.write("PATCH", draft.ClassName, draft), /PUT or POST/);
});