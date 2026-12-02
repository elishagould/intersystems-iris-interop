function asText(value) {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return JSON.stringify(value, null, 2);
}

function outputValue(result, kind) {
  const keys = kind === "formatted" ? ["formatted", "formattedMessage"] : ["raw", "rawMessage"];
  for (const key of keys) {
    if (Object.hasOwn(result ?? {}, key)) return result[key];
    if (Object.hasOwn(result?.output ?? {}, key)) return result.output[key];
  }
  return "";
}

const formattedTags = new Set(["A", "B", "BR", "CAPTION", "CODE", "COL", "COLGROUP", "DIV", "EM", "FONT", "HR", "I", "LI", "OL", "P", "PRE", "SMALL", "SPAN", "STRONG", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "U", "UL"]);
const formattedAttributes = new Set(["align", "border", "cellpadding", "cellspacing", "class", "colspan", "height", "href", "nowrap", "rel", "rowspan", "style", "target", "title", "valign", "width"]);

function formattedFragment(document, value) {
  const template = document.createElement("template");
  template.innerHTML = asText(value);
  for (const node of [...template.content.querySelectorAll("*")]) {
    if (!formattedTags.has(node.tagName)) {
      node.replaceWith(document.createTextNode(node.textContent ?? ""));
      continue;
    }
    for (const attribute of [...node.attributes]) {
      const name = attribute.name.toLowerCase();
      const unsafeStyle = name === "style" && /url\s*\(|expression\s*\(|@import|javascript:|vbscript:/i.test(attribute.value);
      if (!formattedAttributes.has(name) || name.startsWith("on") || unsafeStyle) node.removeAttribute(attribute.name);
    }
  }
  for (const link of template.content.querySelectorAll("a[href]")) {
    try {
      const href = link.getAttribute("href").trim();
      if (!href || /^[a-z][a-z\d+.-]*:/i.test(href) || /^(?:\/\/|\\\\)/.test(href)) {
        link.removeAttribute("href");
        continue;
      }
      const url = new URL(href, document.baseURI);
      if (url.origin !== new URL(document.baseURI).origin) { link.removeAttribute("href"); continue; }
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    } catch { link.removeAttribute("href"); }
  }
  return template.content;
}

export function createTransformTestDialog(document, { getTestCase, runTest } = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "editor-transform-test-dialog";
  dialog.setAttribute("aria-label", "Test transformation");
  const form = document.createElement("form");
  const heading = document.createElement("h2");
  heading.textContent = "Test transformation";
  const className = document.createElement("p");
  className.className = "editor-test-class";
  const supported = document.createElement("p");
  supported.className = "editor-test-supported";
  const status = document.createElement("p");
  status.className = "editor-test-status";
  status.setAttribute("role", "status");
  const inputLabel = document.createElement("label");
  inputLabel.className = "editor-test-field";
  const inputCaption = document.createElement("span");
  inputCaption.textContent = "Input message";
  const input = document.createElement("textarea");
  input.setAttribute("aria-label", "Test input message");
  input.spellcheck = false;
  inputLabel.append(inputCaption, input);
  const outputs = document.createElement("div");
  outputs.className = "editor-test-outputs";
  const fields = {};
  for (const kind of ["formatted", "raw"]) {
    const label = document.createElement("label");
    label.className = "editor-test-field";
    const caption = document.createElement("span");
    caption.textContent = kind === "formatted" ? "Formatted output" : "Raw output";
    const output = document.createElement(kind === "formatted" ? "div" : "textarea");
    if (kind === "formatted") {
      output.className = "editor-test-formatted";
      output.setAttribute("role", "region");
      output.setAttribute("aria-label", "Formatted test output");
    } else {
      output.readOnly = true;
      output.spellcheck = false;
      output.setAttribute("aria-label", "Raw test output");
    }
    label.append(caption, output);
    outputs.append(label);
    fields[kind] = {
      label,
      output,
      set(value) {
        if (kind === "formatted") output.replaceChildren(formattedFragment(document, value));
        else output.value = asText(value);
      }
    };
  }
  const footer = document.createElement("div");
  footer.className = "editor-test-actions";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "editor-test-button";
  close.textContent = "Close";
  close.addEventListener("click", () => dialog.close());
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "editor-test-button editor-test-run";
  submit.textContent = "Run Test";
  footer.append(close, submit);
  form.append(heading, className, supported, status, inputLabel, outputs, footer);
  dialog.append(form);

  let name = "";
  let extras = "{}";
  let request;
  let busy = false;
  let generation = 0;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !runTest || !name) return;
    request?.abort();
    request = new AbortController();
    busy = true;
    submit.disabled = true;
    input.disabled = true;
    status.textContent = "Running transformation test...";
    try {
      const result = await runTest(name, { inputMessage: input.value, extras }, request.signal);
      if (request.signal.aborted) return;
      for (const kind of ["formatted", "raw"]) fields[kind].set(outputValue(result, kind));
      status.textContent = result?.message ?? (result?.available === false ? "Test execution is not available." : "Test completed.");
    } catch (error) {
      if (!request.signal.aborted) status.textContent = error.message;
    } finally {
      if (!request.signal.aborted) { busy = false; submit.disabled = false; input.disabled = false; }
    }
  });
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { request?.abort(); generation++; });

  return {
    element: dialog,
    async open(transformName) {
      request?.abort();
      const current = ++generation;
      name = transformName;
      extras = "{}";
      className.textContent = transformName;
      supported.textContent = "";
      status.textContent = "Loading test input...";
      input.value = "";
      for (const kind of ["formatted", "raw"]) { fields[kind].set(""); fields[kind].label.hidden = false; }
      submit.disabled = true;
      input.disabled = true;
      if (!dialog.open) dialog.showModal();
      request = new AbortController();
      try {
        const testCase = await getTestCase(transformName, request.signal);
        if (request.signal.aborted || current !== generation) return;
        input.value = asText(testCase?.inputMessage ?? testCase?.input ?? "");
        extras = typeof testCase?.extras === "string" ? testCase.extras : JSON.stringify(testCase?.extras ?? {});
        const supportedInputs = Array.isArray(testCase?.supported) ? testCase.supported.join(", ") : String(testCase?.supported ?? "");
        const compileStatus = testCase?.compileStatus;
        supported.textContent = [compileStatus === undefined ? "" : `Compile status: ${compileStatus}`, supportedInputs && `Supported input: ${supportedInputs}`].filter(Boolean).join(" | ");
        for (const kind of ["formatted", "raw"]) fields[kind].set(outputValue(testCase, kind));
        status.textContent = testCase?.message ?? "Edit the input message and run the transformation.";
        submit.disabled = typeof runTest !== "function" || compileStatus !== undefined && compileStatus !== 0;
        input.disabled = false;
        input.focus();
      } catch (error) {
        if (!request.signal.aborted && current === generation) status.textContent = error.message;
      }
    },
    destroy() { request?.abort(); if (dialog.open) dialog.close(); dialog.remove(); }
  };
}