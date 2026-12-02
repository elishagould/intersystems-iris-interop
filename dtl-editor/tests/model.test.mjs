import assert from "node:assert/strict";
import test from "node:test";
import { DtlState, actionAt, actionDropPlacement, actionReferences, actionTableRows, alignedScrollPositions, connectionHasVisibleEndpoint, connectionPortOffsets, diagramMappings, flattenActions, mappingExpression, mappingReferences, nearestVisiblePath, schemaPaths, segmentPath } from "../model.js";

test("DTL actions retain nested paths and unknown fields through edits and history", () => {
  const original = { ClassName: "Sample.Transform", Extra: "preserved", Actions: [{ ClassName: "Ens.DTL.If", Condition: "true", True: [{ ClassName: "Ens.DTL.Assign", Property: "target.x", Value: "source.x", Custom: 7 }, { ClassName: "Ens.DTL.Assign", Property: "target.y", Value: "source.y" }] }] };
  const state = new DtlState(original);
  assert.deepEqual(flattenActions(state.definition.Actions).map(row => row.path), [[0], [0, "True", 0], [0, "True", 1]]);
  state.select([0, "True", 0]);
  assert.equal(state.setField("Value", "source.changed"), true);
  assert.equal(actionAt(state.definition, state.selection).Custom, 7);
  assert.equal(state.setField("Disabled", true), true);
  assert.equal(state.setField("Disabled", "true"), false);
  assert.equal(state.undo(), true);
  assert.equal(state.move(1), true);
  assert.deepEqual(state.selection, [0, "True", 1]);
  assert.equal(state.move(1), false);
  assert.equal(state.undo(), true);
  assert.equal(actionAt(state.definition, [0, "True", 0]).Value, "source.changed");
  assert.equal(state.undo(), true);
  assert.deepEqual(state.definition, original);
  assert.equal(state.redo(), true);
  assert.equal(state.definition.Extra, "preserved");
});

test("DTL adds and removes local assign actions without mutating the source", () => {
  const original = { Actions: [] };
  const state = new DtlState(original);
  assert.equal(state.add(), true);
  assert.equal(actionAt(state.definition, state.selection).ClassName, "Ens.DTL.Assign");
  assert.equal(state.remove(), true);
  assert.deepEqual(state.definition.Actions, []);
  assert.deepEqual(original.Actions, []);
});

test("new actions use observed DTL shapes and insert after the selected sibling", () => {
  const state = new DtlState({ Actions: [{ ClassName: "Ens.DTL.If", True: [{ ClassName: "Ens.DTL.Assign" }] }] });
  state.select([0, "True", 0]);
  assert.equal(state.add("subtransform"), true);
  assert.deepEqual(state.selection, [0, "True", 1]);
  assert.equal(actionAt(state.definition, state.selection).ClassName, "Ens.DTL.SubTransform");
  assert.equal(state.add("if"), true);
  assert.deepEqual(actionAt(state.definition, state.selection).True, []);
  assert.equal(state.add("set", "inside"), true);
  assert.deepEqual(state.selection, [0, "True", 2, "True", 0]);
  state.select([0, "True", 2]);
  assert.equal(state.add("foreach"), true);
  assert.deepEqual(actionAt(state.definition, state.selection).Actions, []);
  assert.equal(state.add("unknown"), false);
});

test("the action menu types create their corresponding DTL action shapes", () => {
  const expected = {
    set: ["Ens.DTL.Assign", "set"],
    clear: ["Ens.DTL.Assign", "clear"],
    remove: ["Ens.DTL.Assign", "remove"],
    append: ["Ens.DTL.Assign", "append"],
    insert: ["Ens.DTL.Assign", "insert"],
    if: ["Ens.DTL.If"],
    "for each": ["Ens.DTL.ForEach"],
    break: ["Ens.DTL.Break"],
    switch: ["Ens.DTL.Switch"],
    case: ["Ens.DTL.Case"],
    code: ["Ens.DTL.Code"],
    sql: ["Ens.DTL.SQL"],
    trace: ["Ens.DTL.Trace"],
    subtransform: ["Ens.DTL.SubTransform"],
    group: ["Ens.DTL.Group"],
    comment: ["Ens.DTL.Comment"]
  };
  for (const [type, [className, actionType]] of Object.entries(expected)) {
    const state = new DtlState({ Actions: [] });
    assert.equal(state.add(type), true, type);
    const action = state.definition.Actions[0];
    assert.equal(action.ClassName, className, type);
    if (actionType) assert.equal(action.Action, actionType, type);
  }
});

test("switch cases and their actions form nested action lists", () => {
  const state = new DtlState({ Actions: [{ ClassName: "Ens.DTL.Switch", Cases: [] }] });
  state.select([0]);
  assert.equal(state.add("case", "inside"), true);
  const switchAction = actionAt(state.definition, [0]);
  assert.equal(switchAction.Cases[0].ClassName, "Ens.DTL.Case");
  state.select([0, "Cases", 0]);
  assert.equal(state.add("set", "inside"), true);
  assert.equal(actionAt(state.definition, [0, "Cases", 0, "Actions", 0]).ClassName, "Ens.DTL.Assign");
});

test("mapping references preserve fields and capture multiple source expressions", () => {
  assert.deepEqual(mappingReferences({ Property: "target.{PV1:PatientClass}", Value: "source.{PV1:PatientClass}_source.{MSH:MessageType}" }), [
    { source: "PV1:PatientClass", target: "PV1:PatientClass" },
    { source: "MSH:MessageType", target: "PV1:PatientClass" }
  ]);
  assert.deepEqual(mappingReferences({ TargetObj: "target.{MSH}", SourceObj: "source.{MSH}" }), [{ source: "MSH", target: "MSH" }]);
  assert.deepEqual(mappingReferences({ Property: "source.{PID}", Value: "target.{PID}" }), [{ source: "PID", target: "PID", reverse: true }]);
  assert.deepEqual(diagramMappings({ Property: "target", Value: "source" }), [{ source: "", target: "" }]);
  assert.deepEqual(mappingReferences({ Property: "source.{PID}", Value: "source.{MSH}" }), []);
  assert.deepEqual(mappingReferences({ Property: "target", Value: "source" }), [{ source: "", target: "" }]);
  assert.deepEqual(mappingReferences({ Condition: "true" }), []);
});

test("legacy action table displays else and closing markers without changing the model", () => {
  const actions = [{ ClassName: "Ens.DTL.If", True: [{ ClassName: "Ens.DTL.Assign" }], False: [{ ClassName: "Ens.DTL.ForEach", Actions: [] }] }];
  const before = structuredClone(actions);
  const rows = actionTableRows(actions);
  assert.deepEqual(rows.map(row => row.marker ?? row.action.ClassName), ["Ens.DTL.If", "Ens.DTL.Assign", "else", "Ens.DTL.ForEach", "endeach", "endif"]);
  assert.deepEqual(rows.map(row => row.depth), [0, 1, 0, 1, 1, 0]);
  assert.deepEqual(actions, before);
});

test("empty IF else branches are shown and actions can be added or moved into them", () => {
  const state = new DtlState({ Actions: [{ ClassName: "Ens.DTL.If", True: [] }, { ClassName: "Ens.DTL.Assign" }] });
  assert.deepEqual(actionTableRows(state.definition.Actions).map(row => row.marker ?? row.action.ClassName), [
    "Ens.DTL.If", "else", "endif", "Ens.DTL.Assign"
  ]);
  assert.equal(state.canMoveTo([1], [0], "inside", "False"), true);
  assert.equal(state.moveTo([1], [0], "inside", "False"), true);
  assert.deepEqual(state.definition.Actions[0].False.map(action => action.ClassName), ["Ens.DTL.Assign"]);

  state.select([0]);
  assert.equal(state.add("set", "inside", null, { marker: "else", ownerPath: [0] }), true);
  assert.deepEqual(state.definition.Actions[0].False.map(action => action.ClassName), ["Ens.DTL.Assign", "Ens.DTL.Assign"]);
  assert.equal(state.definition.Actions[0].False[0].Value, "");
  assert.equal(state.definition.Actions[0].False[1].Value, undefined);
});

test("endif and endeach markers add inside their block or after its owner", () => {
  const state = new DtlState({ Actions: [
    { ClassName: "Ens.DTL.If", True: [] },
    { ClassName: "Ens.DTL.ForEach", Property: "source.{Items()}", Key: "k1", Actions: [] }
  ] });
  state.select([0]);
  assert.equal(state.add("set", "after", null, { marker: "endif", ownerPath: [0] }), true);
  assert.equal(state.definition.Actions[1].ClassName, "Ens.DTL.Assign");
  state.select([0]);
  assert.equal(state.add("set", "inside", null, { marker: "endif", ownerPath: [0] }), true);
  assert.equal(state.definition.Actions[0].True.length, 1);
  state.select([2]);
  assert.equal(state.add("set", "after", null, { marker: "endeach", ownerPath: [2] }), true);
  assert.equal(state.definition.Actions[3].ClassName, "Ens.DTL.Assign");
  state.select([2]);
  assert.equal(state.add("set", "inside", null, { marker: "endeach", ownerPath: [2] }), true);
  assert.equal(state.definition.Actions[2].Actions.length, 1);
});

test("dragged mappings default inside selected blocks and selected else branches", () => {
  const state = new DtlState({ Actions: [
    { ClassName: "Ens.DTL.If", True: [] },
    { ClassName: "Ens.DTL.ForEach", Property: "source.{Items()}", Key: "k1", Actions: [] }
  ] });
  state.select([0]);
  assert.equal(state.addMapping({ side: "source", path: "PatientID" }, { side: "target", path: "PatientID" }), true);
  assert.deepEqual(state.selection, [0, "True", 0]);

  state.select([1]);
  assert.equal(state.addMapping({ side: "source", path: "Items().ID" }, { side: "target", path: "Items().ID" }), true);
  assert.deepEqual(state.selection, [1, "Actions", 0]);
  assert.equal(actionAt(state.definition, state.selection).Value, "source.{Items(k1).ID}");

  state.select([0]);
  assert.equal(state.addMapping({ side: "source", path: "PatientName" }, { side: "target", path: "PatientName" }, { marker: "else", ownerPath: [0] }), true);
  assert.deepEqual(state.selection, [0, "False", 0]);
});

test("mapping endpoints preserve nested HL7 paths and create undoable SET actions", () => {
  assert.equal(segmentPath("", "MSH"), "MSH");
  assert.equal(segmentPath("", ":PatientName()"), "PatientName()");
  assert.equal(segmentPath("MSH", ":SendingApplication"), "MSH:SendingApplication");
  assert.equal(segmentPath("MSH:SendingApplication", "NamespaceID"), "MSH:SendingApplication.NamespaceID");
  assert.equal(mappingExpression("source", "MSH:SendingApplication.NamespaceID"), "source.{MSH:SendingApplication.NamespaceID}");
  assert.equal(mappingExpression("source", ""), "source");
  assert.equal(mappingExpression("target", ""), "target");
  assert.throws(() => mappingExpression("other", "MSH"), /Invalid/);
  const state = new DtlState({ Actions: [{ ClassName: "Ens.DTL.If", True: [] }] });
  assert.equal(state.addMapping({ side: "source", path: "MSH:MessageType" }, { side: "target", path: "MSH:MessageType" }), true);
  assert.equal(actionAt(state.definition, state.selection).Value, "source.{MSH:MessageType}");
  assert.equal(actionAt(state.definition, state.selection).Property, "target.{MSH:MessageType}");
  assert.equal(state.setMappingEndpoint("source", "PID:PatientID"), true);
  assert.equal(actionAt(state.definition, state.selection).Value, "source.{PID:PatientID}");
  assert.equal(state.setMappingEndpoint("target", "PID:PatientIdentifierList()"), true);
  assert.equal(actionAt(state.definition, state.selection).Property, "target.{PID:PatientIdentifierList(1)}");
  assert.equal(state.undo(), true);
  assert.equal(actionAt(state.definition, state.selection).Property, "target.{MSH:MessageType}");
  state.select([0]);
  assert.equal(state.setMappingEndpoint("source", "PID"), true);
  assert.equal(actionAt(state.definition, state.selection).Condition, "source.{PID}");
});

test("double-click endpoint assignment updates SubTransform source/target fields", () => {
  const state = new DtlState({ Actions: [{ ClassName: "Ens.DTL.SubTransform", SourceObj: "", TargetObj: "" }] });
  state.select([0]);
  assert.equal(state.setMappingEndpoint("source", ""), true);
  assert.equal(actionAt(state.definition, state.selection).SourceObj, "source");
  assert.equal(state.setMappingEndpoint("target", "PID:PatientID"), true);
  assert.equal(actionAt(state.definition, state.selection).TargetObj, "target.{PID:PatientID}");
});

test("mapping endpoints use the nearest visible ancestor without matching sibling prefixes", () => {
  const paths = ["MSH", "MSH:SendingApplication", "PID", "PID:PatientID", "PID:PatientIdentifier"];
  assert.equal(nearestVisiblePath("MSH:SendingApplication.NamespaceID", paths), "MSH:SendingApplication");
  assert.equal(nearestVisiblePath("MSH:MessageType.TriggerEvent", paths), "MSH");
  assert.equal(nearestVisiblePath("PID:PatientIDNumber", paths), "PID");
  assert.equal(nearestVisiblePath("PID:PatientIdentifier(1).IDNumber", paths), "PID:PatientIdentifier");
  assert.equal(nearestVisiblePath("msh:sendingapplication.namespaceid", paths), "MSH:SendingApplication");
  assert.equal(nearestVisiblePath("PV1:PatientClass", paths), null);
});

test("SET and IF action references include distinct source and target paths, excluding quoted text", () => {
  assert.deepEqual(actionReferences({
    ClassName: "Ens.DTL.Assign",
    Property: "target.{PID:PatientID}",
    Value: 'source.{MSH:MessageType}_source.{PID:PatientID}_"source.{IGNORE}"_SOURCE.{msh:messagetype}'
  }), { source: ["MSH:MessageType", "PID:PatientID"], target: ["PID:PatientID"] });
  assert.deepEqual(actionReferences({ ClassName: "Ens.DTL.If", Condition: 'source.{PV1:PatientClass}="E"&&target.{PID:PatientID}=source.{PID:PatientID}' }), {
    source: ["PV1:PatientClass", "PID:PatientID"], target: ["PID:PatientID"]
  });
  assert.deepEqual(actionReferences({ Condition: '"source.{quoted}"' }), { source: [], target: [] });
});

test("mapping scroll alignment centers multiple references and aligns available sides", () => {
  const groups = [
    { positions: [200, 600], viewportHeight: 300, scrollHeight: 1000 },
    { positions: [500], viewportHeight: 300, scrollHeight: 900 }
  ];
  assert.deepEqual(alignedScrollPositions(groups), [250, 350]);
  assert.deepEqual(alignedScrollPositions([groups[0], { positions: [], viewportHeight: 300, scrollHeight: 300 }]), [250, null]);
  assert.deepEqual(alignedScrollPositions([{ positions: [20], viewportHeight: 300, scrollHeight: 600 }, { positions: [400], viewportHeight: 300, scrollHeight: 500 }]), [0, 200]);
});

test("connections remain visible when either endpoint scrolls out of view", () => {
  assert.equal(connectionHasVisibleEndpoint(50, -20, 100), true);
  assert.equal(connectionHasVisibleEndpoint(120, 50, 100), true);
  assert.equal(connectionHasVisibleEndpoint(0, 100, 100), true);
  assert.equal(connectionHasVisibleEndpoint(-10, 110, 100), false);
  assert.equal(connectionHasVisibleEndpoint(50, 50, 0), false);
});

test("class mappings use dotted property expressions and participate in connectors", () => {
  const state = new DtlState({ isSourceClassVDoc: false, isTargetClassVDoc: false, Actions: [] });
  state.addMapping({ side: "source", path: "AlertText" }, { side: "target", path: "Message" });
  const action = actionAt(state.definition, state.selection);
  assert.equal(action.Value, "source.AlertText");
  assert.equal(action.Property, "target.Message");
  assert.deepEqual(mappingReferences(action), [{ source: "AlertText", target: "Message" }]);
  assert.deepEqual(actionReferences({ Value: 'source.SourceConfigName _" - "_source.AlertText', Property: "target.Message" }), {
    source: ["SourceConfigName", "AlertText"], target: ["Message"]
  });
  assert.equal(state.setMappingEndpoint("source", "SourceConfigName"), true);
  assert.equal(actionAt(state.definition, state.selection).Value, "source.SourceConfigName");
});

test("actions indent into the following block and outdent above their parent with undo and redo", () => {
  const original = { Actions: [
    { ClassName: "Ens.DTL.Assign", Value: "first", Custom: 7 },
    { ClassName: "Ens.DTL.If", True: [{ ClassName: "Ens.DTL.Assign", Value: "existing" }], False: [] },
    { ClassName: "Ens.DTL.ForEach", Actions: [] }
  ] };
  const state = new DtlState(original);
  state.select([0]);
  assert.equal(state.canIndent(), true);
  assert.equal(state.indent(), true);
  assert.deepEqual(state.selection, [0, "True", 0]);
  assert.equal(state.definition.Actions[0].True[0].Custom, 7);
  assert.equal(state.definition.Actions[0].True[1].Value, "existing");
  assert.equal(state.canOutdent(), true);
  assert.equal(state.outdent(), true);
  assert.deepEqual(state.selection, [0]);
  assert.equal(state.definition.Actions[0].Value, "first");
  assert.equal(state.definition.Actions[1].ClassName, "Ens.DTL.If");
  assert.equal(state.undo(), true);
  assert.deepEqual(state.selection, [0, "True", 0]);
  assert.equal(state.undo(), true);
  assert.deepEqual(state.definition, original);
  assert.equal(state.redo(), true);
  assert.deepEqual(state.selection, [0, "True", 0]);
});

test("outdent moves actions above their immediate parent in IF and For Each branches", () => {
  const definition = { Actions: [
    { ClassName: "Ens.DTL.Assign", Value: "earlier" },
    { ClassName: "Ens.DTL.If", True: [], False: [
      { ClassName: "Ens.DTL.ForEach", Actions: [{ ClassName: "Ens.DTL.Assign", Value: "nested", Custom: 7 }] }
    ] },
    { ClassName: "Ens.DTL.Assign", Value: "later" }
  ] };
  const state = new DtlState(definition);
  state.select([1, "False", 0, "Actions", 0]);
  assert.equal(state.outdent(), true);
  assert.deepEqual(state.selection, [1, "False", 0]);
  assert.equal(actionAt(state.definition, state.selection).Custom, 7);
  assert.equal(state.definition.Actions[1].False[1].ClassName, "Ens.DTL.ForEach");
  assert.equal(state.outdent(), true);
  assert.deepEqual(state.selection, [1]);
  assert.equal(state.definition.Actions[1].Value, "nested");
  assert.equal(state.definition.Actions[2].ClassName, "Ens.DTL.If");
  assert.equal(state.canOutdent(), false);
  assert.equal(state.undo(), true);
  assert.deepEqual(state.selection, [1, "False", 0]);
  assert.equal(state.undo(), true);
  assert.deepEqual(state.definition, definition);
  assert.equal(state.redo(), true);
  assert.deepEqual(state.selection, [1, "False", 0]);
  assert.equal(state.redo(), true);
  assert.deepEqual(state.selection, [1]);
});

test("drag moves preserve nested subtrees across branches and adjust shifted ancestors", () => {
  const state = new DtlState({ Actions: [
    { ClassName: "Ens.DTL.If", True: [{ ClassName: "Ens.DTL.ForEach", Actions: [{ ClassName: "Ens.DTL.Assign", Value: "nested" }] }], False: [] },
    { ClassName: "Ens.DTL.If", True: [{ ClassName: "Ens.DTL.Assign", Value: "target" }], False: [] },
    { ClassName: "Ens.DTL.Assign", Value: "last" }
  ] });
  assert.equal(state.moveTo([0], [1, "True", 0], "after"), true);
  assert.deepEqual(state.selection, [0, "True", 1]);
  assert.equal(actionAt(state.definition, state.selection).True[0].Actions[0].Value, "nested");
  assert.equal(state.moveTo([1], [0], "inside", "False"), true);
  assert.deepEqual(state.selection, [0, "False", 0]);
  assert.equal(actionAt(state.definition, state.selection).Value, "last");
  assert.equal(state.moveTo([0], [0, "True", 1], "inside"), false);
  assert.equal(state.moveTo([0], [0], "before"), false);
  assert.equal(state.moveTo([0, "True", 0], [0, "True", 1], "inside", "False"), true);
  assert.deepEqual(state.selection, [0, "True", 0, "False", 0]);
  assert.equal(actionAt(state.definition, state.selection).Value, "target");
});

test("diagram mappings include constants and functions and preserve variable targets", () => {
  assert.deepEqual(diagramMappings({ Property: "target.{PID:PatientClass}", Value: '"E"' }), [
    { source: null, target: "PID:PatientClass", targetLabel: "target.{PID:PatientClass}" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "target.{PID:PatientID}", Value: "target.{PV1:PatientClass}" }), [
    { source: null, target: "PID:PatientID", targetLabel: "target.{PID:PatientID}" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "", Value: "source.{PID:PatientID}" }), [
    { source: "PID:PatientID", target: null, targetLabel: "" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "", Value: '"constant"' }), [
    { source: null, target: null, targetLabel: "" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "target.Missing", Value: "##class(abc).GetValue()" }), [
    { source: null, target: "Missing", targetLabel: "target.Missing" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "temporary", Value: "source.{PID:PatientID}" }), [
    { source: "PID:PatientID", target: null, targetLabel: "temporary" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "target", Value: '"constant"' }), [
    { source: null, target: "", targetLabel: "target" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "target.{PID}", Value: "" }), [
    { source: null, target: "PID", targetLabel: "target.{PID}" }
  ]);
  assert.deepEqual(diagramMappings({ Property: "target.{PID}" }), []);
  assert.deepEqual(diagramMappings({ Property: "target.{PID}", Value: '"source.{not-a-reference}"' }), [
    { source: null, target: "PID", targetLabel: "target.{PID}" }
  ]);
});

test("schema paths distinguish collapsed fields from missing fields", () => {
  const paths = schemaPaths([{ name: "PID", children: [{ name: ":PatientIdentifierList()", children: [{ name: "IDNumber" }] }] }]);
  assert.ok(paths.has("pid:patientidentifierlist.idnumber"));
  assert.ok(paths.has("pid:patientidentifierlist"));
  assert.ok(!paths.has("pid:unknown"));
  assert.equal(nearestVisiblePath("PID:Unknown", ["PID"]), "PID");
});

test("drag placement selects before, after or inside a compatible action", () => {
  assert.equal(actionDropPlacement(.1, true), "before");
  assert.equal(actionDropPlacement(.5, true), "inside");
  assert.equal(actionDropPlacement(.9, true), "after");
  assert.equal(actionDropPlacement(.4, false), "before");
  assert.equal(actionDropPlacement(.6, false), "after");
  assert.equal(actionDropPlacement(NaN, true), null);
});

test("connections sharing a rendered endpoint receive stable, bounded port offsets", () => {
  const connections = [
    { sourceKey: "source-a", sourceHeight: 28, targetKey: "target-a", targetHeight: 28 },
    { sourceKey: "source-a", sourceHeight: 28, targetKey: "target-a", targetHeight: 28 },
    { sourceKey: "source-b", sourceHeight: 28, targetKey: "target-a", targetHeight: 28 },
    { sourceKey: null, targetKey: "target-b", targetHeight: 28 }
  ];
  assert.deepEqual(connectionPortOffsets(connections), [
    { sourceOffset: -3, targetOffset: -6, hitWidth: 6 },
    { sourceOffset: 3, targetOffset: 0, hitWidth: 6 },
    { sourceOffset: 0, targetOffset: 6, hitWidth: 6 },
    { sourceOffset: 0, targetOffset: 0, hitWidth: 10 }
  ]);
  assert.deepEqual(connectionPortOffsets(connections), connectionPortOffsets(connections));
  const crowded = connectionPortOffsets(Array.from({ length: 10 }, () => ({ sourceKey: "same", sourceHeight: 28 })));
  assert.ok(crowded.every(offset => Math.abs(offset.sourceOffset) <= 10));
  assert.ok(crowded[1].sourceOffset > crowded[0].sourceOffset);
  assert.deepEqual(connectionPortOffsets([{ sourceKey: "only", sourceHeight: 28 }]), [{ sourceOffset: 0, targetOffset: 0, hitWidth: 10 }]);
});

test("adding a SET with a selected endpoint fills only its matching field in one edit", () => {
  const state = new DtlState({ Actions: [] });
  assert.equal(state.add("set", "after", { side: "source", path: "PID:PatientID" }), true);
  assert.equal(state.definition.Actions[0].Value, "source.{PID:PatientID}");
  assert.equal(state.definition.Actions[0].Property, "");
  assert.equal(state.undo(), true);
  assert.deepEqual(state.definition.Actions, []);

  assert.equal(state.add("set", "after", { side: "target", path: "PID:PatientID" }), true);
  assert.equal(state.definition.Actions[0].Value, "");
  assert.equal(state.definition.Actions[0].Property, "target.{PID:PatientID}");
});

test("foreach actions use selected lists and nested keys as repeated field indexes", () => {
  const state = new DtlState({ Actions: [] });
  assert.equal(state.add("foreach", "after", { side: "source", path: "PR1grp()" }), true);
  assert.equal(state.definition.Actions[0].Property, "source.{PR1grp()}");
  assert.equal(state.definition.Actions[0].Key, "k1");

  assert.equal(state.add("foreach", "inside", { side: "source", path: "PR1grp().ROL()" }), true);
  const inner = actionAt(state.definition, [0, "Actions", 0]);
  assert.equal(inner.Property, "source.{PR1grp(k1).ROL()}");
  assert.equal(inner.Key, "k2");

  assert.equal(state.add("set", "inside", { side: "target", path: "PR1grp().ROL().ProviderID" }), true);
  const mapping = actionAt(state.definition, [0, "Actions", 0, "Actions", 0]);
  assert.equal(mapping.Property, "target.{PR1grp(k1).ROL(k2).ProviderID}");
});