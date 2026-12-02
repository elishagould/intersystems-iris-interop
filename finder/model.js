export function createFinderTree(names, query = "") {
  if (!Array.isArray(names) || names.some(name => typeof name !== "string")) {
    throw new TypeError("Finder names must be an array of strings.");
  }
  const root = { children: new Map(), name: "", path: "", selectable: false };
  const filter = query.trim().toLocaleLowerCase();
  for (const fullName of new Set(names)) {
    if (!fullName || !fullName.toLocaleLowerCase().includes(filter)) continue;
    const parts = fullName.split(".");
    if (parts.some(part => !part)) continue;
    let node = root;
    for (const [index, part] of parts.entries()) {
      if (!node.children.has(part)) {
        node.children.set(part, { name: part, path: parts.slice(0, index + 1).join("."), children: new Map(), selectable: false });
      }
      node = node.children.get(part);
      if (index === parts.length - 1) node.selectable = true;
    }
  }
  return root;
}

export function finderChildren(node) {
  return [...node.children.values()].sort((first, second) => first.name.localeCompare(second.name, undefined, { sensitivity: "base" }));
}

export function singleBranchPath(root) {
  const path = [];
  let node = root;
  while (node.children.size === 1 && !node.selectable) {
    const child = node.children.values().next().value;
    if (!child.children.size || child.selectable) break;
    path.push(child.name);
    node = child;
  }
  return path;
}