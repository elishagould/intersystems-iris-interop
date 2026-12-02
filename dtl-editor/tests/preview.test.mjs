import assert from "node:assert/strict";
import test from "node:test";
import { startPreview } from "../preview.mjs";
import { createDtlApi } from "../api.js";

test("mock preview serves the observed v6 resources and rejects unknown namespaces", async context => {
  const server = await startPreview({ port: 0 });
  context.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/interop-editors/v6`;
  const api = createDtlApi({ apiBase: base, namespace: "USER" });
  const { transforms } = await api.transforms();
  assert.ok(transforms.length >= 6);
  const definitions = await Promise.all(transforms.map(name => api.definition(name)));
  const definition = definitions[0];
  assert.equal(definition.SourceClass, "EnsLib.HL7.Message");
  assert.ok(Array.isArray(definition.Actions));
  const updated = { ...structuredClone(definition), MockSaveMarker: true };
  assert.equal((await api.saveDefinition(definition.ClassName, updated)).MockSaveMarker, true);
  assert.equal((await api.definition(definition.ClassName)).MockSaveMarker, true);
  const copyName = "Demo.Transformations.MockCopy";
  const copy = { ...structuredClone(definition), ClassName: copyName, Actions: [] };
  assert.equal((await api.createDefinition(copyName, copy)).ClassName, copyName);
  assert.ok((await api.transforms()).transforms.includes(copyName));
  assert.equal((await api.definition(copyName)).ClassName, copyName);
  assert.equal((await api.compileDefinition(copyName, copy)).success, true);
  const testResult = await api.testDefinition(copyName, copy);
  assert.equal(testResult.available, false);
  assert.match(testResult.message, /not available in the mock preview/);
  await assert.rejects(api.createDefinition(copyName, copy), /409/);
  for (const sample of definitions) {
    const schema = await api.segments(sample);
    assert.ok(schema.source.length > 0);
    assert.ok(schema.target.length > 0);
    if (sample.SourceClass === "EnsLib.HL7.Message") {
      assert.equal(schema.source[0].name, "MSH");
      assert.ok(schema.source.length > 10);
      assert.ok(schema.source[0].children.length > 10);
      assert.ok(schema.target[0].children.length > 10);
    }
  }
  const segment = definitions.find(item => item.ClassName.endsWith(".PIDToPID"));
  assert.equal(segment.SourceClass, "EnsLib.HL7.Segment");
  assert.ok((await api.segments(segment)).source.length > 20);
  const classes = definitions.find(item => item.ClassName === "Demo.EnsAlertToLogMessage");
  assert.equal(classes.SourceClass, "Ens.AlertRequest");
  assert.ok((await api.segments(classes)).source.some(node => node.name === "AlertText"));
  const missing = { ...definition, TargetDocType: "Unknown:Missing" };
  await assert.rejects(api.segments(missing), /404/);
  assert.ok((await api.docTypes(definition.SourceClass)).includes("2.5:ADT_A01"));
  assert.ok((await api.functions()).length);
  assert.ok((await api.lookupTables()).lookupTables.length);
  assert.ok((await api.sourceControlMenus(transforms[0])).result.content.length);
  assert.equal((await api.sourceControlStatus(transforms[0])).result.content[0].editable, true);
  assert.equal((await fetch(`${base}/OTHER/transforms?mode=DTL`)).status, 404);
  assert.equal((await fetch(`${base}/USER/sourcecontrol/menus`)).status, 405);
});