export function clampPanelSize(size, available, minimum, remainingMinimum) {
  if (![size, available, minimum, remainingMinimum].every(Number.isFinite)) throw new TypeError("Panel sizes must be finite numbers.");
  const space = Math.max(0, available);
  const lower = Math.min(Math.max(0, minimum), space / 2);
  const upper = Math.max(lower, space - Math.min(Math.max(0, remainingMinimum), space / 2));
  return Math.max(lower, Math.min(upper, size));
}

export function setupWorkspaceSplitters({ workspace, mapping, properties, mappingSplitter, propertiesSplitter, mobile, requestFrame, observeResize, onResize }) {
  let redrawPending = false;

  function scheduleRedraw() {
    if (redrawPending) return;
    redrawPending = true;
    requestFrame(() => { redrawPending = false; onResize(); });
  }

  function dimensions(kind) {
    if (kind === "mapping") return {
      size: mapping.getBoundingClientRect().height,
      available: workspace.clientHeight - (mobile.matches ? properties.getBoundingClientRect().height + 16 : 8),
      minimum: 120, remainingMinimum: 120,
      property: "--mapping-size"
    };
    if (mobile.matches) return {
      size: properties.getBoundingClientRect().height,
      available: workspace.clientHeight - mapping.getBoundingClientRect().height - 16,
      minimum: 100, remainingMinimum: 120,
      property: "--inspector-size-mobile"
    };
    return {
      size: properties.getBoundingClientRect().width,
      available: workspace.clientWidth - 8,
      minimum: 180, remainingMinimum: 280,
      property: "--inspector-size"
    };
  }

  function applySize(kind, proposed) {
    const settings = dimensions(kind);
    let size = clampPanelSize(proposed, settings.available, settings.minimum, settings.remainingMinimum);
    if (kind === "properties") size = Math.min(size, (mobile.matches ? workspace.clientHeight : workspace.clientWidth) * (mobile.matches ? .45 : .6));
    workspace.style.setProperty(settings.property, `${size}px`);
    scheduleRedraw();
  }

  function refreshAccessibility() {
    propertiesSplitter.setAttribute("aria-orientation", mobile.matches ? "horizontal" : "vertical");
    for (const [kind, splitter] of [["mapping", mappingSplitter], ["properties", propertiesSplitter]]) {
      const settings = dimensions(kind);
      const minimum = clampPanelSize(0, settings.available, settings.minimum, settings.remainingMinimum);
      let maximum = clampPanelSize(Math.max(0, settings.available), settings.available, settings.minimum, settings.remainingMinimum);
      if (kind === "properties") maximum = Math.min(maximum, (mobile.matches ? workspace.clientHeight : workspace.clientWidth) * (mobile.matches ? .45 : .6));
      splitter.setAttribute("aria-valuemin", String(Math.round(Math.min(minimum, maximum))));
      splitter.setAttribute("aria-valuemax", String(Math.round(maximum)));
      splitter.setAttribute("aria-valuenow", String(Math.round(settings.size)));
      splitter.setAttribute("aria-valuetext", `${Math.round(settings.size)} pixels`);
    }
  }

  for (const [kind, splitter] of [["mapping", mappingSplitter], ["properties", propertiesSplitter]]) {
    let drag;
    splitter.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      const horizontal = kind === "mapping" || mobile.matches;
      drag = { start: horizontal ? event.clientY : event.clientX, size: dimensions(kind).size, horizontal };
      splitter.setPointerCapture(event.pointerId);
    });
    splitter.addEventListener("pointermove", event => {
      if (!drag) return;
      const delta = (drag.horizontal ? event.clientY : event.clientX) - drag.start;
      applySize(kind, drag.size + (kind === "mapping" ? delta : -delta));
    });
    for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) splitter.addEventListener(eventName, () => { drag = null; refreshAccessibility(); });
    splitter.addEventListener("keydown", event => {
      const horizontal = kind === "mapping" || mobile.matches;
      const negative = horizontal ? "ArrowUp" : "ArrowLeft";
      const positive = horizontal ? "ArrowDown" : "ArrowRight";
      if (![negative, positive, "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const settings = dimensions(kind);
      const direction = event.key === negative ? -1 : 1;
      const delta = direction * (kind === "mapping" ? 1 : -1) * (event.shiftKey ? 40 : 10);
      const proposed = event.key === "Home" ? 0 : event.key === "End" ? settings.available : settings.size + delta;
      applySize(kind, proposed);
      requestFrame(refreshAccessibility);
    });
  }
  mobile.addEventListener("change", refreshAccessibility);
  observeResize(() => { refreshAccessibility(); scheduleRedraw(); });
}