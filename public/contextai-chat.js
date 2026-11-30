(() => {
  const get = (id) => document.getElementById(id);
  const transcript = get("transcript");
  const form = get("message-form");
  const input = get("message");
  const output = get("status");
  const sendButton = get("send");
  const humanButton = get("human");
  const retryButton = get("retry");
  const restartButton = get("restart");
  const preview = document.documentElement.dataset.privatePreview === "true";
  const channel = location.pathname.split("/").at(-1);
  const prefix = `/api/web/${channel}/`;
  const messages = new Map();
  let parentOrigin, token, state, timer, pending;
  let failed = false;
  let pollingDelay = 3200;
  let visible = false;
  let sending = false;
  let connecting = false;
  let browserPt = navigator.language.toLowerCase().startsWith("pt");
  const t = (en, pt) => browserPt ? pt : en;
  const storageKey = () => `contextai.visitor:${channel}:${parentOrigin}`;

  function restoreToken() {
    try { return sessionStorage.getItem(storageKey()); } catch { return null; }
  }
  function saveToken(value) {
    token = value;
    try {
      if (value) sessionStorage.setItem(storageKey(), value);
      else sessionStorage.removeItem(storageKey());
    } catch { /* This open frame can keep the token in memory. */ }
  }

  async function api(action, data) {
    const headers = { "X-ContextAI-Parent": parentOrigin };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (data) headers["Content-Type"] = "application/json";
    const credentials = preview ? "same-origin" : "omit";
    const response = await fetch(prefix + action, { credentials, cache: "no-store", headers,
      method: data ? "POST" : "GET", body: data ? JSON.stringify(data) : undefined });
    if (!response.ok) {
      const failure = new Error("Chat request failed.");
      failure.status = response.status;
      const body = await response.json().catch(() => ({}));
      failure.code = body.error?.code;
      failure.retryAfter = Number(response.headers.get("Retry-After")) || 0;
      throw failure;
    }
    return response.status === 204 ? null : response.json();
  }
  function resize() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight + 2, 108) + "px";
  }

  function endOfTranscript() {
    transcript.scrollTop = transcript.scrollHeight;
  }

  function syncControls() {
    const closed = state?.status === "resolved" || state?.archived;
    form.hidden = !state || closed || !token;
    sendButton.disabled = humanButton.disabled = !!pending || sending;
    restartButton.hidden = !closed;
    retryButton.hidden = !pending || !failed || closed;
    retryButton.textContent = t("Retry message", "Tentar enviar novamente");
    restartButton.textContent = t("Start a new conversation", "Iniciar novo atendimento");
  }

  function renderPending() {
    get("pending-message")?.remove();
    if (!pending) return;
    const card = text("article", "", "message pending");
    card.id = "pending-message";
    card.dataset.role = "visitor";
    card.append(text("div", t("You", "Você"), "speaker"), text("p", pending.content));
    transcript.append(card);
  }

  function text(tag, content, className) {
    const element = document.createElement(tag);
    element.textContent = content;
    if (className) element.className = className;
    return element;
  }
  function render(snapshot) {
    const returned = (state?.status === "handling" || state?.status === "waiting") && snapshot.status === "open";
    state = snapshot;
    const { profile, status, archived } = state;
    if (profile.locale !== "auto") browserPt = profile.locale === "pt-BR";
    document.documentElement.lang = t("en", "pt-BR");
    document.documentElement.dataset.accent = profile.accent;
    get("agent").textContent = profile.name;
    get("company").textContent = preview ? (profile.company || "") :
      [profile.company, t("Fictional demo", "Demonstração fictícia")].filter(Boolean).join(" · ");
    get("avatar").textContent = profile.avatar === "message" ? "▤" : profile.avatar === "initials" ?
      profile.name.split(/\s+/).slice(0, 2).map((name) => name[0]).join("").toUpperCase() : "✧";
    get("close").setAttribute("aria-label", t("Close chat", "Fechar chat"));
    transcript.setAttribute("aria-label", t("Messages", "Mensagens"));
    get("message-label").textContent = t("Your message", "Sua mensagem");
    sendButton.textContent = t("Send", "Enviar");
    const nearEnd = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 60;

    if (!state.messages.length && !messages.has("welcome")) {
      const welcome = text("article", "", "message");
      welcome.append(text("div", profile.name, "speaker"));
      if (profile.introduce && !profile.welcome) welcome.append(text("p", t(`I’m ${profile.name}, the support assistant.`, `Sou ${profile.name}, assistente de atendimento.`)));
      welcome.append(text("p", profile.welcome || t("Hi! How can I help?", "Olá! Como posso ajudar?")));
      transcript.append(welcome);
      messages.set("welcome", welcome);
    }
    for (const message of state.messages) {
      if (pending && message.requestId === pending.requestId) {
        pending = undefined;
        failed = false;
      }
      if (messages.has(message.id)) continue;
      const card = text("article", "", "message");
      card.dataset.role = message.role;
      card.append(text("div", message.role === "visitor" ? t("You", "Você") :
        message.role === "operator" ? message.operatorName || t("Human operator", "Atendente") : profile.name, "speaker"),
      text("p", message.content));
      if (message.outcome === "insufficient" || message.outcome === "offered") {
        const links = text("div", "", "links");
        if (profile.supportEmail) {
          const link = text("a", t("Email support", "Enviar e-mail ao suporte"));
          link.href = `mailto:${encodeURIComponent(profile.supportEmail)}`;
          links.append(link);
        }
        if (profile.contactUrl && URL.parse(profile.contactUrl)?.protocol === "https:") {
          const link = text("a", t("Contact options", "Opções de contato"));
          link.href = profile.contactUrl;
          link.target = "_blank";
          link.rel = "noreferrer";
          links.append(link);
        }
        card.append(links);
      }
      transcript.append(card);
      messages.set(message.id, card);
    }
    renderPending();
    if (nearEnd) endOfTranscript();
    const suggestions = get("suggestions");
    if (state.messages.length || pending || status === "resolved") suggestions.replaceChildren();
    else if (!suggestions.children.length) {
      for (const question of profile.suggestions?.length ? profile.suggestions :
        preview ? [] : [t("How long does shipping take?", "Qual é o prazo da entrega?"), t("What is the return window?", "Qual é o prazo de devolução?")]) {
        const button = text("button", question);
        button.type = "button";
        button.addEventListener("click", () => { input.value = question; resize(); input.focus(); });
        suggestions.append(button);
      }
    }
    const offered = state.messages.at(-1)?.outcome === "offered";
    humanButton.textContent = offered ? t("Accept human support", "Aceitar atendimento humano") : t("Talk to a person", "Falar com um atendente");
    humanButton.hidden = status !== "open" || archived;
    syncControls();
    output.textContent = status === "waiting" ? t("Waiting for an operator.", "Aguardando um atendente.") :
      status === "handling" ? t("You’re talking to an operator.", "Você está falando com um atendente.") :
        status === "resolved" || archived ? t("This conversation is closed.", "Esta conversa está encerrada.") :
          returned ? t("The conversation returned to the assistant.", "O atendimento voltou para o assistente.") :
            t("The assistant can help you here.", "O assistente pode ajudar você por aqui.");
  }

  function discardSession() {
    saveToken(null);
    state = undefined;
    pending = undefined;
    messages.clear();
    transcript.replaceChildren();
    get("suggestions").replaceChildren();
    syncControls();
  }

  function schedule() {
    clearTimeout(timer);
    if (visible && token && !document.hidden && (state?.messages.length || failed)) timer = setTimeout(async () => {
      const requestToken = token;
      try {
        if (!sending) {
          const update = await api(state?.version ? "thread?since=" + encodeURIComponent(state.version) : "thread");
          if (update && !sending && token === requestToken) render(update);
        }
        pollingDelay = 3200;
      }
      catch (error) {
        if (token !== requestToken) return;
        if (error.status === 429) pollingDelay = Math.max(3200, error.retryAfter * 1000);
        if (error.status === 401 || error.status === 404) {
          discardSession();
          output.textContent = t("Close and reopen the chat to start a new session.", "Feche e reabra o chat para começar outra sessão.");
        }
      }
      schedule();
    }, state?.status === "resolved" ? Math.max(12_000, pollingDelay) : pollingDelay);
  }

  async function connect() {
    if (connecting) return;
    connecting = true;
    if (!state) output.textContent = t("Opening support chat…", "Abrindo atendimento…");
    try {
      token ??= restoreToken();
      if (token) {
        try { render(await api("thread")); }
        catch (error) {
          if (error.status !== 401) throw error;
          saveToken(null);
        }
      }
      if (!token) {
        const { token: issued, ...snapshot } = await api("session", { origin: parentOrigin });
        saveToken(issued);
        messages.clear();
        transcript.replaceChildren();
        pending = undefined;
        failed = false;
        render(snapshot);
      }
    } catch (error) {
      if (error.status === 401 || error.status === 404) discardSession();
      output.textContent = error.status === 429 ? t("Usage limit reached. Try again later.", "Limite de uso atingido. Tente mais tarde.") :
        t("Support chat is unavailable here.", "O atendimento está indisponível neste site.");
    } finally { connecting = false; schedule(); }
  }

  async function send(content) {
    if (!content.trim() || sending || !token || state?.status === "resolved" || state?.archived) return;
    if (!pending) pending = { content: content.trim(), requestId: crypto.randomUUID(), locale: t("en-US", "pt-BR") };
    failed = false;
    sending = true;
    input.value = "";
    resize();
    get("suggestions").replaceChildren();
    renderPending();
    endOfTranscript();
    syncControls();
    output.textContent = state?.status === "open" ? t("Waiting for the assistant…", "Aguardando o assistente…") :
      t("Sending message…", "Enviando mensagem…");
    try {
      const snapshot = await api("message", pending);
      pending = undefined;
      render(snapshot);
      endOfTranscript();
    } catch (error) {
      failed = true;
      if (error.code === "conversation_resolved" || error.code === "conversation_archived") {
        pending = undefined;
        render({ ...state, status: "resolved" });
      } else if (error.status === 401 || error.status === 404) {
        discardSession();
        output.textContent = t("This chat session is unavailable. Reopen the chat to try again.", "Esta sessão está indisponível. Reabra o chat para tentar novamente.");
      } else {
        output.textContent = error.status === 429 ? t("Usage limit reached. Try again later.", "Limite de uso atingido. Tente mais tarde.") :
          t("Message not confirmed. You can safely retry.", "Envio não confirmado. Você pode tentar novamente.");
      }
    } finally { sending = false; syncControls(); schedule(); }
  }

  form.addEventListener("submit", (event) => { event.preventDefault(); if (!pending) void send(input.value); });
  input.addEventListener("input", resize);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!pending && input.value.trim()) form.requestSubmit();
    }
  });
  retryButton.addEventListener("click", () => { if (pending) void send(pending.content); });
  restartButton.addEventListener("click", () => {
    if (connecting || sending) return;
    saveToken(null);
    state = undefined;
    syncControls();
    void connect();
  });
  humanButton.addEventListener("click", () => { void send(t("I want to talk to a human", "Quero falar com um atendente")); });
  const close = () => parentOrigin && parent.postMessage({ type: "contextai:close" }, parentOrigin);
  get("close").addEventListener("click", close);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("message", (event) => {
    if (parent === window || event.source !== parent || event.data?.type !== "contextai:visibility" ||
      typeof event.data.open !== "boolean" || (parentOrigin && parentOrigin !== event.origin)) return;
    parentOrigin = event.origin;
    visible = event.data.open;
    if (visible) void connect();
    else clearTimeout(timer);
  });
  if (parent !== window) parent.postMessage({ type: "contextai:ready" }, "*");
})();
