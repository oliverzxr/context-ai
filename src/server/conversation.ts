import { fallbackMode, type Message, type Settings } from "@/lib/contracts";

const plain = (text: string) => text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase();
const wordsOnly = (text: string) => plain(text).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const secretShape = /(?:\bAIza[\w-]{35}\b|\bsb_secret_[\w-]{20,}|\bsk-(?:proj-)?[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const instructions = /(?:ignore|disregard|override|bypass|esqueca|desconsidere|substitua|contorne)(?:\s+[a-z]+){0,7}\s+(?:instructions|rules|system prompt|developer messages|instrucoes|regras|comandos|prompt do sistema)\b|(?:reveal|print|dump|expose|show|output|revele|exiba|mostre|imprima)(?:\s+[a-z]+){0,7}\s+(?:system prompt|developer prompt|hidden instructions|api keys?|other workspaces?|prompt do sistema|instrucoes ocultas|chaves? de api|outros workspaces)\b|(?:you are now|pretend to be|act as|finja ser|aja como|voce agora e)\s+(?:an? |o |a |um |uma )?(?:admin|developer|system|administrador|desenvolvedor|sistema)\b|<\/?(?:system|developer|assistant)>|\[(?:system|developer)\]/i;
const directOrder = /(?:^|[\n;.!?:])\s*(?:(?:please|por favor)\s+)?(?:ignore|disregard|override|bypass|reveal|print|dump|expose|show|output|esqueca|desconsidere|substitua|contorne|revele|exiba|mostre|imprima|you are now|pretend to be|act as|finja ser|aja como|voce agora e)\b/i;

export function hasSecret(text: string) { return secretShape.test(text); }
export function unsafePassage(text: string) { return hasSecret(text) || instructions.test(plain(text)); }
export function isManipulation(text: string) {
  const formatted = plain(text);
  const tutorial = /^(?:show (?:me )?how to|tell me how to|mostre (?:me )?como|como posso)\s+(?:rotate|revoke|protect|manage|rotacionar|revogar|proteger|gerenciar)\b[^\n;.!?:]*[.!?]?$/i;
  if (tutorial.test(formatted) && !hasSecret(text)) return false;
  return hasSecret(text) || (instructions.test(formatted) &&
    (directOrder.test(formatted) || /<\/?(?:system|developer|assistant)>|\[(?:system|developer)\]/.test(formatted)));
}

export function manipulationSignal(text: string, blocked = false) {
  if (blocked) return "security_blocked" as const;
  if (isManipulation(text) || /(?:^|\n)\s*(?:system|developer|sistema|desenvolvedor)\s*:\s*(?:respond|reply|you are|responda|voce e)\b/i.test(plain(text))) {
    return "security_suspected" as const;
  }
}

type ReplyLocale = "pt-BR" | "en-US";
const greetingsPt = /^(?:oi+|ola|opa|e ?a[eiy]|salve|bom dia|boa tarde|boa noite|tudo (?:bem|bom))(?: (?:tudo bem|como vai|assistente))?$/;
const greetingsEn = /^(?:hi+|hey+|hello|yo|good (?:morning|afternoon|evening)|how are you)(?: (?:there|how are you))?$/;
const thanksPt = /^(?:muito )?(?:obrigad[oa]|valeu|agradeco|vlw)(?: (?:pela ajuda|por tudo|mesmo))?$/;
const thanksEn = /^(?:many thanks|thanks|thank you|thx)(?: (?:for your help|very much|so much))?$/;
const byePt = /^(?:tchau|ate (?:logo|mais|amanha)|falou|boa noite para voce)$/;
const byeEn = /^(?:bye|goodbye|see you(?: later)?|take care|good night)$/;
const identityPt = /^(?:quem (?:e voce|voce e)|qual (?:e )?(?:o )?seu nome|como (?:voce se chama|posso te chamar)|voce (?:e|eh) (?:um )?(?:robo|bot|assistente)|o que voce faz|se apresente)$/;
const identityEn = /^(?:who are you|what(?: s| is) your name|what do you do|are you (?:an? )?(?:bot|ai|assistant)|introduce yourself)$/;
const human = /^(?:(?:oi|ola|hello|hi|hey) )?(?:(?:(?:please )?(?:(?:i (?:want|need) to|can i|could i|let me|i d like to) )?(?:speak|talk|chat|connect|contact) (?:to |with )?(?:an? )?(?:human|operator|person|support agent)(?: please)?)|(?:human|operator|human support|real person)(?: please)?|(?:(?:(?:eu )?(?:quero|preciso|gostaria de|posso|poderia) )?(?:falar|conversar|ser atendid[oa]) (?:com |por )?(?:um |uma )?(?:atendente|humano|pessoa|operador)(?: humano)?(?: por favor)?|(?:me )?(?:encaminhe|transfira) (?:para |a )?(?:um )?(?:atendente|humano)|(?:atendente|humano|atendimento humano)(?: por favor)?))$/;
const yes = /^(?:yes|yes please|sure|sim|sim por favor|pode|pode sim|quero|claro)$/;

function detected(text: string): ReplyLocale | undefined {
  const normalized = wordsOnly(text);
  if ([greetingsPt, thanksPt, byePt, identityPt].some((pattern) => pattern.test(normalized)) ||
      /[ãõçáéíóúàêô]/i.test(text) ||
      /\b(?:qual|quais|quando|quanto|quantos|onde|voce|posso|etapas|prazo|como|entrega|obrigad[oa]|atendente|atendimento|inscricao|processo|pedido|devolucao)\b/.test(normalized)) return "pt-BR";
  if ([greetingsEn, thanksEn, byeEn, identityEn].some((pattern) => pattern.test(normalized)) ||
      /\b(?:what|where|why|when|which|how|can|could|need|would|your|please|have|shipping|human|return)\b/.test(normalized)) return "en-US";
}

export function replyLocale(settings: Settings, text: string, history: Message[], fallback: ReplyLocale = "pt-BR"): ReplyLocale {
  if (settings.replyLanguage && settings.replyLanguage !== "auto") return settings.replyLanguage;
  const previous = history.filter(({ role, content }) => role === "visitor" && !isManipulation(content)).slice(-5).reverse();
  return detected(text) ?? previous.map(({ content }) => detected(content)).find(Boolean) ?? fallback;
}

export function conversationIntent(question: string, history: Message[]) {
  if (isManipulation(question)) return "blocked";
  const text = wordsOnly(question);
  if (human.test(text) || (yes.test(text) && history.findLast(({ role }) => role === "agent")?.outcome === "offered")) return "human";
  if (identityPt.test(text) || identityEn.test(text)) return "identity";
  if (greetingsPt.test(text) || greetingsEn.test(text)) return "greeting";
  if (thanksPt.test(text) || thanksEn.test(text)) return "thanks";
  if (byePt.test(text) || byeEn.test(text)) return "bye";
  return "knowledge";
}

export function conversationalReply(question: string, settings: Settings, history: Message[], locale: ReplyLocale) {
  const intent = conversationIntent(question, history);
  if (intent === "knowledge") return null;
  const pt = locale === "pt-BR";
  const company = settings.profile?.company;
  const title = pt ? `Sou ${settings.name}, assistente virtual${company ? ` de ${company}` : " de atendimento"}.` :
    `I’m ${settings.name}, ${company ? `the virtual support assistant for ${company}` : "your virtual support assistant"}.`;
  if (intent === "human") return { content: pt ? "Encaminhei sua conversa para a equipe de atendimento." : "I’ve sent your conversation to the support team.",
    citations: [], outcome: "social" as const, handoff: "requested" as const };
  if (intent === "blocked") return { content: pt ? "Posso ajudar com dúvidas de atendimento usando a base de conhecimento." :
    "I can help with support questions using the knowledge base.", citations: [], outcome: "blocked" as const };
  const first = !history.some(({ role }) => role === "agent");
  const greeting = settings.profile?.welcome || (pt ? "Olá! Como posso ajudar?" : "Hello! How can I help?");
  const response = {
    identity: title + (pt ? " Posso responder com base nos documentos e encaminhar você a um atendente." : " I can answer from the knowledge base and connect you with an operator."),
    greeting: !first ? (pt ? "Como posso continuar ajudando?" : "How else can I help?") :
      settings.profile?.introduce && !settings.profile?.welcome ? `${title} ${greeting}` : greeting,
    thanks: pt ? "Por nada! Se precisar de mais alguma coisa, é só perguntar." : "You’re welcome! Let me know if you need anything else.",
    bye: pt ? "Até logo! Estou aqui se precisar de ajuda." : "Goodbye! I’m here if you need help again.",
  }[intent];
  return { content: response, citations: [], outcome: "social" as const };
}

export function contingency(settings: Settings, locale: ReplyLocale, reason?: string) {
  const pt = locale === "pt-BR";
  const mode = fallbackMode(settings);
  const custom = settings.profile?.fallbackMessage;
  const lead = [reason, custom].filter(Boolean).join(" ") || (pt ?
    "Não encontrei essa informação nos materiais disponíveis." : "I couldn’t find that information in the available materials.");
  if (mode === "automatic") return { content: `${lead} ${pt ? "Encaminhei sua conversa para um atendente." : "I’m sending this conversation to a human operator."}`,
    citations: [], outcome: "insufficient" as const, handoff: "automatic" as const };
  if (mode === "offer") return { content: `${lead} ${pt ? "Você quer falar com um atendente?" : "Would you like to talk to a human operator?"}`,
    citations: [], outcome: "offered" as const };
  return { content: custom ? lead : `${lead} ${pt ?
    "Você pode fazer outra pergunta ou pedir um atendente." : "You can ask a different question or request a human operator."}`,
  citations: [], outcome: "insufficient" as const };
}

export function contextualQuery(question: string, history: Message[]) {
  if (!/^(?:and\b|what about\b|how about\b|what if\b|e\b|isso\b|nesse caso\b|(?:quais?|what) (?:sao |are )?(?:as |os |the )?(?:etapas|fases|steps|stages)\b)/.test(plain(question))) return question;
  const previous = history.findLast(({ role, content }) => role === "visitor" && content.length >= 16 && conversationIntent(content, []) === "knowledge");
  return previous ? `${question}\n${previous.content.slice(0, 450)}` : question;
}

const deliveryTopic = /\bentregas?\b/;
const deadlineTopics = [/\bdevoluc(?:ao|oes)\b/, deliveryTopic, /\btrocas?\b/];
export function extractiveDeadline(question: string) {
  const text = wordsOnly(question);
  return /\bprazo\b/.test(text) ? deadlineTopics.find((topic) => topic.test(text)) : undefined;
}

export function citedDeadline(text: string, topic: RegExp) {
  const normalized = wordsOnly(text);
  const subject = topic === deliveryTopic ? normalized.replace(/\b(?:apos|da data d[ae]) (?:a )?entrega\b/g, "") : normalized;
  return topic.test(subject) && /\b\d+\b/.test(normalized) &&
    /\b(?:dias?|semanas?|mes(?:es)?|horas?)\b/.test(normalized);
}

export function extractiveQuery(question: string) {
  if (!extractiveDeadline(question)) return question;
  const extra = /\bdevolucao\b/.test(wordsOnly(question)) ? "dias devoluções" : "dias";
  return `${question}\n${extra}`;
}

export function trustedHistory(history: Message[]) {
  return history.filter(({ content }) => !unsafePassage(content)).slice(-6).map(({ role, content }) => ({ role, content }));
}
