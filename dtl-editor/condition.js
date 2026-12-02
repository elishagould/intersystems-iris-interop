import * as chevrotain from "./node_modules/chevrotain/lib/chevrotain.mjs";
import { createConditionParser } from "./node_modules/@intersystems/condition-editor/parser.js";

export const parser = createConditionParser(chevrotain);

export function conditionMetadata(functions = []) {
  const operators = ["&&", "||", "=", "!=", ">", "<", ">=", "<=", "+", "-", "*", "/", "_", "!", "'"].map(value => ({ type: "operator", value }));
  const choices = functions.filter(item => typeof item?.name === "string" && item.name)
    .map(item => ({ type: "function", value: item.name, description: item.description ?? "", parameters: (Array.isArray(item.argSpec) ? item.argSpec : []).map(parameter => ({
      name: parameter.name, optional: !!parameter.optional, default: parameter.defaultValue ?? ""
    })) }));
  return { definitions: { operations: { enum: [...operators, ...choices] } } };
}