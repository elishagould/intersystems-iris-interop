import assert from "node:assert/strict";
import test from "node:test";
import { createDtlApi } from "../api.js";

test("DTL client uses v6 routes, segment queries and source-control POST bodies", async () => {
  const calls = [];
  const api = createDtlApi({ namespace: "USER" }, { fetchImpl: async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({}) };
  } });
  await api.transforms();
  await api.definition("Sample.Transform");
  await api.saveDefinition("Sample.Transform", { ClassName: "Sample.Transform", Actions: [] });
  await api.createDefinition("Sample.Copy", { ClassName: "Sample.Copy", Actions: [] });
  await api.compileDefinition("Sample.Transform", { ClassName: "Sample.Transform", Actions: [] });
  await api.testDefinition("Sample.Transform", { ClassName: "Sample.Transform", Actions: [] });
  await api.segments({ SourceClass: "EnsLib.HL7.Message", TargetClass: "EnsLib.HL7.Message", SourceDocType: "2.5:ADT_A01", TargetDocType: "2.3:ADT_A01" });
  await api.docTypes("EnsLib.HL7.Message");
  await api.functions();
  await api.lookupTables();
  await api.sourceControlMenus("Sample.Transform");
  await api.sourceControlStatus("Sample.Transform");
  assert.equal(calls[0].url, "/api/interop-editors/v6/USER/transforms?mode=DTL");
  assert.equal(calls[1].url, "/api/interop-editors/v6/USER/dtl/Sample.Transform");
  assert.equal(calls[2].url, "/api/interop-editors/v6/USER/dtl/Sample.Transform");
  assert.equal(calls[2].options.method, "PUT");
  assert.deepEqual(JSON.parse(calls[2].options.body), { ClassName: "Sample.Transform", Actions: [] });
  assert.equal(calls[3].url, "/api/interop-editors/v6/USER/dtl/Sample.Copy");
  assert.equal(calls[3].options.method, "POST");
  assert.equal(calls[4].url, "/api/interop-editors/v6/USER/dtl/Sample.Transform/compile");
  assert.equal(calls[5].url, "/api/interop-editors/v6/USER/dtl/Sample.Transform/test");
  const segments = new URL(calls[6].url, "http://localhost");
  assert.equal(segments.searchParams.get("msgClasses"), "EnsLib.HL7.Message,EnsLib.HL7.Message");
  assert.equal(segments.searchParams.get("docTypes"), "2.5:ADT_A01,2.3:ADT_A01");
  assert.equal(segments.searchParams.get("extraDetails"), "1");
  assert.equal(calls[7].url, "/api/interop-editors/v6/USER/dtl/doc-types/EnsLib.HL7.Message");
  assert.equal(calls[8].url, "/api/interop-editors/v6/USER/dtl/functions");
  assert.equal(calls[9].url, "/api/interop-editors/v6/USER/lookup-tables");
  assert.deepEqual(JSON.parse(calls[10].options.body), { parameters: ["main", "Sample.Transform.cls", ""] });
  assert.deepEqual(JSON.parse(calls[11].options.body), { parameters: ["Sample.Transform.cls"] });
  assert.equal(calls[10].options.method, "POST");
  assert.equal(calls[11].options.method, "POST");
});

test("DTL client reports API failures", async () => {
  const api = createDtlApi({ namespace: "USER" }, { fetchImpl: async () => ({ ok: false, status: 403 }) });
  await assert.rejects(api.transforms(), /403/);
  assert.throws(() => createDtlApi({}), /namespace/);
});

test("class mappings omit empty document-type query parameters", async () => {
  let url;
  const api = createDtlApi({ namespace: "USER" }, { fetchImpl: async requested => {
    url = new URL(requested, "http://localhost");
    return { ok: true, json: async () => ({}) };
  } });
  await api.segments({ SourceClass: "Ens.AlertRequest", TargetClass: "AFS.Audit.v020.Messages.Internal.LogRequest" });
  assert.equal(url.searchParams.get("msgClasses"), "Ens.AlertRequest,AFS.Audit.v020.Messages.Internal.LogRequest");
  assert.equal(url.searchParams.has("docTypes"), false);
  await api.segments({ SourceClass: "A", TargetClass: "B", TargetDocType: "Schema:Type" });
  assert.equal(url.searchParams.get("docTypes"), ",Schema:Type");
});