export type Mode = "demo" | "gemini" | "gateway";
export type Status = "open" | "waiting" | "resolved";
export type Role = "visitor" | "agent" | "operator";
export type Outcome = "grounded" | "insufficient";

export interface Citation {
  id: string;
  name: string;
  page: number | null;
  excerpt: string;
}

export interface Message {
  id: string;
  role: Role;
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
}

export interface Thread extends Conversation {
  messages: Message[];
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
}

export interface Metrics {
  total: number;
  waiting: number;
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
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; thread: Thread }
  | { type: "error"; error: { code: string; message: string } };
