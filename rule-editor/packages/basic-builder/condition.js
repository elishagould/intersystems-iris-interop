import * as chevrotain from "../../node_modules/chevrotain/lib/chevrotain.mjs";
import { createConditionParser } from "../../node_modules/@intersystems/condition-editor/parser.js";

export const { parseExpressionParts, parseCondition, conditionValueText } = createConditionParser(chevrotain);