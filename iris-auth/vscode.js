(function () {
  if (!new URLSearchParams(window.location.search).get("VSCODE") || window.parent === window) return;
  let authenticate;
  let pending;
  let disposed = false;
  const receive = event => {
    const data = event.data;
    if (disposed || event.source !== window.parent || data?.direction !== "editor" || data.type !== "auth" ||
        typeof data.username !== "string" || typeof data.password !== "string" || !data.username.trim() || !data.password) return;
    if (authenticate) authenticate(data.username, data.password);
    else pending = { username: data.username, password: data.password };
  };
  window.addEventListener("message", receive);
  window.irisVSCodeAuth = {
    attach(authenticator, authBase) {
      if (new URL(authBase, window.location.href).origin !== window.location.origin) {
        pending = undefined;
        disposed = true;
        window.removeEventListener("message", receive);
        return;
      }
      authenticate = (username, password) => { authenticator.login(username, password).catch(() => {}); };
      if (pending) {
        const credentials = pending;
        pending = undefined;
        authenticate(credentials.username, credentials.password);
      }
    },
    dispose() {
      disposed = true;
      pending = undefined;
      authenticate = undefined;
      window.removeEventListener("message", receive);
    }
  };
  window.parent.postMessage({ direction: "vscode", type: "compatible" }, "*");
}());