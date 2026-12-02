import { ExpressionDraft as SharedExpressionDraft, expressionChoices } from "../../node_modules/@intersystems/condition-editor/model.js";
import * as parser from "../basic-builder/condition.js";

export { expressionChoices };
export class ExpressionDraft extends SharedExpressionDraft {
  constructor(source, assistant) { super(source, assistant, parser); }
}