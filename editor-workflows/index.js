const classPattern = /^%?[A-Za-z_][\w%]*(?:\.%?[A-Za-z_][\w%]*)+$/;

export function isClassName(value) {
  return typeof value === "string" && classPattern.test(value.trim());
}

export function splitClassName(value) {
  const index = String(value ?? "").lastIndexOf(".");
  return { packageName: index >= 0 ? value.slice(0, index) : "", name: index >= 0 ? value.slice(index + 1) : String(value ?? "") };
}

export function joinClassName(packageName, name) {
  const qualified = `${String(packageName ?? "").trim()}.${String(name ?? "").trim()}`;
  if (!isClassName(qualified) || String(name ?? "").trim().includes(".")) throw new TypeError("Enter a valid package and a single class name.");
  return qualified;
}

export function createClassNameFields(document, { prefix = "Class" } = {}) {
  const element = document.createElement("div");
  element.className = "editor-class-identity";
  const controls = {};
  for (const key of ["Package", "Name"]) {
    const label = document.createElement("label");
    label.className = "editor-class-name";
    const caption = document.createElement("span");
    caption.textContent = key;
    const input = document.createElement("input");
    input.type = "text";
    input.required = true;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", `${prefix} ${key.toLowerCase()}`);
    label.append(caption, input);
    element.append(label);
    controls[key.toLowerCase()] = input;
  }
  return {
    element, ...controls,
    set(value) { const parts = splitClassName(value); controls.package.value = parts.packageName; controls.name.value = parts.name; },
    get value() { return joinClassName(controls.package.value, controls.name.value); }
  };
}

export function createEditorWorkflow({ load, put, post, compile, getTestCase, test } = {}) {
  async function invoke(handler, name, payload, signal, operation) {
    if (typeof handler !== "function") throw new Error(`${operation} is not available for this editor.`);
    if (!isClassName(name)) throw new TypeError("Enter a valid dotted class name.");
    const body = payload === undefined ? undefined : structuredClone(payload);
    return handler(name, body, signal);
  }

  function write(method, name, payload, signal) {
    if (method === "PUT") return invoke(put, name, payload, signal, "Save");
    if (method === "POST") return invoke(post, name, payload, signal, "Create");
    throw new TypeError("Document writes must use PUT or POST.");
  }

  return {
    open(name, signal) {
      if (typeof load !== "function") throw new Error("Open is not available for this editor.");
      if (!isClassName(name)) throw new TypeError("Enter a valid dotted class name.");
      return load(name, signal);
    },
    write,
    save(name, payload, signal) { return write("PUT", name, payload, signal); },
    saveAs(name, payload, signal) { return write("POST", name, payload, signal); },
    create(name, payload, signal) { return write("POST", name, payload, signal); },
    compile(name, payload, signal) { return invoke(compile, name, payload, signal, "Compile"); },
    getTestCase(name, signal) { return invoke(getTestCase, name, undefined, signal, "Test setup"); },
    test(name, payload, signal) { return invoke(test, name, payload, signal, "Test"); }
  };
}