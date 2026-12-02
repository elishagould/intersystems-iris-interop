export function flattenActions(actions, parent = [], depth = 0) {
  const rows = [];
  for (const [index, action] of actions.entries()) {
    const path = [...parent, index];
    rows.push({ action, path, depth });
    for (const branch of ["True", "False", "Actions", "Cases"]) {
      if (Array.isArray(action[branch])) rows.push(...flattenActions(action[branch], [...path, branch], depth + 1));
    }
  }
  return rows;
}

export function actionAt(definition, path) {
  return path.reduce((value, part) => value?.[part], definition.Actions);
}

function actionListAt(definition, path) {
  if (!Array.isArray(path) || path.length % 2 !== 0) return null;
  let list = definition.Actions;
  for (let index = 0; index < path.length; index += 2) {
    const position = path[index];
    const branch = path[index + 1];
    if (!Array.isArray(list) || !Number.isInteger(position) || position < 0 || !["True", "False", "Actions", "Cases"].includes(branch)) return null;
    list = list[position]?.[branch];
  }
  return Array.isArray(list) ? list : null;
}

function validActionPath(definition, path) {
  if (!Array.isArray(path) || path.length % 2 !== 1) return false;
  const index = path.at(-1);
  const list = actionListAt(definition, path.slice(0, -1));
  return Number.isInteger(index) && index >= 0 && !!list && index < list.length && !!list[index];
}

function childBranch(action) {
  if (Array.isArray(action?.Cases)) return "Cases";
  if (Array.isArray(action?.True)) return "True";
  if (Array.isArray(action?.Actions)) return "Actions";
  return null;
}

function adjustedPathAfterRemoval(path, source) {
  const parent = source.slice(0, -1);
  const sharedParent = parent.every((part, index) => path[index] === part);
  if (!sharedParent || typeof path[parent.length] !== "number" || path[parent.length] <= source.at(-1)) return [...path];
  const result = [...path];
  result[parent.length]--;
  return result;
}

export function actionTableRows(actions, parent = [], depth = 0) {
  const rows = [];
  for (const [index, action] of actions.entries()) {
    const path = [...parent, index];
    rows.push({ action, path, depth });
    if (Array.isArray(action.True)) rows.push(...actionTableRows(action.True, [...path, "True"], depth + 1));
    if (action.ClassName === "Ens.DTL.If") {
      rows.push({ marker: "else", depth, ownerPath: path });
      if (Array.isArray(action.False)) rows.push(...actionTableRows(action.False, [...path, "False"], depth + 1));
    }
    if (Array.isArray(action.Actions)) rows.push(...actionTableRows(action.Actions, [...path, "Actions"], depth + 1));
    if (action.ClassName === "Ens.DTL.If") rows.push({ marker: "endif", depth, ownerPath: path });
    if (action.ClassName === "Ens.DTL.ForEach") rows.push({ marker: "endeach", depth, ownerPath: path });
    if (Array.isArray(action.Cases)) rows.push(...actionTableRows(action.Cases, [...path, "Cases"], depth + 1));
  }
  return rows;
}

function expressionReferences(text) {
  const expression = String(text ?? "").trim();
  if (/^(source|target)$/i.test(expression)) return [{ side: expression.toLowerCase(), path: "" }];
  const references = [];
  const pattern = /"(?:[^"]|"")*"|(?<![A-Za-z0-9%])(source|target)\.(?:\{([^}]+)\}|([%A-Za-z_][\w%]*(?:\([^)]*\))?(?:\.[%A-Za-z_][\w%]*(?:\([^)]*\))?)*))/gi;
  for (const match of expression.matchAll(pattern)) {
    if (match[1]) references.push({ side: match[1].toLowerCase(), path: match[2] ?? match[3] });
  }
  return references;
}

export function actionReferences(action) {
  const references = { source: [], target: [] };
  const seen = new Set();
  for (const key of ["Condition", "Property", "Value", "SourceObj", "TargetObj", "Aux"]) {
    for (const reference of expressionReferences(action?.[key])) {
      const identity = `${reference.side}:${reference.path.toLowerCase()}`;
      if (!seen.has(identity)) { seen.add(identity); references[reference.side].push(reference.path); }
    }
  }
  return references;
}

export function alignedScrollPositions(groups) {
  const active = groups.map(group => {
    if (!group.positions.length) return null;
    const midpoint = (Math.min(...group.positions) + Math.max(...group.positions)) / 2;
    const maximumScroll = Math.max(0, group.scrollHeight - group.viewportHeight);
    return { midpoint, maximumScroll, minimumY: Math.max(0, midpoint - maximumScroll), maximumY: Math.min(group.viewportHeight, midpoint), viewportHeight: group.viewportHeight };
  });
  const available = active.filter(Boolean);
  if (!available.length) return groups.map(() => null);
  const minimum = Math.max(...available.map(group => group.minimumY));
  const maximum = Math.min(...available.map(group => group.maximumY));
  const center = Math.min(...available.map(group => group.viewportHeight)) / 2;
  const desired = minimum <= maximum ? Math.max(minimum, Math.min(maximum, center)) : (minimum + maximum) / 2;
  return active.map(group => group ? Math.max(0, Math.min(group.maximumScroll, group.midpoint - desired)) : null);
}

export function connectionHasVisibleEndpoint(start, end, height) {
  return height > 0 && ((start >= 0 && start <= height) || (end >= 0 && end <= height));
}

export function connectionPortOffsets(connections, spacing = 6) {
  const result = connections.map(() => ({ sourceOffset: 0, targetOffset: 0, hitWidth: 10 }));
  for (const side of ["source", "target"]) {
    const groups = new Map();
    connections.forEach((connection, index) => {
      const key = connection[`${side}Key`];
      if (key == null) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(index);
    });
    for (const indices of groups.values()) {
      if (indices.length < 2) continue;
      const height = Math.max(0, Number(connections[indices[0]][`${side}Height`]) || 0);
      const gap = Math.min(spacing, Math.max(0, height - 8) / (indices.length - 1));
      for (const [order, index] of indices.entries()) {
        result[index][`${side}Offset`] = (order - (indices.length - 1) / 2) * gap;
        result[index].hitWidth = Math.min(result[index].hitWidth, Math.max(2, gap));
      }
    }
  }
  return result;
}

export function mappingReferences(action) {
  const value = String(action.SourceObj ?? action.Value ?? "");
  const property = String(action.TargetObj ?? action.Property ?? "");
  return expressionReferences(value).flatMap(from => expressionReferences(property).flatMap(to => {
    if (from.side === to.side) return [];
    return [{ source: from.side === "source" ? from.path : to.path, target: from.side === "target" ? from.path : to.path, ...(from.side === "target" ? { reverse: true } : {}) }];
  }));
}

export function diagramMappings(action) {
  const rawValue = action.SourceObj ?? action.Value;
  const value = typeof rawValue === "string" ? rawValue.trim() : "";
  const property = typeof (action.TargetObj ?? action.Property) === "string" ? (action.TargetObj ?? action.Property).trim() : "";
  if (typeof rawValue !== "string" || !value && !property) return [];
  const from = expressionReferences(value);
  const to = expressionReferences(property);
  const mappings = mappingReferences(action);
  if (mappings.length) return mappings;
  if (to.length) {
    return to.map(reference => reference.side === "target"
      ? { source: null, target: reference.path, targetLabel: property }
      : { source: reference.path, target: null, targetLabel: property, reverse: true });
  }
  const targets = to.filter(reference => reference.side === "target");
  if (!from.length) {
    return (targets.length ? targets.map(reference => reference.path) : [null])
      .map(target => ({ source: null, target, targetLabel: property }));
  }
  if (!to.length) {
    return from.filter(reference => reference.side === "source")
      .map(reference => ({ source: reference.path, target: null, targetLabel: property }));
  }
  return [];
}

export function segmentPath(parent, name) {
  if (!parent) return name.startsWith(":") ? name.slice(1) : name;
  if (name.startsWith(":") || name.startsWith(".")) return `${parent}${name}`;
  return `${parent}.${name}`;
}

export function schemaPaths(nodes) {
  const paths = new Set();
  function visit(items, parent = "") {
    for (const node of items ?? []) {
      if (typeof node?.name !== "string") continue;
      const path = segmentPath(parent, node.name);
      paths.add(path.replaceAll(/\([^)]*\)/g, "").toLowerCase());
      if (Array.isArray(node.children)) visit(node.children, path);
    }
  }
  visit(nodes);
  return paths;
}

export function nearestVisiblePath(path, visiblePaths) {
  const normalized = String(path ?? "").replaceAll(/\([^)]*\)/g, "").toLowerCase();
  return visiblePaths.filter(candidate => {
    const lower = candidate.toLowerCase();
    return normalized === lower || normalized.startsWith(`${lower}.`) || normalized.startsWith(`${lower}:`);
  })
    .sort((first, second) => second.length - first.length)[0] ?? null;
}

export function mappingExpression(side, path, isVirtualDocument = true) {
  if (!["source", "target"].includes(side) || typeof path !== "string" || /[{}]/.test(path)) throw new TypeError("Invalid mapping endpoint.");
  if (!path) return side;
  const resolved = path.replaceAll("()", "(1)");
  return isVirtualDocument ? `${side}.{${resolved}}` : `${side}.${resolved}`;
}

function collectionExpression(side, path, isVirtualDocument) {
  if (!["source", "target"].includes(side) || typeof path !== "string" || /[{}]/.test(path)) throw new TypeError("Invalid mapping endpoint.");
  return !path ? side : isVirtualDocument ? `${side}.{${path}}` : `${side}.${path}`;
}

function foreachContexts(actions, path) {
  const contexts = [];
  let current = actions;
  for (const part of path) {
    if (typeof part === "number") {
      const action = current?.[part];
      if (action?.ClassName === "Ens.DTL.ForEach") {
        const match = /^(?:source|target)(?:\.\{([^{}]+)\}|\.(.+))$/i.exec(String(action.Property ?? ""));
        contexts.push({ collection: match?.[1] ?? match?.[2] ?? "", key: String(action.Key ?? "") });
      }
      current = action;
    } else current = current?.[part];
  }
  return contexts;
}

function indexedLoopPath(path, contexts) {
  let result = path;
  for (const { collection, key } of contexts) {
    if (!collection || !key || !collection.endsWith("()")) continue;
    const indexed = `${collection.slice(0, -2)}(${key})`;
    if (result === collection || result.startsWith(`${collection}.`) || result.startsWith(`${collection}:`)) {
      result = `${indexed}${result.slice(collection.length)}`;
    }
  }
  return result;
}

export class DtlState {
  constructor(definition) {
    if (!definition || !Array.isArray(definition.Actions)) throw new TypeError("Expected a DTL definition with Actions.");
    this.definition = structuredClone(definition);
    this.selection = null;
    this.past = [];
    this.future = [];
  }
  select(path) { this.selection = actionAt(this.definition, path) ? [...path] : null; }
  change(mutator, selection = this.selection) {
    const draft = structuredClone(this.definition);
    mutator(draft);
    if (JSON.stringify(draft) === JSON.stringify(this.definition)) return false;
    this.past.push({ definition: this.definition, selection: this.selection });
    this.future = [];
    this.definition = draft;
    this.selection = selection;
    return true;
  }
  setField(name, value) {
    if (!this.selection || !["Property", "Value", "Class", "TargetObj", "SourceObj", "Aux", "Condition", "Annotation", "Key", "Disabled"].includes(name)) return false;
    if (name === "Disabled" && typeof value !== "boolean") return false;
    return this.change(draft => { actionAt(draft, this.selection)[name] = value; });
  }
  addMapping(from, to, marker = null) {
    const virtual = side => ![false, 0].includes(this.definition[side === "source" ? "isSourceClassVDoc" : "isTargetClassVDoc"]);
    const current = this.selection && actionAt(this.definition, this.selection);
    const markerSelected = marker && JSON.stringify(marker.ownerPath) === JSON.stringify(this.selection);
    let branch = markerSelected
      ? marker.marker === "else" ? "False"
        : marker.marker === "endeach" ? "Actions"
          : marker.marker === "endif" ? (Array.isArray(current?.False) ? "False" : "True") : null
      : null;
    if (!branch && !markerSelected) branch = Array.isArray(current?.True) ? "True" : Array.isArray(current?.Actions) ? "Actions" : null;
    let parentPath = this.selection?.slice(0, -1) ?? [];
    let index = this.selection ? this.selection.at(-1) + 1 : this.definition.Actions.length;
    if (branch && this.selection) {
      parentPath = [...this.selection, branch];
      index = 0;
    }
    const contexts = foreachContexts(this.definition.Actions, parentPath);
    const value = mappingExpression(from.side, indexedLoopPath(from.path, contexts), virtual(from.side));
    const property = mappingExpression(to.side, indexedLoopPath(to.path, contexts), virtual(to.side));
    return this.change(draft => {
      if (branch === "False") {
        const owner = this.selection.reduce((valueAtPath, part) => valueAtPath[part], draft.Actions);
        owner.False ??= [];
      }
      const items = parentPath.reduce((valueAtPath, part) => valueAtPath[part], draft.Actions);
      items.splice(index, 0, { ClassName: "Ens.DTL.Assign", Disabled: false, Expanded: true, Property: property, Value: value, Action: "set", Key: '""' });
    }, [...parentPath, index]);
  }
  setMappingEndpoint(side, path) {
    const action = this.selection && actionAt(this.definition, this.selection);
    let field;
    if (action?.ClassName === "Ens.DTL.Assign" && action.Action === "set") field = side === "source" ? "Value" : "Property";
    else if (action?.ClassName === "Ens.DTL.SubTransform") field = side === "source" ? "SourceObj" : "TargetObj";
    else if (action?.ClassName === "Ens.DTL.If") field = "Condition";
    else return false;
    if (!["source", "target"].includes(side)) return false;
    const virtual = ![false, 0].includes(this.definition[side === "source" ? "isSourceClassVDoc" : "isTargetClassVDoc"]);
    const contexts = foreachContexts(this.definition.Actions, this.selection.slice(0, -1));
    return this.setField(field, mappingExpression(side, indexedLoopPath(path, contexts), virtual));
  }
  add(type = "set", placement = "after", endpoint = null, marker = null) {
    if (type === "for each") type = "foreach";
    const current = this.selection && actionAt(this.definition, this.selection);
    if (type === "case" && current?.ClassName === "Ens.DTL.Switch" && placement === "after") placement = "inside";
    const defaults = {
      set: { ClassName: "Ens.DTL.Assign", Property: "", Value: "", Action: "set", Key: '""' },
      clear: { ClassName: "Ens.DTL.Assign", Property: "", Action: "clear", Key: '""' },
      remove: { ClassName: "Ens.DTL.Assign", Property: "", Value: "", Action: "remove", Key: '""' },
      append: { ClassName: "Ens.DTL.Assign", Property: "", Value: "", Action: "append", Key: '""' },
      insert: { ClassName: "Ens.DTL.Assign", Property: "", Value: "", Action: "insert", Key: '""' },
      if: { ClassName: "Ens.DTL.If", Condition: "", True: [] },
      subtransform: { ClassName: "Ens.DTL.SubTransform", Class: "", TargetObj: "", SourceObj: "" },
      foreach: { ClassName: "Ens.DTL.ForEach", Property: "", Key: "", Unload: false, Actions: [] },
      break: { ClassName: "Ens.DTL.Break" },
      switch: { ClassName: "Ens.DTL.Switch", Property: "", Cases: [] },
      case: { ClassName: "Ens.DTL.Case", Value: "", Actions: [] },
      code: { ClassName: "Ens.DTL.Code", Code: "" },
      sql: { ClassName: "Ens.DTL.SQL", SQL: "" },
      trace: { ClassName: "Ens.DTL.Trace", Value: "" },
      group: { ClassName: "Ens.DTL.Group", Name: "", Actions: [] },
      comment: { ClassName: "Ens.DTL.Comment", Text: "" }
    };
    if (!Object.hasOwn(defaults, type)) return false;
    let parentPath = this.selection?.slice(0, -1) ?? [];
    let index = this.selection ? this.selection.at(-1) + 1 : this.definition.Actions.length;
    let createBranch = null;
    const markerSelected = marker && JSON.stringify(marker.ownerPath) === JSON.stringify(this.selection);
    if (markerSelected) {
      if (marker.marker === "else" && current?.ClassName === "Ens.DTL.If") {
        createBranch = "False";
        parentPath = [...this.selection, createBranch];
        index = placement === "after" || placement === "inside" ? 0 : -1;
      } else if (marker.marker === "endif" && current?.ClassName === "Ens.DTL.If") {
        if (placement === "after") { parentPath = this.selection.slice(0, -1); index = this.selection.at(-1) + 1; }
        else if (placement === "inside") {
          createBranch = Array.isArray(current.False) ? "False" : "True";
          parentPath = [...this.selection, createBranch];
          index = 0;
        } else index = -1;
      } else if (marker.marker === "endeach" && current?.ClassName === "Ens.DTL.ForEach") {
        if (placement === "after") { parentPath = this.selection.slice(0, -1); index = this.selection.at(-1) + 1; }
        else if (placement === "inside") {
          createBranch = "Actions";
          parentPath = [...this.selection, createBranch];
          index = 0;
        } else index = -1;
      } else return false;
      if (index < 0) return false;
    } else if (placement === "inside") {
      const targetBranch = marker?.branch ?? childBranch(current);
      const canAddToBranch = targetBranch === "True" && Array.isArray(current?.True)
        || targetBranch === "Actions" && Array.isArray(current?.Actions)
        || targetBranch === "Cases" && Array.isArray(current?.Cases)
        || targetBranch === "False" && current?.ClassName === "Ens.DTL.If" && (!current.False || Array.isArray(current.False));
      if (!canAddToBranch) return false;
      parentPath = [...this.selection, targetBranch];
      index = 0;
    } else if (placement !== "after") return false;
    const contexts = foreachContexts(this.definition.Actions, parentPath);
    return this.change(draft => {
      if (createBranch === "False") {
        const owner = parentPath.slice(0, -1).reduce((value, part) => value[part], draft.Actions);
        owner.False ??= [];
      }
      const items = parentPath.reduce((value, part) => value[part], draft.Actions);
      const action = { ...defaults[type], Disabled: false, Expanded: true };
      if (type === "set" && endpoint && ["source", "target"].includes(endpoint.side) && typeof endpoint.path === "string") {
        const virtual = ![false, 0].includes(this.definition[endpoint.side === "source" ? "isSourceClassVDoc" : "isTargetClassVDoc"]);
        const path = indexedLoopPath(endpoint.path, contexts);
        action[endpoint.side === "source" ? "Value" : "Property"] = mappingExpression(endpoint.side, path, virtual);
      }
      if (type === "foreach") {
        action.Key = `k${Math.min(contexts.length + 1, 99)}`;
        if (endpoint && ["source", "target"].includes(endpoint.side) && typeof endpoint.path === "string") {
          const virtual = ![false, 0].includes(this.definition[endpoint.side === "source" ? "isSourceClassVDoc" : "isTargetClassVDoc"]);
          const path = indexedLoopPath(endpoint.path, contexts);
          action.Property = collectionExpression(endpoint.side, path, virtual);
        }
      }
      items.splice(index, 0, action);
    }, [...parentPath, index]);
  }
  move(direction) {
    if (!this.selection || ![-1, 1].includes(direction)) return false;
    const path = this.selection;
    const index = path.at(-1);
    const list = path.slice(0, -1).reduce((value, part) => value?.[part], this.definition.Actions);
    if (!Array.isArray(list) || index + direction < 0 || index + direction >= list.length) return false;
    return this.change(draft => {
      const items = path.slice(0, -1).reduce((value, part) => value[part], draft.Actions);
      items.splice(index + direction, 0, items.splice(index, 1)[0]);
    }, [...path.slice(0, -1), index + direction]);
  }
  canMoveTo(source, target, placement = "before", branch) {
    if (!validActionPath(this.definition, source) || !validActionPath(this.definition, target) || !["before", "after", "inside"].includes(placement)) return false;
    if (source.length <= target.length && source.every((part, index) => target[index] === part)) return false;
    if (placement !== "inside") return branch === undefined;
    const targetAction = actionAt(this.definition, target);
    const destinationBranch = branch ?? childBranch(targetAction);
    if (destinationBranch === "False") return targetAction?.ClassName === "Ens.DTL.If" && (!targetAction.False || Array.isArray(targetAction.False));
    return ["True", "Actions", "Cases"].includes(destinationBranch) && Array.isArray(targetAction?.[destinationBranch]);
  }
  moveTo(source, target, placement = "before", branch, { prepend = false } = {}) {
    if (!this.canMoveTo(source, target, placement, branch)) return false;
    const destinationBranch = placement === "inside" ? branch ?? childBranch(actionAt(this.definition, target)) : null;
    const adjustedTarget = adjustedPathAfterRemoval(target, source);
    let selection;
    return this.change(draft => {
      const sourceList = actionListAt(draft, source.slice(0, -1));
      const [moved] = sourceList.splice(source.at(-1), 1);
      const targetAction = actionAt(draft, adjustedTarget);
      if (placement === "inside") {
        const list = targetAction[destinationBranch] ?? (destinationBranch === "False" ? (targetAction.False = []) : null);
        const index = prepend ? 0 : list.length;
        list.splice(index, 0, moved);
        selection = [...adjustedTarget, destinationBranch, index];
      } else {
        const listPath = adjustedTarget.slice(0, -1);
        const list = actionListAt(draft, listPath);
        const index = adjustedTarget.at(-1) + (placement === "after" ? 1 : 0);
        list.splice(index, 0, moved);
        selection = [...listPath, index];
      }
    }, null) && (this.selection = selection, true);
  }
  canIndent() {
    if (!this.selection || !validActionPath(this.definition, this.selection)) return false;
    const next = [...this.selection.slice(0, -1), this.selection.at(-1) + 1];
    return this.canMoveTo(this.selection, next, "inside");
  }
  indent() {
    if (!this.canIndent()) return false;
    const next = [...this.selection.slice(0, -1), this.selection.at(-1) + 1];
    return this.moveTo(this.selection, next, "inside", undefined, { prepend: true });
  }
  canOutdent() {
    if (!this.selection || this.selection.length < 3 || !validActionPath(this.definition, this.selection)) return false;
    return this.canMoveTo(this.selection, this.selection.slice(0, -2), "before");
  }
  outdent() {
    if (!this.canOutdent()) return false;
    return this.moveTo(this.selection, this.selection.slice(0, -2), "before");
  }
  remove() {
    if (!this.selection) return false;
    const path = this.selection;
    return this.change(draft => {
      const items = path.slice(0, -1).reduce((value, part) => value[part], draft.Actions);
      items.splice(path.at(-1), 1);
    }, null);
  }
  undo() {
    if (!this.past.length) return false;
    this.future.push({ definition: this.definition, selection: this.selection });
    Object.assign(this, this.past.pop());
    return true;
  }
  redo() {
    if (!this.future.length) return false;
    this.past.push({ definition: this.definition, selection: this.selection });
    Object.assign(this, this.future.pop());
    return true;
  }
}

export function actionDropPlacement(fraction, canNest) {
  if (!Number.isFinite(fraction)) return null;
  if (canNest && fraction >= .25 && fraction <= .75) return "inside";
  return fraction < .5 ? "before" : "after";
}