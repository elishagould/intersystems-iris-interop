import assert from "node:assert/strict";
import test from "node:test";
import { clampPanelSize, setupWorkspaceSplitters } from "../layout.js";

test("panel sizes remain within bounds while leaving space for the other panel", () => {
  assert.equal(clampPanelSize(350, 800, 120, 120), 350);
  assert.equal(clampPanelSize(-50, 800, 120, 120), 120);
  assert.equal(clampPanelSize(900, 800, 120, 120), 680);
  assert.equal(clampPanelSize(20, 100, 120, 120), 50);
  assert.equal(clampPanelSize(20, 0, 120, 120), 0);
  assert.throws(() => clampPanelSize(NaN, 800, 120, 120), /finite/);
});

function splitterHarness() {
  const styles = new Map();
  const workspace = { clientWidth: 1000, clientHeight: 700, style: { setProperty(name, value) { styles.set(name, value); } } };
  const mobile = { matches: false, addEventListener(_name, listener) { this.changed = listener; } };
  const mapping = { getBoundingClientRect: () => ({ height: Number.parseFloat(styles.get("--mapping-size")) || 300 }) };
  const properties = { getBoundingClientRect: () => ({
    width: Number.parseFloat(styles.get("--inspector-size")) || 300,
    height: Number.parseFloat(styles.get("--inspector-size-mobile")) || 140
  }) };
  function splitter() {
    const events = new Map();
    const attributes = new Map();
    return {
      addEventListener(name, callback) { events.set(name, callback); },
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute(name) { return attributes.get(name); },
      setPointerCapture(id) { this.captured = id; },
      trigger(name, properties = {}) { events.get(name)?.({ button: 0, pointerId: 1, preventDefault() {}, ...properties }); }
    };
  }
  const mappingSplitter = splitter();
  const propertiesSplitter = splitter();
  let redraws = 0;
  setupWorkspaceSplitters({ workspace, mapping, properties, mappingSplitter, propertiesSplitter, mobile,
    requestFrame(callback) { callback(); }, observeResize(callback) { callback(); }, onResize() { redraws++; } });
  return { workspace, styles, mobile, mappingSplitter, propertiesSplitter, get redraws() { return redraws; } };
}

test("desktop separators resize mapping height and properties width by pointer and keyboard", () => {
  const harness = splitterHarness();
  harness.mappingSplitter.trigger("pointerdown", { clientY: 100 });
  harness.mappingSplitter.trigger("pointermove", { clientY: 170 });
  harness.mappingSplitter.trigger("pointerup");
  assert.equal(harness.styles.get("--mapping-size"), "370px");
  assert.equal(harness.mappingSplitter.captured, 1);
  harness.mappingSplitter.trigger("keydown", { key: "ArrowUp" });
  assert.equal(harness.styles.get("--mapping-size"), "360px");
  harness.propertiesSplitter.trigger("pointerdown", { clientX: 700 });
  harness.propertiesSplitter.trigger("pointermove", { clientX: 650 });
  harness.propertiesSplitter.trigger("pointerup");
  assert.equal(harness.styles.get("--inspector-size"), "350px");
  harness.propertiesSplitter.trigger("keydown", { key: "ArrowLeft", shiftKey: true });
  assert.equal(harness.styles.get("--inspector-size"), "390px");
  assert.equal(harness.propertiesSplitter.getAttribute("aria-orientation"), "vertical");
  assert.ok(harness.redraws >= 5);
});

test("mobile properties separator resizes vertically and updates its orientation", () => {
  const harness = splitterHarness();
  harness.mobile.matches = true;
  harness.mobile.changed();
  assert.equal(harness.propertiesSplitter.getAttribute("aria-orientation"), "horizontal");
  harness.propertiesSplitter.trigger("pointerdown", { clientY: 500 });
  harness.propertiesSplitter.trigger("pointermove", { clientY: 460 });
  harness.propertiesSplitter.trigger("pointerup");
  assert.equal(harness.styles.get("--inspector-size-mobile"), "180px");
  harness.propertiesSplitter.trigger("keydown", { key: "ArrowDown" });
  assert.equal(harness.styles.get("--inspector-size-mobile"), "170px");
});