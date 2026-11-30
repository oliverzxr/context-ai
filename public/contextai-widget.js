(() => {
  const script = document.currentScript;
  const channel = script?.dataset.channel;
  if (!channel || !/^[0-9a-f-]{36}$/i.test(channel)) return;
  const origin = new URL(script.src).origin;
  const pt = (script.dataset.locale || document.documentElement.lang).toLowerCase().startsWith("pt");
  const label = pt ? "Abrir atendimento" : "Open support chat";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-expanded", "false");
  Object.assign(button.style, {
    position: "fixed", bottom: "max(16px, env(safe-area-inset-bottom))", right: "max(16px, env(safe-area-inset-right))",
    zIndex: "2147483646", border: "1px solid #60a5fa", borderRadius: "12px", padding: "11px 16px", minHeight: "44px",
    background: "#18181b", color: "#f4f4f5", font: "600 14px system-ui, sans-serif", cursor: "pointer",
  });
  let frame;
  let open = false;

  function notify() {
    frame?.contentWindow?.postMessage({ type: "contextai:visibility", open }, origin);
  }
  function toggle(next) {
    open = next;
    if (next && !frame) {
      frame = document.createElement("iframe");
      frame.title = pt ? "Chat de atendimento" : "Support chat";
      frame.src = `${origin}/embed/${channel}`;
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox");
      frame.addEventListener("load", notify);
      Object.assign(frame.style, {
        position: "fixed", bottom: "62px", right: "max(12px, env(safe-area-inset-right))",
        width: "min(384px, calc(100vw - 24px))", height: "min(620px, calc(100dvh - 78px))",
        border: "1px solid #3f3f46", borderRadius: "15px", colorScheme: "dark", background: "#101012", zIndex: "2147483646",
      });
      document.body.append(frame);
    }
    if (frame) frame.hidden = !next;
    button.setAttribute("aria-expanded", String(next));
    button.textContent = next ? (pt ? "Fechar atendimento" : "Close support chat") : label;
    notify();
    if (!next) button.focus();
  }
  button.addEventListener("click", () => toggle(!open));
  window.addEventListener("message", (event) => {
    if (event.origin !== origin || event.source !== frame?.contentWindow) return;
    if (event.data?.type === "contextai:close") toggle(false);
    if (event.data?.type === "contextai:ready") notify();
  });
  document.body.append(button);
})();
