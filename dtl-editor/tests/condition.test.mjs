import assert from "node:assert/strict";
import test from "node:test";
import { ExpressionDraft } from "@intersystems/condition-editor/model";
import { conditionMetadata, parser } from "../condition.js";

test("shared condition editor accepts DTL function metadata and preserves the original expression", () => {
  const metadata = conditionMetadata([{ name: "..Lookup", description: "Lookup", argSpec: [{ name: "table", optional: false }, { name: "value", optional: false }] }]);
  const source = '(source.{PV1:PatientClass}="E")&&..Lookup("table",source.{PID:PatientID})';
  const draft = new ExpressionDraft(source, metadata, parser);
  assert.equal(draft.text, source);
  assert.equal(draft.tree.value, "&&");
  assert.equal(draft.node([1]).kind, "function");
  assert.deepEqual(draft.node([1]).children.map(child => child.value), ['"table"', "source.{PID:PatientID}"]);
  assert.equal(draft.error, "");
  draft.select([0, 1]);
  draft.setValue('"I"');
  assert.match(draft.text, /PatientClass}="I"/);
});

test("macro and class-method calls expose arguments without requiring metadata", () => {
  for (const source of ["$$$FunctionName()", "##class(abc).Dothing()", '$$$FunctionName(source.{PID:PatientID},"a,b")', '##class(abc).Dothing(source.{PID:PatientID},$$$Other("x"))']) {
    const draft = new ExpressionDraft(source, conditionMetadata(), parser);
    assert.equal(draft.tree.kind, "function", source);
    assert.equal(draft.text, source);
    assert.equal(draft.error, "");
    if (draft.tree.children.length) {
      assert.equal(draft.node([0]).value, "source.{PID:PatientID}");
      draft.select([0]);
      draft.setValue("source.{PID:PatientName}");
      assert.ok(draft.text.includes("source.{PID:PatientName}"));
      assert.equal(draft.error, "");
    }
  }
});

test("class-method calls use matching metadata argument names and nested macros", () => {
  const metadata = conditionMetadata([{ name: "abc.Dothing", description: "Transform", argSpec: [{ name: "value", optional: false }, { name: "suffix", optional: true }] }]);
  const draft = new ExpressionDraft('##class(abc).Dothing($$$FunctionName(1),"X")', metadata, parser);
  assert.equal(draft.tree.value, "##class(abc).Dothing");
  assert.equal(draft.node([0]).kind, "function");
  assert.equal(draft.node([0]).value, "$$$FunctionName");
  assert.deepEqual(draft.metadata.parameters.map(parameter => parameter.name), ["value", "suffix"]);
  assert.equal(draft.error, "");
  draft.select([0, 0]);
  draft.setValue("2");
  assert.equal(draft.text, '##class(abc).Dothing($$$FunctionName(2),"X")');
});

test("ObjectScript apostrophe NOT preserves and edits nested extrinsic function arguments", () => {
  const source = "'$$IsValue(\"A\")";
  const draft = new ExpressionDraft(source, conditionMetadata(), parser);
  assert.equal(draft.tree.kind, "operator");
  assert.equal(draft.tree.value, "'");
  assert.equal(draft.node([0]).kind, "function");
  assert.equal(draft.node([0]).value, "$$IsValue");
  assert.equal(draft.node([0, 0]).value, '"A"');
  assert.equal(draft.text, source);
  assert.equal(draft.error, "");
  draft.select([0, 0]);
  draft.setValue('"B"');
  assert.equal(draft.text, "'$$IsValue(\"B\")");
  assert.equal(draft.error, "");
});

test("apostrophe NOT handles grouped operands and preserves ObjectScript comparisons", () => {
  const grouped = new ExpressionDraft("'(source.{PID:PatientID}=\"A\")", conditionMetadata(), parser);
  assert.equal(grouped.tree.value, "'");
  assert.equal(grouped.node([0]).value, "=");
  grouped.select([0, 1]);
  grouped.setValue('"B"');
  assert.equal(grouped.text, "'(source.{PID:PatientID}=\"B\")");
  const comparison = new ExpressionDraft("source.{PID:PatientID}'=\"A\"", conditionMetadata(), parser);
  assert.equal(comparison.text, "source.{PID:PatientID}'=\"A\"");
  assert.equal(comparison.error, "");
});