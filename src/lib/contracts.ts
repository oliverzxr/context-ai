export type Mode = "demo" | "gemini" | "byok";
const workspaceViews = ["inbox", "knowledge", "insights", "agent", "playground", "integrations", "preferences"] as const;
export type WorkspaceView = typeof workspaceViews[number];
export function workspaceView(value: unknown, account = false): WorkspaceView {
  return workspaceViews.find((view) => view === value) ?? (account ? "preferences" : "inbox");
}
export const geminiModels = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"] as const;
export const tones = ["professional", "friendly", "formal", "concise"] as const;
export const replyLanguages = ["auto", "pt-BR", "en-US"] as const;
export const fallbackModes = ["automatic", "offer", "message"] as const;
export const detailLevels = ["brief", "balanced", "detailed"] as const;
export const agentAvatars = ["spark", "message", "initials"] as const;
export const suggestionMaxLength = 100;
export const suggestionLimit = 4;

export function validSuggestions(questions: string[]) {
  return questions.length <= suggestionLimit && questions.every((item) => item.trim().length > 0 && item.trim().length <= suggestionMaxLength) &&
    new Set(questions.map((item) => item.trim().normalize("NFKC").toLowerCase())).size === questions.length;
}

export interface AgentProfile {
  company?: string;
  avatar?: typeof agentAvatars[number];
  welcome?: string;
  introduce?: boolean;
  suggestions?: string[];
  detail?: typeof detailLevels[number];
  fallback?: typeof fallbackModes[number];
  fallbackMessage?: string;
  supportEmail?: string;
  contactUrl?: string;
}

export function fallbackMode(settings: Settings) {
  return settings.profile?.fallback ?? (settings.autoHandoff ? "automatic" : "message");
}

export interface AiConnection {
  unlocked: boolean;
  keyConfigured: boolean;
  generationModel: string | null;
  embeddingModel: string;
  checkedAt: string | null;
  credentialHint?: string | null;
  disabled?: boolean;
}

export interface WorkspaceAccount {
  email: string;
  displayName?: string;
  workspaceName: string;
  workspaceMark: typeof workspaceMarks[number];
  onboardingHidden: boolean;
  onboardingSteps: OnboardingStep[];
}
export type OnboardingStep = "workspace" | "agent" | "playground";
export const workspaceMarks = ["layers", "message", "initials"] as const;
export const supportStatuses = ["open", "waiting", "handling", "resolved"] as const;
export type Status = typeof supportStatuses[number];
export const statusTransitions: Record<Status, readonly Status[]> = {
  open: ["waiting", "resolved"],
  waiting: ["handling", "open", "resolved"],
  handling: ["open", "resolved"],
  resolved: ["open"],
};
export type EventType = "created" | "handoff_automatic" | "handoff_manual" | "claimed" | "returned" | "resolved" | "reopened" | "archived" | "restored" |
  "security_blocked" | "security_suspected";
export interface ConversationEvent {
  id: string;
  type: EventType;
  createdAt: string;
}
export type Role = "visitor" | "agent" | "operator";
export type Outcome = "grounded" | "insufficient" | "offered" | "social" | "blocked";

export interface Citation {
  id: string;
  documentId?: string;
  name: string;
  page: number | null;
  excerpt: string;
}

export interface Message {
  id: string;
  role: Role;
  operatorName?: string | null;
  requestId?: string | null;
  content: string;
  citations: Citation[];
  outcome: Outcome | null;
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  visitor: string;
  preview: string;
  status: Status;
  updatedAt: string;
  archivedAt: string | null;
}

export interface Thread extends Conversation {
  messages: Message[];
  events: ConversationEvent[];
}

export interface DocumentRecord {
  id: string;
  name: string;
  format: "pdf" | "txt" | "md";
  size: number;
  chunks: number;
  example: boolean;
  createdAt: string;
}

export interface IndexedDocument {
  document: DocumentRecord;
  passages: { position: number; page: number | null; content: string }[];
}

export interface Settings {
  name: string;
  instructions: string;
  autoHandoff: boolean;
  tone?: typeof tones[number];
  replyLanguage?: typeof replyLanguages[number];
  profile?: AgentProfile;
}

export interface Metrics {
  timeZone: string;
  total: number;
  waiting: number;
  handling: number;
  resolved: number;
  grounded: number;
  insufficient: number;
  activity: { day: string; count: number }[];
}

export interface Workspace {
  mode: Mode;
  conversations: Conversation[];
  thread: Thread | null;
  settings: Settings;
  documents: DocumentRecord[];
  ai: AiConnection;
  account?: WorkspaceAccount;
  webPreview?: boolean;
  webSync?: boolean;
  scopeStamp?: string;
}

export interface WebChannel {
  id: string | null;
  enabled: boolean;
  origins: string[];
  accent: "blue" | "slate";
  available: boolean;
}

export interface PlaygroundRun {
  content: string;
  citations: Citation[];
  evidence: (Citation & { score: number })[];
  outcome: Outcome;
  simulatedHandoff: boolean;
  generationModel: string;
  embeddingModel: string;
  latencyMs: number;
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; thread: Thread }
  | { type: "error"; error: { code: string; message: string } };
