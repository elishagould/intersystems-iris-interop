import { createFinderTree, finderChildren, singleBranchPath } from "./model.js";

export function createFinder(document, { title = "Finder", itemLabel = "Item", confirmLabel = "Open", onSelect = () => {} } = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "finder-dialog";
  dialog.setAttribute("aria-label", title);
  const header = document.createElement("div");
  header.className = "finder-header";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Search";
  search.autocomplete = "off";
  search.setAttribute("aria-label", `Search ${itemLabel.toLowerCase()}s`);
  header.append(heading, search);

  const columns = document.createElement("div");
  columns.className = "finder-columns";
  columns.setAttribute("aria-label", `${itemLabel} packages`);
  const status = document.createElement("p");
  status.className = "finder-status";
  status.setAttribute("role", "status");
  const footer = document.createElement("div");
  footer.className = "finder-footer";
  const selection = document.createElement("span");
  selection.className = "finder-selection";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => dialog.close());
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.textContent = confirmLabel;
  confirm.className = "finder-confirm";
  footer.append(selection, cancel, confirm);
  dialog.append(header, columns, status, footer);

  let names = [];
  let tree;
  let path = [];
  let selected = "";

  function choose(node, depth) {
    path = path.slice(0, depth);
    path.push(node.name);
    selected = node.selectable ? node.path : "";
    render();
    columns.children[depth]?.querySelector('[aria-pressed="true"]')?.focus();
  }

  function render() {
    columns.replaceChildren();
    let node = tree;
    let depth = 0;
    while (node) {
      const children = finderChildren(node);
      if (!children.length) break;
      const column = document.createElement("div");
      column.className = "finder-column";
      column.setAttribute("role", "group");
      column.setAttribute("aria-label", depth ? `Contents of ${node.path}` : "Root packages");
      const columnDepth = depth;
      for (const child of children) {
        const entry = document.createElement("button");
        entry.type = "button";
        entry.className = "finder-entry";
        entry.textContent = child.name;
        entry.setAttribute("aria-pressed", String(path[depth] === child.name));
        if (child.children.size) {
          const arrow = document.createElement("span");
          arrow.className = "finder-entry-arrow";
          arrow.setAttribute("aria-hidden", "true");
          arrow.textContent = "\u203a";
          entry.append(arrow);
        }
        entry.addEventListener("click", () => choose(child, columnDepth));
        column.append(entry);
      }
      columns.append(column);
      node = node.children.get(path[depth]);
      depth++;
    }
    status.textContent = tree.children.size ? "" : "No matching items.";
    status.hidden = !status.textContent;
    selection.textContent = selected;
    selection.title = selected;
    confirm.disabled = !selected;
    columns.scrollLeft = columns.scrollWidth;
  }

  search.addEventListener("input", () => {
    tree = createFinderTree(names, search.value);
    path = search.value.trim() ? singleBranchPath(tree) : [];
    selected = "";
    render();
  });
  confirm.addEventListener("click", () => {
    if (!selected) return;
    const result = selected;
    dialog.close();
    onSelect(result);
  });

  return {
    element: dialog,
    open(items, current = "") {
      names = [...items];
      tree = createFinderTree(names);
      path = names.includes(current) ? current.split(".") : [];
      selected = names.includes(current) ? current : "";
      search.value = "";
      render();
      if (!dialog.open) dialog.showModal();
      columns.scrollLeft = columns.scrollWidth;
      search.focus();
    },
    destroy() { if (dialog.open) dialog.close(); dialog.remove(); }
  };
}