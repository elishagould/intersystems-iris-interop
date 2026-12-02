export function createDtlApi({ apiBase = "/api/interop-editors/v6", namespace }, { fetchImpl = globalThis.fetch } = {}) {
  if (!namespace) throw new TypeError("A namespace is required.");
  const base = `${apiBase.replace(/\/+$/, "")}/${encodeURIComponent(namespace)}`;

  async function request(path, { query, body, signal, method } = {}) {
    const url = `${base}/${path}${query ? `?${new URLSearchParams(query)}` : ""}`;
    const options = { method: method ?? (body === undefined ? "GET" : "POST"), credentials: "same-origin", headers: { Accept: "application/json" }, signal };
    if (body !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
    const response = await fetchImpl(url, options);
    if (!response.ok) throw new Error(`API request failed (${response.status}): ${path}`);
    if (response.status === 204) return null;
    return response.json();
  }
  return {
    transforms: signal => request("transforms", { query: { mode: "DTL" }, signal }),
    definition: (name, signal) => request(`dtl/${encodeURIComponent(name)}`, { signal }),
    saveDefinition: (name, definition, signal) => request(`dtl/${encodeURIComponent(name)}`, { body: definition, method: "PUT", signal }),
    createDefinition: (name, definition, signal) => request(`dtl/${encodeURIComponent(name)}`, { body: definition, method: "POST", signal }),
    compileDefinition: (name, definition, signal) => request(`dtl/${encodeURIComponent(name)}/compile`, { body: definition, signal }),
    testDefinition: (name, definition, signal) => request(`dtl/${encodeURIComponent(name)}/test`, { body: definition, signal }),
    segments: (definition, signal) => {
      const docTypes = `${definition.SourceDocType ?? ""},${definition.TargetDocType ?? ""}`;
      return request("dtl/segments", { query: {
        msgClasses: `${definition.SourceClass ?? ""},${definition.TargetClass ?? ""}`,
        ...(docTypes === "," ? {} : { docTypes }),
        extraDetails: "1"
      }, signal });
    },
    docTypes: (className, signal) => request(`dtl/doc-types/${encodeURIComponent(className)}`, { signal }),
    functions: signal => request("dtl/functions", { signal }),
    lookupTables: signal => request("lookup-tables", { signal }),
    sourceControlMenus: (name, signal) => request("sourcecontrol/menus", { body: { parameters: ["main", `${name}.cls`, ""] }, signal }),
    sourceControlStatus: (name, signal) => request("sourcecontrol/status", { body: { parameters: [`${name}.cls`] }, signal })
  };
}