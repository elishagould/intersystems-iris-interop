# DTL Editor

An initial DTL workspace modeled on the legacy InterSystems editor. The upper
workspace shows source and target HL7 structures and mapping connectors; the
lower table shows nested transformation actions. Select an action to edit its
properties in the right-hand panel. The shared finder opens transformations by
search or package path. Supported draft actions include set, if, subtransform
and for each; actions can be added inside supported branches, moved within a
sibling list, removed, undone and redone.
The left arrow moves a selected action out of its parent and places it above
that parent; the right arrow moves it into the following compatible action.

## Local Preview

Requires Node.js 20 or newer. From this directory:

```powershell
npm ci
npm test
npm start
```

Open the printed URL, normally http://127.0.0.1:5180/?%24NAMESPACE=USER. The
server selects the next free port if necessary. `npm start -- --port 5181`
chooses another starting port. The sample data is local and mock writes are not
sent to IRIS. The mock preview disables authentication and is not a security
boundary; do not expose it as a production service.

## API And Mock Data

The client uses `/api/interop-editors/v6/{namespace}` with the same-origin
authentication package used by the rule editor. Fixtures under
`mock-data/USER/` contain captured message-to-message, segment-to-segment and
class-mapping transformation definitions with their full source/target schema
responses from the v6 API. They
cover `transforms?mode=DTL`, `dtl/{name}`, `dtl/segments`,
`dtl/doc-types/EnsLib.HL7.Message`, `dtl/functions`, `lookup-tables`, and
`sourcecontrol/menus` and `sourcecontrol/status`. The source-control endpoints
use POST with the native `parameters` request shape. Full function, document
type and lookup-table catalogues are included. Segment fixtures are indexed by
source/target class and document type; an unknown pair returns 404. Mock
source-control responses are static and do not perform operations.

Drag a source or target node onto another node to add a SET action. For a
selected SET, double-clicking a source or target node updates its value or
property. Repeating nodes default to occurrence `(1)`, which can be edited in
the action properties. Mapping lines follow the nearest visible ancestor when
nodes are collapsed and remain visible when one end scrolls out of view. Clicking
a line selects its action, reveals its fields and aligns them where possible.
Connections sharing a visible source or target use separated attachment points.
Selecting a SET or IF action reveals its referenced fields; multiple fields are
centered as a group. The IF condition dialog uses the shared
[condition editor](../condition-editor/README.md).

To use a live API, set `auth.enabled` to `true` and `apiBase` in `config.json`,
then run `npm start -- --live`. Live preview only serves static files; it is not
a reverse proxy. Use same-origin deployment or configure appropriate CORS and
authentication. Never put credentials or tokens in config or fixtures. The
`$NAMESPACE` URL parameter selects the namespace; `DTL` selects an initial
transformation by its full class name.

## Static Build And Limits

`npm run build` creates `dist/` without mock fixtures or the preview server.
It enables authentication and removes the preview namespace fallback from the
built config. Deploy behind the IRIS API origin and supply `$NAMESPACE`. The
combined IRIS package includes this app at `/ui/interop/dtl-editor`; see the
[installation guide](../iris/README.md).

This is an initial editor, not full parity with the legacy or native editors.
New and Save As create a transformation with POST `/dtl/{className}`; Save
updates it with PUT `/dtl/{className}`. Compile uses a bodyless (zero-length)
PUT to `/dtl/compile/{className}`. Test loads supported inputs with GET
`/dtl/test/{className}` and posts multipart form-data fields `inputMessage` and
`extras` to the same route; responses provide `formatted` and `raw` outputs. The
formatted HTML is sanitized and displayed in the output panel, while raw output
remains text. Safe same-origin links in formatted output open in a new tab. Mock
preview stores writes only in memory, performs structural validation for
Compile, and does not execute transformations for Test. A live API must
implement these routes before those operations are available against IRIS.
Export JSON remains available as a local backup. Unknown fields in loaded action
data are preserved, but the editor does not yet implement every DTL runtime
action or lazy-loaded live subsegment.