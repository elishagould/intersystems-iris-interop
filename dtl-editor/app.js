import { createFinder } from "./node_modules/@intersystems/interop-finder/index.js";
import { createAuthenticator } from "./node_modules/@intersystems/iris-auth/index.js";
import { createLoginController } from "./node_modules/@intersystems/iris-auth/login.js";
import { createConditionEditor } from "./node_modules/@intersystems/condition-editor/view.js";
import { createEditorWorkflow, isClassName } from "./node_modules/@intersystems/editor-workflows/index.js";
import { createTransformTestDialog } from "./node_modules/@intersystems/editor-workflows/test-view.js";
import { parser, conditionMetadata } from "./condition.js";
import { createDtlApi } from "./api.js";
import { setupWorkspaceSplitters } from "./layout.js";
import { actionAt, actionDropPlacement, actionReferences, actionTableRows, alignedScrollPositions, connectionHasVisibleEndpoint, connectionPortOffsets, diagramMappings, DtlState, flattenActions, nearestVisiblePath, schemaPaths, segmentPath } from "./model.js";

const element = id => document.getElementById(id);
const status = element("status");
const workspace = element("workspace");
const openButton = element("open");
const saveButton = element("save");
const exportButton = element("export");
let state;
let segments;
let pathsBySide;
let names = [];
let request;
let api;
let workflow;
let transformTestDialog;
let login;
let authenticator;
let selectedEndpoint;
let selectedConnection;
let selectedMarker;
const segmentExpanders = new WeakMap();
let conditionEditor;
let conditionRequest;
let conditionSelection;
let transformFinder;
const endpointMime = "application/x-iris-dtl-endpoint";
const actionMime = "application/x-iris-dtl-action";
let draggedActionPath;

setupWorkspaceSplitters({
  workspace,
  mapping: element("mapping-panel"),
  properties: element("properties-panel"),
  mappingSplitter: element("mapping-splitter"),
  propertiesSplitter: element("properties-splitter"),
  mobile: window.matchMedia("(max-width: 760px)"),
  requestFrame: requestAnimationFrame,
  observeResize(callback) { new ResizeObserver(callback).observe(workspace); },
  onResize: drawConnections
});

function icon(id, name) {
  element(id).append(window.lucide.createElement(window.lucide[name], { width: 18, height: 18, "aria-hidden": "true" }));
}
function conditionButton(label, name, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(window.lucide.createElement(window.lucide[name], { width: 18, height: 18, "aria-hidden": "true" }));
  button.addEventListener("click", action);
  return button;
}
for (const [id, name] of [["undo", "Undo2"], ["redo", "Redo2"], ["move-up", "ArrowUp"], ["move-down", "ArrowDown"], ["move-out", "ArrowLeft"], ["move-in", "ArrowRight"], ["remove", "Trash2"]]) icon(id, name);

function actionLabel(action) {
  const type = action.ClassName?.split(".").at(-1) ?? "Action";
  if (type === "Assign") return String(action.Action ?? "set").toUpperCase();
  if (type === "ForEach") return "FOR EACH";
  return type.toUpperCase();
}

function bindEndpoint(row, side, path) {
  row.draggable = true;
  row.setAttribute("aria-pressed", String(selectedEndpoint?.side === side && selectedEndpoint?.path === path));
  row.addEventListener("dragstart", event => {
    selectedEndpoint = { side, path };
    event.dataTransfer.setData(endpointMime, JSON.stringify(selectedEndpoint));
    event.dataTransfer.effectAllowed = "copy";
  });
  row.addEventListener("dragover", event => {
    if (event.dataTransfer.types.includes(endpointMime)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }
  });
  row.addEventListener("drop", event => {
    if (!event.dataTransfer.types.includes(endpointMime)) return;
    event.preventDefault();
    try {
      const source = JSON.parse(event.dataTransfer.getData(endpointMime));
      const marker = selectedMarker && JSON.stringify(selectedMarker.ownerPath) === JSON.stringify(state?.selection) ? selectedMarker : null;
      if (state?.addMapping(source, { side, path }, marker)) {
        selectedMarker = null;
        renderActions();
      }
    } catch { status.hidden = false; status.textContent = "The selected mapping could not be created."; }
  });
  row.addEventListener("click", () => {
    selectedEndpoint = { side, path };
    selectedConnection = null;
    for (const selected of document.querySelectorAll('.segment[aria-pressed="true"], .message-root[aria-pressed="true"]')) selected.setAttribute("aria-pressed", "false");
    row.setAttribute("aria-pressed", "true");
    drawConnections();
  });
  row.addEventListener("dblclick", event => {
    event.preventDefault();
    if (state?.setMappingEndpoint(side, path)) renderActions();
  });
}

function createSegment(node, side, depth = 0, parentPath = "", siblingNumber = 1) {
  const wrapper = document.createElement("div");
  const row = document.createElement("button");
  row.type = "button";
  row.className = `segment${node.opt ? " optional" : ""}`;
  row.title = node.desc ?? node.name;
  const path = segmentPath(parentPath, node.name);
  row.dataset.path = path.replaceAll(/\([^)]*\)/g, "");
  bindEndpoint(row, side, path);
  const toggle = document.createElement("span");
  toggle.textContent = node.children?.length ? "\u203a" : "\u00b7";
  const label = document.createElement("span");
  label.className = "segment-label";
  const fieldName = node.name.replace(/^:/, "");
  label.textContent = depth === 0 ? fieldName : `${siblingNumber}: ${fieldName}`;
  const description = document.createElement("span");
  description.className = "segment-description";
  description.textContent = node.desc ?? "";
  row.append(toggle, label, description);
  wrapper.append(row);
  if (node.children?.length) {
    const children = document.createElement("div");
    children.className = "segment-children";
    children.hidden = true;
    row.setAttribute("aria-expanded", "false");
    function setExpanded(expanded) {
      children.hidden = !expanded;
      if (!children.hidden && !children.childElementCount) {
        node.children.forEach((child, index) => children.append(createSegment(child, side, depth + 1, path, index + 1)));
      }
      row.setAttribute("aria-expanded", String(!children.hidden));
      toggle.textContent = children.hidden ? "\u203a" : "\u2304";
    }
    segmentExpanders.set(row, () => setExpanded(true));
    row.addEventListener("click", () => {
      setExpanded(children.hidden);
      drawConnections();
    });
    wrapper.append(children);
  }
  return wrapper;
}

function revealEndpoint(side, path) {
  const tree = element(`${side}-tree`);
  const visited = new Set();
  const normalized = path.replaceAll(/\([^)]*\)/g, "").toLowerCase();
  let row;
  while (true) {
    const rows = [...tree.querySelectorAll("[data-path]")].filter(item => item.getClientRects().length);
    const nearest = nearestVisiblePath(path, rows.map(item => item.dataset.path));
    const next = rows.find(item => item.dataset.path === nearest);
    if (!next || visited.has(next)) break;
    row = next;
    visited.add(row);
    const expand = segmentExpanders.get(row);
    if (!expand || row.dataset.path.toLowerCase() === normalized) break;
    expand();
  }
  return row;
}

function revealReferences(references) {
  const groups = ["source", "target"].map(side => {
    const tree = element(`${side}-tree`);
    const rows = [...new Set((references[side] ?? []).map(path => revealEndpoint(side, path)).filter(Boolean))];
    const top = tree.getBoundingClientRect().top;
    const positions = rows.map(row => {
      const bounds = row.getBoundingClientRect();
      return bounds.top - top + tree.scrollTop + bounds.height / 2;
    });
    return { tree, positions, viewportHeight: tree.clientHeight, scrollHeight: tree.scrollHeight };
  });
  const offsets = alignedScrollPositions(groups);
  groups.forEach((group, index) => { if (offsets[index] !== null) group.tree.scrollTop = offsets[index]; });
}

function drawConnections() {
  const svg = element("connections");
  svg.replaceChildren();
  if (!state || !segments) return;
  const bounds = svg.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const connections = [];
  const visibleRows = Object.fromEntries(["source", "target"].map(side => [side,
    [...element(`${side}-tree`).querySelectorAll("[data-path]")].filter(row => row.getClientRects().length)
  ]));
  function findRow(side, path) {
    const normalized = String(path ?? "").replaceAll(/\([^)]*\)/g, "").toLowerCase();
    if (!normalized || !pathsBySide[side].has(normalized)) return element(`${side}-root`);
    const rows = visibleRows[side];
    const nearest = nearestVisiblePath(path, rows.map(row => row.dataset.path));
    return rows.find(row => row.dataset.path === nearest) ?? element(`${side}-root`);
  }
  for (const { action, path } of flattenActions(state.definition.Actions)) for (const mapping of diagramMappings(action)) {
    const sourceRow = mapping.source !== null ? findRow("source", mapping.source) : null;
    const targetRow = mapping.target !== null ? findRow("target", mapping.target) : null;
    if (mapping.source !== null && !sourceRow || mapping.target !== null && !targetRow) continue;
    connections.push({ action, path, mapping, sourceRow, targetRow, sourceBox: sourceRow?.getBoundingClientRect(), targetBox: targetRow?.getBoundingClientRect() });
  }
  const offsets = connectionPortOffsets(connections.map(connection => ({
    sourceKey: connection.sourceRow, sourceHeight: connection.sourceBox?.height,
    targetKey: connection.targetRow, targetHeight: connection.targetBox?.height
  })));
  const channel = document.querySelector(".mapping-lines").getBoundingClientRect();
  for (const [index, connection] of connections.entries()) {
    const { action, path, mapping, sourceRow, targetRow, sourceBox, targetBox } = connection;
    const { sourceOffset, targetOffset, hitWidth } = offsets[index];
    const sourceX = sourceBox ? sourceBox.right - bounds.left : channel.left + channel.width / 2 - bounds.left;
    const targetX = targetBox ? targetBox.left - bounds.left : channel.left + channel.width / 2 - bounds.left;
    const fallbackY = sourceBox ? sourceBox.top + sourceBox.height / 2 + sourceOffset - bounds.top : targetBox ? targetBox.top + targetBox.height / 2 + targetOffset - bounds.top : bounds.height / 2;
    const start = fallbackY;
    const end = targetBox ? targetBox.top + targetBox.height / 2 + targetOffset - bounds.top : fallbackY;
    if (!connectionHasVisibleEndpoint(start, end, bounds.height)) continue;
    const danglingValue = !sourceBox && !targetBox;
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.setAttribute("role", "button");
    group.setAttribute("tabindex", "0");
    group.setAttribute("aria-label", `Select ${actionLabel(action)} mapping from ${mapping.source === null ? "expression" : mapping.source || "source"} to ${mapping.target === null ? (mapping.targetLabel || "center dot") : mapping.target || "target"}`);
    group.dataset.actionPath = JSON.stringify(path);
    group.dataset.sourcePath = sourceRow?.dataset.path ?? (mapping.source !== null ? "$root" : "");
    group.dataset.targetPath = targetRow?.dataset.path ?? (mapping.target !== null ? "$root" : "");
    const points = danglingValue
      ? `${sourceX - 8},${start} ${targetX + 8},${end}`
      : `${sourceX},${start} ${(sourceX + targetX) / 2 - 8},${start} ${(sourceX + targetX) / 2 + 8},${end} ${targetX},${end}`;
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("points", points);
    line.setAttribute("fill", "none");
    const connectionKey = JSON.stringify([path, mapping.source, mapping.target, !!mapping.reverse]);
    const selectedPath = selectedEndpoint?.path.replaceAll(/\([^)]*\)/g, "");
    const selectedRow = selectedEndpoint?.side === "source" ? sourceRow : targetRow;
    const endpointPath = selectedRow?.dataset.path;
    const endpointSelected = endpointPath === selectedPath || endpointPath?.startsWith(`${selectedPath}.`);
    const selected = selectedConnection ? selectedConnection === connectionKey : endpointSelected || JSON.stringify(path) === JSON.stringify(state.selection);
    line.setAttribute("stroke", selected ? "#1c718d" : "#48934d");
    line.setAttribute("stroke-width", selected ? "2.5" : "1.5");
    line.setAttribute("pointer-events", "none");
    if (action.Disabled) line.setAttribute("stroke-dasharray", "4 4");
    const sourcePort = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    const dotAtTarget = mapping.target === null || mapping.reverse && mapping.source !== null;
    sourcePort.setAttribute("cx", String(dotAtTarget ? targetX : sourceX)); sourcePort.setAttribute("cy", String(dotAtTarget ? end : start)); sourcePort.setAttribute("r", "3.5");
    sourcePort.setAttribute("fill", mapping.source === null || mapping.target === null ? "#48934d" : "white"); sourcePort.setAttribute("stroke", mapping.source === null || mapping.target === null ? "#48934d" : "#6682a6");
    sourcePort.setAttribute("pointer-events", "none");
    const arrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
    arrow.setAttribute("d", mapping.reverse
      ? `M ${sourceX + 7} ${start - 4} L ${sourceX} ${start} L ${sourceX + 7} ${start + 4}`
      : `M ${targetX - 7} ${end - 4} L ${targetX} ${end} L ${targetX - 7} ${end + 4}`);
    arrow.setAttribute("fill", "none"); arrow.setAttribute("stroke", "#6682a6");
    arrow.setAttribute("pointer-events", "none");
    if (mapping.reverse ? mapping.source === null : mapping.target === null) arrow.setAttribute("display", "none");
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    hit.setAttribute("points", points); hit.setAttribute("fill", "none");
    hit.setAttribute("stroke", "transparent"); hit.setAttribute("stroke-width", String(hitWidth)); hit.setAttribute("pointer-events", "stroke");
    const selectAction = () => {
      selectedConnection = connectionKey;
      selectedMarker = null;
      state.select(path);
      revealReferences({ source: mapping.source ? [mapping.source] : [], target: mapping.target ? [mapping.target] : [] });
      renderActions();
      const row = [...element("actions").querySelectorAll("button.action-row")].find(item => item.dataset.actionPath === JSON.stringify(path));
      const scroller = document.querySelector(".action-scroll");
      if (row && scroller) scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 2 + row.getBoundingClientRect().height / 2;
    };
    hit.addEventListener("click", selectAction);
    group.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectAction(); }
    });
    group.append(line, sourcePort, arrow, hit);
    svg.append(group);
  }
}

function renderTrees() {
  for (const side of ["source", "target"]) {
    const tree = element(`${side}-tree`);
    tree.replaceChildren();
    const root = document.createElement("button");
    root.type = "button";
    root.className = "message-root";
    root.id = `${side}-root`;
    root.dataset.path = "";
    bindEndpoint(root, side, "");
    root.textContent = side;
    tree.append(root);
    const children = document.createElement("div");
    children.className = "message-children";
    (segments[side] ?? []).forEach((node, index) => children.append(createSegment(node, side, 0, "", index + 1)));
    tree.append(children);
  }
  requestAnimationFrame(drawConnections);
}

function clearActionDropIndicators() {
  for (const row of element("actions").querySelectorAll(".drop-before, .drop-after, .drop-inside")) {
    row.classList.remove("drop-before", "drop-after", "drop-inside");
  }
}

function setupActionDrop(row, targetPath, action, branch) {
  function placement(event) {
    if (branch) return "inside";
    const bounds = row.getBoundingClientRect();
    const fraction = bounds.height ? (event.clientY - bounds.top) / bounds.height : .5;
    return actionDropPlacement(fraction, Array.isArray(action?.True) || Array.isArray(action?.Actions) || Array.isArray(action?.Cases));
  }
  row.addEventListener("dragover", event => {
    if (!draggedActionPath || !event.dataTransfer.types.includes(actionMime)) return;
    const where = placement(event);
    clearActionDropIndicators();
    if (!where || !state.canMoveTo(draggedActionPath, targetPath, where, branch)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    row.classList.add(`drop-${where}`);
  });
  row.addEventListener("dragleave", event => {
    if (!row.contains(event.relatedTarget)) row.classList.remove("drop-before", "drop-after", "drop-inside");
  });
  row.addEventListener("drop", event => {
    if (!draggedActionPath || !event.dataTransfer.types.includes(actionMime)) return;
    const where = placement(event);
    if (!where || !state.canMoveTo(draggedActionPath, targetPath, where, branch)) return;
    event.preventDefault();
    event.stopPropagation();
    clearActionDropIndicators();
    if (state.moveTo(draggedActionPath, targetPath, where, branch)) {
      draggedActionPath = null;
      selectedConnection = null;
      selectedMarker = null;
      renderActions();
    }
  });
}

function renderActions({ preserveInspector = false } = {}) {
  const list = element("actions");
  list.replaceChildren();
  const rows = actionTableRows(state.definition.Actions);
  const count = flattenActions(state.definition.Actions).length;
  element("action-count").textContent = `${count} ${count === 1 ? "action" : "actions"}`;
  rows.forEach(({ action, path, depth, marker, ownerPath }, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `action-row${marker ? " action-marker" : ""}`;
    if (!marker) {
      row.setAttribute("aria-pressed", String(JSON.stringify(path) === JSON.stringify(state.selection)));
      row.dataset.actionPath = JSON.stringify(path);
      row.draggable = true;
      row.addEventListener("dragstart", event => {
        draggedActionPath = [...path];
        event.dataTransfer.setData(actionMime, JSON.stringify(path));
        event.dataTransfer.effectAllowed = "move";
      });
      row.addEventListener("dragend", () => { draggedActionPath = null; clearActionDropIndicators(); });
      setupActionDrop(row, path, action);
    } else if (marker && ownerPath) {
      row.setAttribute("aria-pressed", String(selectedMarker?.marker === marker && JSON.stringify(selectedMarker.ownerPath) === JSON.stringify(ownerPath) && JSON.stringify(state.selection) === JSON.stringify(ownerPath)));
      row.dataset.actionPath = JSON.stringify(ownerPath);
      if (marker === "else") setupActionDrop(row, ownerPath, null, "False");
      if (marker === "endeach") setupActionDrop(row, ownerPath, null, "Actions");
      row.addEventListener("click", () => {
        selectedConnection = null;
        selectedMarker = { marker, ownerPath: [...ownerPath] };
        state.select(ownerPath);
        renderActions();
      });
    }
    const number = document.createElement("span"); number.className = "action-number"; number.textContent = String(index + 1);
    const kind = document.createElement("span"); kind.className = "action-kind"; kind.style.paddingLeft = `${depth * 14}px`; kind.textContent = marker ?? actionLabel(action).toLowerCase();
    const values = marker ? [] : [action.Condition, action.Property ?? action.TargetObj, action.Value ?? action.SourceObj ?? action.Code ?? action.SQL ?? action.Trace ?? action.Text, action.Class ?? action.Key ?? action.Name];
    row.append(number, kind);
    for (const value of values) {
      const cell = document.createElement("span"); cell.className = "action-cell"; cell.textContent = value ?? ""; cell.title = value ?? "";
      row.append(cell);
    }
    if (!marker) row.addEventListener("click", () => {
      selectedConnection = null;
      selectedMarker = null;
      state.select(path);
      if (action.ClassName === "Ens.DTL.If" || action.ClassName === "Ens.DTL.Assign" && action.Action === "set") revealReferences(actionReferences(action));
      renderActions();
    });
    list.append(row);
  });
  if (!preserveInspector) renderInspector();
  element("undo").disabled = !state.past.length;
  element("redo").disabled = !state.future.length;
  element("remove").disabled = !state.selection;
  const currentAction = state.selection && actionAt(state.definition, state.selection);
  const markerSelected = selectedMarker && JSON.stringify(selectedMarker.ownerPath) === JSON.stringify(state.selection);
  element("add-inside").disabled = !markerSelected && !Array.isArray(currentAction?.True) && !Array.isArray(currentAction?.Actions) && !Array.isArray(currentAction?.Cases);
  const selectedPath = state.selection;
  const siblings = selectedPath?.slice(0, -1).reduce((value, part) => value?.[part], state.definition.Actions);
  element("move-up").disabled = !selectedPath || selectedPath.at(-1) === 0;
  element("move-down").disabled = !selectedPath || !Array.isArray(siblings) || selectedPath.at(-1) >= siblings.length - 1;
  element("move-in").disabled = !state.canIndent();
  element("move-out").disabled = !state.canOutdent();
  requestAnimationFrame(drawConnections);
}

function renderInspector() {
  const container = element("properties");
  container.replaceChildren();
  const action = state.selection && actionAt(state.definition, state.selection);
  element("action-type").textContent = action ? actionLabel(action) : "";
  if (!action) { const empty = document.createElement("p"); empty.textContent = "Select an action"; container.append(empty); return; }
  const allowed = ["Condition", "Property", "Value", "TargetObj", "SourceObj", "Class", "Key", "Aux", "Code", "SQL", "Trace", "Text", "Name"];
  const keys = [...allowed.filter(key => Object.hasOwn(action, key)), "Disabled", "Annotation"];
  const labels = { TargetObj: "Target", SourceObj: "Source", Class: "Transform", Aux: "Auxiliary expression", Annotation: "Description" };
  if (!keys.length) { const empty = document.createElement("p"); empty.textContent = "No editable properties"; container.append(empty); }
  for (const key of keys) {
    const label = document.createElement("label"); label.className = "property-field";
    const caption = document.createElement("span"); caption.textContent = labels[key] ?? key;
    const input = document.createElement(key === "Disabled" ? "input" : "textarea");
    if (key === "Disabled") { input.type = "checkbox"; input.checked = !!action.Disabled; label.classList.add("property-toggle"); }
    else input.value = action[key] ?? "";
    input.setAttribute("aria-label", labels[key] ?? key);
    input.addEventListener("change", () => { state.setField(key, key === "Disabled" ? input.checked : input.value); renderActions({ preserveInspector: true }); });
    if (key === "Class" && action.ClassName === "Ens.DTL.SubTransform") {
      input.readOnly = true;
      const picker = document.createElement("div");
      picker.className = "transform-picker";
      const select = document.createElement("button");
      select.type = "button";
      select.className = "button";
      select.textContent = action.Class ? "Change transform" : "Find transform";
      select.disabled = !names.length;
      select.addEventListener("click", () => transformFinder?.open(names, action.Class));
      picker.append(input, select);
      label.append(caption, picker);
    } else if (key === "Condition" || key === "Value") {
      const heading = document.createElement("div"); heading.className = "property-heading";
      heading.append(caption, conditionButton(`Edit ${key.toLowerCase()}`, "SquareFunction", () => openExpressionEditor(key)));
      label.append(heading, input);
    } else label.append(caption, input);
    container.append(label);
  }
}

async function openExpressionEditor(field) {
  const action = state?.selection && actionAt(state.definition, state.selection);
  if (!action || !["Condition", "Value"].includes(field) || typeof action[field] !== "string") return;
  conditionSelection = { path: [...state.selection], field };
  conditionRequest?.abort();
  conditionRequest = new AbortController();
  const { signal } = conditionRequest;
  conditionEditor?.destroy();
  conditionEditor = null;
  element("condition-content").replaceChildren();
  const sourceInput = element("condition-source");
  sourceInput.value = action[field];
  element("expression-title").textContent = field === "Condition" ? "Condition Editor" : "Value Editor";
  element("condition-dialog").setAttribute("aria-label", field === "Condition" ? "Condition editor" : "Value editor");
  element("condition-apply").disabled = true;
  element("condition-loading").textContent = "Loading functions...";
  element("condition-loading").hidden = false;
  element("condition-dialog").showModal();
  let functions = [];
  let assistant = conditionMetadata(functions);
  let renderedValue = sourceInput.value;
  function mountEditor(source) {
    conditionEditor?.destroy();
    conditionEditor = null;
    element("condition-content").replaceChildren();
    conditionEditor = createConditionEditor(document, {
      source, assistant, parser, button: conditionButton,
      onChange(value, error) {
        renderedValue = value;
        sourceInput.value = value;
        element("condition-apply").disabled = !!error;
      }
    });
    element("condition-content").append(conditionEditor.element);
  }
  function commitSource() {
    if (sourceInput.value !== renderedValue) mountEditor(sourceInput.value);
  }
  sourceInput.onkeydown = event => {
    if (event.key === "Enter") { event.preventDefault(); commitSource(); }
  };
  sourceInput.onblur = commitSource;
  try {
    const response = await api.functions(signal);
    if (!Array.isArray(response)) throw new TypeError("Invalid functions response.");
    functions = response;
    assistant = conditionMetadata(functions);
    element("condition-loading").hidden = true;
  } catch (error) {
    if (signal.aborted) return;
    element("condition-loading").textContent = "Functions could not be loaded. Operators remain available.";
  }
  if (signal.aborted) return;
  mountEditor(sourceInput.value);
}

element("condition-cancel").addEventListener("click", () => element("condition-dialog").close());
element("condition-dialog").addEventListener("close", () => {
  conditionRequest?.abort();
  conditionEditor?.destroy();
  conditionEditor = null;
  element("condition-source").onkeydown = null;
  element("condition-source").onblur = null;
});
element("condition-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!conditionEditor || !conditionSelection) return;
  state.select(conditionSelection.path);
  state.setField(conditionSelection.field, conditionEditor.value);
  element("condition-dialog").close();
  renderActions();
});

async function loadTransformation(name) {
  if (!names.includes(name)) { status.textContent = "Transformation not found."; return; }
  if (state?.definition.ClassName === name) return;
  if (state?.past.length && !window.confirm("Discard local changes and open another transformation?")) return;
  request?.abort();
  request = new AbortController();
  const { signal } = request;
  status.hidden = false;
  status.textContent = "Loading transformation...";
  try {
    const definition = await workflow.open(name, signal);
    const nextSegments = await api.segments(definition, signal);
    if (signal.aborted) return;
    if (!Array.isArray(nextSegments.source) || !Array.isArray(nextSegments.target)) throw new TypeError("Invalid segment response.");
    activateTransformation(definition, nextSegments, name);
  } catch (error) {
    if (!signal.aborted) status.textContent = error.message;
  }
}

function activateTransformation(definition, nextSegments, name = definition.ClassName) {
  state = new DtlState(definition);
  segments = nextSegments;
  pathsBySide = { source: schemaPaths(segments.source), target: schemaPaths(segments.target) };
  selectedEndpoint = null;
  selectedConnection = null;
  selectedMarker = null;
  element("transform-name").textContent = definition.ClassName ?? name;
  element("source-type").textContent = [definition.SourceClass, definition.SourceDocType].filter(Boolean).join(" / ");
  element("target-type").textContent = [definition.TargetClass, definition.TargetDocType].filter(Boolean).join(" / ");
  workspace.hidden = false;
  saveButton.disabled = !!definition.ReadOnly;
  element("save-as").disabled = false;
  element("compile").disabled = false;
  element("test").disabled = false;
  exportButton.disabled = false;
  status.hidden = false;
  status.textContent = "Transformation loaded. Save to persist draft changes.";
  renderTrees();
  renderActions();
  const url = new URL(location.href); url.searchParams.set("DTL", name); history.replaceState(null, "", url);
}

const finder = createFinder(document, { title: "Open Transformation", itemLabel: "Transformation", onSelect: loadTransformation });
document.body.append(finder.element);
openButton.addEventListener("click", () => finder.open(names, state?.definition.ClassName));
const newDialog = element("new-dialog");
const newForm = element("new-form");
const newName = element("new-name");
const newError = element("new-error");
const saveAsDialog = element("save-as-dialog");
const saveAsForm = element("save-as-form");
const saveAsName = element("save-as-name");
const saveAsError = element("save-as-error");

element("new").addEventListener("click", () => {
  if (state?.past.length && !window.confirm("Discard local changes and create a new transformation?")) return;
  const current = state?.definition ?? {};
  const base = current.ClassName ?? "Demo.Transformations.NewTransformation";
  const packageName = base.includes(".") ? base.slice(0, base.lastIndexOf(".")) : "Demo.Transformations";
  let suffix = 1;
  let proposed = `${packageName}.NewTransformation`;
  while (names.includes(proposed)) proposed = `${packageName}.NewTransformation${++suffix}`;
  newName.value = proposed;
  element("new-source-class").value = current.SourceClass ?? "EnsLib.HL7.Message";
  element("new-target-class").value = current.TargetClass ?? "EnsLib.HL7.Message";
  element("new-source-doc-type").value = current.SourceDocType ?? "";
  element("new-target-doc-type").value = current.TargetDocType ?? "";
  newError.hidden = true;
  newError.textContent = "";
  newDialog.showModal();
  newName.focus();
  newName.select();
});
element("new-cancel").addEventListener("click", () => newDialog.close());
newForm.addEventListener("submit", async event => {
  event.preventDefault();
  const name = newName.value.trim();
  if (!isClassName(name)) { newError.textContent = "Enter a valid dotted transformation class name."; newError.hidden = false; return; }
  if (names.includes(name)) { newError.textContent = "A transformation with that class name already exists."; newError.hidden = false; return; }
  const definition = {
    ClassName: name,
    Disabled: false,
    Expanded: true,
    Language: "objectscript",
    SourceClass: element("new-source-class").value.trim(),
    TargetClass: element("new-target-class").value.trim(),
    Create: "new",
    ReportErrors: true,
    IgnoreMissingSource: true,
    TreatEmptyAsNull: false,
    GenerateEmptySegments: false,
    Actions: [],
    ReadOnly: 0,
    isSourceClassVDoc: state?.definition.isSourceClassVDoc ?? true,
    isTargetClassVDoc: state?.definition.isTargetClassVDoc ?? true
  };
  const sourceDocType = element("new-source-doc-type").value.trim();
  const targetDocType = element("new-target-doc-type").value.trim();
  if (sourceDocType) definition.SourceDocType = sourceDocType;
  if (targetDocType) definition.TargetDocType = targetDocType;
  newError.hidden = true;
  try {
    const saved = await workflow.create(name, definition);
    if (!names.includes(name)) names.push(name);
    const nextSegments = await api.segments(saved);
    activateTransformation(saved, nextSegments, name);
    newDialog.close();
  } catch (error) { newError.textContent = error.message; newError.hidden = false; }
});

element("save").addEventListener("click", async () => {
  if (!state || state.definition.ReadOnly) return;
  const name = state.definition.ClassName;
  try {
    const saved = await workflow.save(name, state.definition);
    if (saved) state.definition = saved;
    state.past = [];
    state.future = [];
    status.textContent = `Saved ${name}.`;
    renderActions();
  } catch (error) { status.textContent = error.message; }
});

element("save-as").addEventListener("click", () => {
  if (!state) return;
  saveAsName.value = `${state.definition.ClassName}Copy`;
  saveAsError.hidden = true;
  saveAsError.textContent = "";
  saveAsDialog.showModal();
  saveAsName.focus();
  saveAsName.select();
});
element("save-as-cancel").addEventListener("click", () => saveAsDialog.close());
saveAsForm.addEventListener("submit", async event => {
  event.preventDefault();
  const name = saveAsName.value.trim();
  if (!isClassName(name)) { saveAsError.textContent = "Enter a valid dotted transformation class name."; saveAsError.hidden = false; return; }
  if (names.includes(name)) { saveAsError.textContent = "A transformation with that class name already exists."; saveAsError.hidden = false; return; }
  const definition = structuredClone(state.definition);
  definition.ClassName = name;
  delete definition.Timestamp;
  definition.ReadOnly = 0;
  saveAsError.hidden = true;
  try {
    const saved = await workflow.saveAs(name, definition);
    if (!names.includes(name)) names.push(name);
    const nextSegments = await api.segments(saved);
    activateTransformation(saved, nextSegments, name);
    saveAsDialog.close();
  } catch (error) { saveAsError.textContent = error.message; saveAsError.hidden = false; }
});

async function runTransformOperation(operation) {
  if (!state) return;
  status.textContent = `${operation === "compile" ? "Compiling" : "Testing"} ${state.definition.ClassName}...`;
  try {
    const result = await workflow[operation](state.definition.ClassName, state.definition);
    status.textContent = result?.message ?? `${operation === "compileDefinition" ? "Compile" : "Test"} request completed.`;
  } catch (error) { status.textContent = error.message; }
}
element("compile").addEventListener("click", () => runTransformOperation("compile"));
element("test").addEventListener("click", () => transformTestDialog?.open(state?.definition.ClassName));

transformFinder = createFinder(document, {
  title: "Select Transformation",
  itemLabel: "Transformation",
  confirmLabel: "Select",
  onSelect(name) {
    if (state?.setField("Class", name)) renderActions();
  }
});
document.body.append(transformFinder.element);
for (const [id, direction] of [["move-up", -1], ["move-down", 1]]) element(id).addEventListener("click", () => { if (state?.move(direction)) { selectedMarker = null; renderActions(); } });
for (const [id, method] of [["undo", "undo"], ["redo", "redo"], ["remove", "remove"], ["move-in", "indent"], ["move-out", "outdent"]]) element(id).addEventListener("click", () => { if (state?.[method]()) { selectedConnection = null; selectedMarker = null; renderActions(); } });
document.addEventListener("keydown", event => {
  if (event.key !== "Delete" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']")) return;
  if (state?.remove()) {
    event.preventDefault();
    selectedConnection = null;
    renderActions();
  }
});
function addAction(placement) {
  const type = element("add-type").value;
  const marker = selectedMarker && JSON.stringify(selectedMarker.ownerPath) === JSON.stringify(state?.selection) ? selectedMarker : null;
  if (state?.add(type, placement, ["set", "foreach"].includes(type) ? selectedEndpoint : null, marker)) {
    selectedMarker = null;
    renderActions();
  }
}
element("add-after").addEventListener("click", () => addAction("after"));
element("add-inside").addEventListener("click", () => addAction("inside"));
exportButton.addEventListener("click", () => {
  if (!state) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(state.definition, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = `${state.definition.ClassName ?? "transformation"}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
});
for (const side of ["source", "target"]) element(`${side}-tree`).addEventListener("scroll", drawConnections);
window.addEventListener("resize", drawConnections);
window.addEventListener("beforeunload", event => {
  if (!state?.past.length) return;
  event.preventDefault();
  event.returnValue = "";
});

try {
  const configResponse = await fetch("./config.json", { cache: "no-store" });
  if (!configResponse.ok) throw new Error("Could not load configuration.");
  const config = await configResponse.json();
  const apiBase = new URL(config.apiBase, location.origin);
  if (!["http:", "https:"].includes(apiBase.protocol) || apiBase.search || apiBase.hash) throw new Error("Invalid API base URL.");
  const namespace = new URL(location.href).searchParams.get("$NAMESPACE") ?? config.defaultNamespace;
  if (!namespace?.trim()) throw new Error("$NAMESPACE is required.");
  let fetchImpl = window.fetch.bind(window);
  if (config.auth?.enabled !== false) {
    const authBase = apiBase.href.replace(/\/v\d+\/?$/, "");
    let storage; try { storage = sessionStorage; } catch {}
    authenticator = createAuthenticator({ authBase, protectedUrls: [apiBase.href], storage, fetchImpl, onAuthenticationRequired: () => login.requestLogin() });
    login = createLoginController({ authenticator, document, onSignedOut() { location.reload(); }, onSignedIn() { location.reload(); } });
    element("account").append(login.account);
    document.body.append(login.dialog);
    authenticator.subscribe(auth => { workspace.hidden = !auth.authenticated; });
    await login.ensureAuthenticated({ afterInitialize: () => window.irisVSCodeAuth?.attach(authenticator, authBase) });
    fetchImpl = authenticator.fetch;
    window.addEventListener("pagehide", event => { if (!event.persisted) { window.irisVSCodeAuth?.dispose(); login.destroy(); authenticator.dispose(); } }, { once: true });
  }
  api = createDtlApi({ apiBase: apiBase.href, namespace: namespace.trim() }, { fetchImpl });
  workflow = createEditorWorkflow({
    load: (name, signal) => api.definition(name, signal),
    put: (name, definition, signal) => api.saveDefinition(name, definition, signal),
    post: (name, definition, signal) => api.createDefinition(name, definition, signal),
    compile: (name, definition, signal) => api.compileDefinition(name, definition, signal),
    getTestCase: (name, signal) => api.testCase(name, signal),
    test: (name, payload, signal) => api.testDefinition(name, payload, signal)
  });
  transformTestDialog = createTransformTestDialog(document, {
    getTestCase: (name, signal) => workflow.getTestCase(name, signal),
    runTest: (name, payload, signal) => workflow.test(name, payload, signal)
  });
  document.body.append(transformTestDialog.element);
  element("environment").textContent = location.host;
  element("namespace").textContent = namespace.trim();
  const response = await api.transforms();
  if (!Array.isArray(response.transforms) || response.transforms.some(name => typeof name !== "string")) throw new TypeError("Invalid transformation list.");
  names = response.transforms;
  openButton.disabled = !names.length;
  const requested = new URL(location.href).searchParams.get("DTL");
  if (requested && !names.includes(requested)) status.textContent = `Unknown transformation: ${requested}`;
  else if (names.length) await loadTransformation(requested || names[0]);
  else status.textContent = "No transformations available.";
} catch (error) { status.textContent = error.message; }