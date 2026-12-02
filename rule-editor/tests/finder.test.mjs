import assert from "node:assert/strict";
import test from "node:test";
import { createFinderTree, finderChildren, singleBranchPath } from "@intersystems/interop-finder/model";
import { createFinder } from "@intersystems/interop-finder";

test("finder builds sorted package paths and preserves selectable leaves and prefixes", () => {
  const tree = createFinderTree(["USER.Rules.Second", "Other.Rule", "USER.Rules.First", "USER.Rules", "USER.Rules.First"]);
  assert.deepEqual(finderChildren(tree).map(node => node.name), ["Other", "USER"]);
  const rules = tree.children.get("USER").children.get("Rules");
  assert.equal(rules.selectable, true);
  assert.deepEqual(finderChildren(rules).map(node => node.path), ["USER.Rules.First", "USER.Rules.Second"]);
});

test("finder filters full paths case-insensitively without creating invalid entries", () => {
  const names = ["USER.Rules.Events", "USER.Transforms.ADT", "Other.Rules.Events", "Invalid..Name", ""];
  const tree = createFinderTree(names, "  USER.rules  ");
  assert.deepEqual(finderChildren(tree).map(node => node.name), ["USER"]);
  assert.deepEqual(finderChildren(tree.children.get("USER")).map(node => node.name), ["Rules"]);
  assert.equal(tree.children.get("USER").children.get("Rules").children.get("Events").selectable, true);
  assert.equal(finderChildren(createFinderTree(names, "missing")).length, 0);
  assert.throws(() => createFinderTree([null]), /array of strings/);
});

test("search expands unambiguous packages without automatically selecting an item", () => {
  const tree = createFinderTree(["USER.Rules.First", "USER.Rules.Second", "Other.Rules.First"], "USER");
  assert.deepEqual(singleBranchPath(tree), ["USER", "Rules"]);
  assert.deepEqual(singleBranchPath(createFinderTree(["One.Item", "Two.Item"], "item")), []);
  assert.deepEqual(singleBranchPath(createFinderTree(["One", "One.Child"], "one")), []);
});

test("finder confirms a selected path and cancel leaves the caller unchanged", () => {
  const nodes = [];
  const document = { createElement(tagName) {
    const attributes = new Map();
    const node = {
      tagName, children: [], events: new Map(),
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute(name) { return attributes.get(name); },
      querySelector() { return this.children.find(child => child.getAttribute("aria-pressed") === "true") ?? null; },
      addEventListener(name, callback) { this.events.set(name, callback); },
      focus() {}, remove() {}, showModal() { this.open = true; }, close() { this.open = false; },
      click() { if (!this.disabled) this.events.get("click")?.(); }
    };
    nodes.push(node);
    return node;
  } };
  const selected = [];
  const finder = createFinder(document, { itemLabel: "Transformation", confirmLabel: "Choose", onSelect: name => selected.push(name) });
  const find = name => nodes.find(node => node.className === name);
  const search = nodes.find(node => node.getAttribute("aria-label") === "Search transformations");
  const columns = find("finder-columns");
  const confirm = find("finder-confirm");
  finder.open(["Package.Transform.First", "Package.Transform.Second"]);
  assert.equal(confirm.disabled, true);
  search.value = "second";
  search.events.get("input")();
  assert.equal(columns.children.length, 3);
  columns.children[2].children[0].click();
  assert.equal(find("finder-selection").textContent, "Package.Transform.Second");
  confirm.click();
  assert.deepEqual(selected, ["Package.Transform.Second"]);
  finder.open(["Package.Transform.First"], "Package.Transform.First");
  nodes.find(node => node.textContent === "Cancel").click();
  assert.equal(finder.element.open, false);
  assert.deepEqual(selected, ["Package.Transform.Second"]);
  finder.open(["Package.One.Item", "Package.Two.Item"]);
  columns.children[0].children[0].click();
  columns.children[1].children[0].click();
  columns.children[2].children[0].click();
  columns.children[1].children[1].click();
  assert.equal(find("finder-selection").textContent, "");
  assert.equal(columns.children[2].getAttribute("aria-label"), "Contents of Package.Two");
  columns.children[2].children[0].click();
  confirm.click();
  assert.deepEqual(selected, ["Package.Transform.Second", "Package.Two.Item"]);
});