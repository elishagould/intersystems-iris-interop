import { createConditionEditor as createSharedConditionEditor } from "../../node_modules/@intersystems/condition-editor/view.js";
import * as parser from "../basic-builder/condition.js";

export function expressionPopupKind(selected) {
  if (selected.format === "condition" && selected.editable) return "condition";
  const key = selected.path?.split("/").at(-1);
  if (key === "constraints" && selected.collectionEditable) return "constraint";
  return selected.editable && ["target", "transform", "ruleName", "value"].includes(key) ? key : null;
}

export function createConditionEditor(document, options) {
  return createSharedConditionEditor(document, { ...options, parser });
}