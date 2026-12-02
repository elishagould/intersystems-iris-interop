# Interoperability Finder

Reusable browser dialog for selecting a dotted package/class name. It has no
IRIS or rule-editor dependencies: callers provide the names and decide what to
do with the selected value.

Install from a sibling project with `npm install ../finder`. Include the package
stylesheet and expose the JavaScript modules to the browser. For example, with
static `node_modules` hosting:

```html
<link rel="stylesheet" href="./node_modules/@intersystems/interop-finder/index.css">
```

```javascript
import { createFinder } from "./node_modules/@intersystems/interop-finder/index.js";

const finder = createFinder(document, {
  title: "Open Transformation",
  itemLabel: "Transformation",
  confirmLabel: "Open",
  onSelect(name) { openTransformation(name); }
});
document.body.append(finder.element);
finder.open(["Example.Transforms.Patient", "Example.Transforms.Order"]);
```

`open(names, currentName)` accepts an array of dotted names and an optional
current selection. Search filters full names case-insensitively; package columns
can be navigated with mouse or keyboard. Cancel or Escape closes the dialog
without calling `onSelect`. Call `destroy()` when the component is no longer
needed. Each instance has its own search and selection state. The caller owns
data loading, permissions, persistence and handling unsaved changes.