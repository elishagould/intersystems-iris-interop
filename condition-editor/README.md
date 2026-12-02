# Condition Editor

Reusable expression tree editor extracted from the Rule Editor. The caller
provides a parser created with `createConditionParser(chevrotain)`, metadata
containing operator/function `enum` entries, and a button factory. The component
does not depend on RuleAssist or DTL APIs. `createConditionEditor(document,
{ source, assistant, parser, button, onChange })` returns `{ element, value,
destroy }`. Invalid drafts report an error through `onChange` and `value` throws.
Include `index.css` when not using the Rule Editor's existing styles.