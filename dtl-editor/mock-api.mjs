import { readFile } from "node:fs/promises";

const fixtures = new URL("./mock-data/", import.meta.url);
const namespaces = new Map();
const classPattern = /^[%A-Za-z_][\w%]*(?:\.[%A-Za-z_][\w%]*)+$/;

async function namespaceData(namespace) {
  if (!namespaces.has(namespace)) {
    const pending = (async () => {
      const directory = new URL(`${encodeURIComponent(namespace)}/dtl/`, fixtures);
      const { transforms } = JSON.parse(await readFile(new URL("../transforms.json", directory), "utf8"));
      const definitions = await Promise.all(transforms.map(async name => [name, JSON.parse(await readFile(new URL(`${encodeURIComponent(name)}.json`, directory), "utf8"))]));
      return { transforms: [...transforms], definitions: new Map(definitions) };
    })();
    namespaces.set(namespace, pending);
    pending.catch(() => { if (namespaces.get(namespace) === pending) namespaces.delete(namespace); });
  }
  return namespaces.get(namespace);
}

async function readBody(request) {
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (Buffer.byteLength(text) > 4 * 1024 * 1024) throw new RangeError("Request body too large.");
  }
  return JSON.parse(text);
}

async function readFormData(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += Buffer.byteLength(chunk);
    if (size > 4 * 1024 * 1024) throw new RangeError("Request body too large.");
    chunks.push(chunk);
  }
  const contentType = request.headers["content-type"];
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) throw new TypeError("Expected multipart form data.");
  const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": contentType } }).formData();
  const fields = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string") throw new TypeError("File uploads are not supported.");
    fields[key] = value;
  }
  return fields;
}

async function readTestSample(namespace, name, method) {
  try {
    const suffix = method === "POST" ? ".post.json" : ".json";
    const file = new URL(`${encodeURIComponent(namespace)}/dtl/test/${encodeURIComponent(name)}${suffix}`, fixtures);
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function createMockApi(apiBase = "/api/interop-editors/v6") {
  const prefix = `${new URL(apiBase, "http://localhost").pathname.replace(/\/+$/, "")}/`;
  return async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (!url.pathname.startsWith(prefix)) return false;
    try {
      const parts = url.pathname.slice(prefix.length).split("/").map(decodeURIComponent);
      const namespace = parts.shift().toUpperCase();
      if (!/^[%A-Z_][\w%-]*$/.test(namespace) || parts.some(part => !part || part === "." || part === ".." || /[/\\]/.test(part))) throw new URIError("Invalid path.");
      const route = parts.join("/");
      const post = ["sourcecontrol/menus", "sourcecontrol/status"].includes(route);
      const definitionRoute = parts[0] === "dtl" && parts.length === 2 && !["segments", "functions"].includes(parts[1]);
      const compileRoute = parts[0] === "dtl" && parts[1] === "compile" && parts.length === 3;
      const testRoute = parts[0] === "dtl" && parts[1] === "test" && parts.length === 3;
      const allowed = post ? ["POST"] : definitionRoute ? ["GET", "PUT", "POST"] : compileRoute ? ["PUT"] : testRoute ? ["GET", "POST"] : ["GET"];
      if (!allowed.includes(request.method)) { response.writeHead(405, { Allow: allowed.join(", ") }).end(); return true; }
      if (definitionRoute && ["PUT", "POST"].includes(request.method)) {
        const store = await namespaceData(namespace);
        const name = parts[1];
        const existing = store.definitions.get(name);
        if (request.method === "POST" && existing) { response.writeHead(409).end(JSON.stringify({ error: "Transformation already exists." })); return true; }
        if (request.method === "PUT" && !existing) { response.writeHead(404).end(JSON.stringify({ error: "Transformation not found." })); return true; }
        if (request.method === "PUT" && existing.ReadOnly) { response.writeHead(403).end(JSON.stringify({ error: "Transformation is read-only." })); return true; }
        const definition = await readBody(request);
        if (!classPattern.test(name) || definition?.ClassName !== name || !Array.isArray(definition.Actions)) {
          response.writeHead(400).end(JSON.stringify({ error: "Invalid DTL definition or class name." })); return true;
        }
        const saved = structuredClone(definition);
        saved.Timestamp = new Date().toISOString();
        saved.ReadOnly ??= 0;
        store.definitions.set(name, saved);
        if (!existing) store.transforms.push(name);
        response.writeHead(request.method === "POST" ? 201 : 200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(saved));
        return true;
      }
      if (compileRoute) {
        const store = await namespaceData(namespace);
        const name = parts[2];
        const definition = store.definitions.get(name);
        if (!definition) { response.writeHead(404).end(JSON.stringify({ error: "Transformation not found." })); return true; }
        const result = { available: true, success: true, message: "Mock structural validation passed; no IRIS class was compiled." };
        response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(result));
        return true;
      }
      if (testRoute) {
        const store = await namespaceData(namespace);
        const name = parts[2];
        const definition = store.definitions.get(name);
        if (!definition) { response.writeHead(404).end(JSON.stringify({ error: "Transformation not found." })); return true; }
        const sample = await readTestSample(namespace, name, request.method);
        if (request.method === "GET") {
          if (sample) {
            response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(sample));
            return true;
          }
          const inputMessage = definition.SourceClass === "EnsLib.HL7.Segment"
            ? "PID|1||DEMO-PATIENT||SAMPLE^PATIENT"
            : definition.SourceClass === "EnsLib.HL7.Message"
              ? "MSH|^~\\&|DEMO|SOURCE|DEMO|TARGET|202612020000||ADT^A01|DTLTEST|P|2.6\rPID|1||DEMO-PATIENT||SAMPLE^PATIENT"
              : JSON.stringify({ sample: true });
          const result = { compileStatus: 0, extras: "{}", supported: definition.SourceClass === "EnsLib.HL7.Message" ? ["HL7 input"] : ["Text input"], inputMessage };
          response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(result));
          return true;
        }
        const { inputMessage, extras = "{}" } = await readFormData(request);
        if (typeof inputMessage !== "string") { response.writeHead(400).end(JSON.stringify({ error: "inputMessage must be a string." })); return true; }
        try { JSON.parse(extras); } catch { response.writeHead(400).end(JSON.stringify({ error: "extras must be valid JSON." })); return true; }
        if (sample) {
          response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(sample));
          return true;
        }
        const result = { available: false, success: false, formatted: "", raw: inputMessage, message: "Transformation execution is not available in the mock preview." };
        response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(result));
        return true;
      }
      let file;
      let data;
      if (route === "transforms") {
        data = { transforms: (await namespaceData(namespace)).transforms };
      } else if (definitionRoute) {
        data = (await namespaceData(namespace)).definitions.get(parts[1]);
        if (!data) { response.writeHead(404).end(); return true; }
      } else if (route === "dtl/segments") {
        const classes = (url.searchParams.get("msgClasses") ?? "").split(",");
        const docTypes = (url.searchParams.get("docTypes") ?? ",").split(",");
        if (classes.length !== 2 || docTypes.length !== 2) throw new URIError("Both message classes and document types are required.");
        const directory = new URL(`${encodeURIComponent(namespace)}/dtl/segments/`, fixtures);
        const index = JSON.parse(await readFile(new URL("index.json", directory), "utf8"));
        const name = index[JSON.stringify([...classes, ...docTypes])];
        if (!/^[a-f0-9]{64}\.json$/.test(name ?? "")) { response.writeHead(404).end(); return true; }
        file = new URL(name, directory);
      } else file = new URL(`${encodeURIComponent(namespace)}/${parts.map(encodeURIComponent).join("/")}.json`, fixtures);
      if (file) data = await readFile(file);
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
    } catch (error) {
      response.writeHead(error instanceof URIError ? 400 : error.code === "ENOENT" ? 404 : 500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "Mock resource not found or invalid." }));
    }
    return true;
  };
}