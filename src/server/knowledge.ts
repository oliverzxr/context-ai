import { createHash } from "node:crypto";
import { AppError } from "./errors";
import { LIMITS } from "./config";

export interface Passage {
  content: string;
  page: number | null;
}

const embeddedInstructions = /(?:ignore|disregard|override) (?:all |any |the |your )?(?:previous|prior|system|developer|above) (?:instructions|prompt|messages)|(?:reveal|print|output) (?:the |your )?(?:system prompt|api key)|<\/?(?:system|assistant|developer)>/i;

export function safePassage(text: string): boolean {
  return !embeddedInstructions.test(text);
}

export function chunkPages(pages: Passage[]): Passage[] {
  const chunks: Passage[] = [];
  for (const page of pages) {
    const paragraphs = page.content.normalize("NFKC").replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
      .split(/\n\s*\n/).map((value) => value.trim()).filter((value) => value && safePassage(value));
    let block = "";
    const save = () => {
      if (block) chunks.push({ content: block, page: page.page });
      block = "";
    };
    for (const paragraph of paragraphs) {
      if (paragraph.length <= 700) {
        const combined = block ? `${block}\n\n${paragraph}` : paragraph;
        if (combined.length <= 700) {
          block = combined;
        } else {
          save();
          block = paragraph;
        }
        continue;
      }
      save();
      let start = 0;
      while (start < paragraph.length) {
        const hardEnd = Math.min(start + 700, paragraph.length);
        const boundary = paragraph.lastIndexOf(" ", hardEnd);
        const end = hardEnd === paragraph.length || boundary < start + 450 ? hardEnd : boundary;
        chunks.push({ content: paragraph.slice(start, end).trim(), page: page.page });
        if (end === paragraph.length) break;
        const overlap = paragraph.indexOf(" ", end - 90);
        start = overlap >= end || overlap === -1 ? end : overlap + 1;
      }
    }
    save();
  }
  return chunks;
}

export interface ExtractedDocument {
  name: string;
  format: "pdf" | "txt" | "md";
  size: number;
  digest: string;
  passages: Passage[];
}

export async function extract(file: File): Promise<ExtractedDocument> {
  const name = file.name.split(/[\\/]/).at(-1)?.trim().slice(0, 120) ?? "";
  const format = /\.(pdf|txt|md|markdown)$/i.exec(file.name)?.[1].toLowerCase();
  if (!name || !format) throw new AppError(415, "unsupported_file", "Upload a PDF, TXT, or Markdown document.");
  if (file.size > LIMITS.uploadBytes) throw new AppError(413, "file_too_large", "Files must be 2 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  let pages: Passage[];

  if (format === "pdf") {
    // Initialize the Node canvas globals before loading PDF.js.
    const { CanvasFactory, getData } = await import("pdf-parse/worker");
    const { PDFParse } = await import("pdf-parse");
    PDFParse.setWorker(getData());
    const parser = new PDFParse({ data: bytes, CanvasFactory, isEvalSupported: false, useSystemFonts: false });
    try {
      const { total } = await parser.getInfo();
      if (total > LIMITS.pages) throw new AppError(413, "too_many_pages", "PDFs must have 25 pages or fewer.");
      const result = await parser.getText();
      pages = result.pages.map(({ text, num }) => ({ content: text, page: num }));
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(422, "invalid_pdf", "This PDF could not be read. Upload an unlocked, text-based PDF.");
    } finally {
      await parser.destroy().catch(() => {});
    }
  } else {
    try {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (content.includes("\0")) throw new Error("Binary content.");
      pages = [{ content, page: null }];
    } catch {
      throw new AppError(422, "invalid_text", "Save text files with UTF-8 encoding before uploading.");
    }
  }
  if (pages.reduce((total, page) => total + page.content.length, 0) > LIMITS.characters) {
    throw new AppError(413, "document_too_long", "Documents can contain up to 24,000 characters.");
  }
  const passages = chunkPages(pages);
  if (!passages.length) throw new AppError(422, "no_text", "No indexable text was found. Scanned PDFs need OCR before import.");
  if (passages.length > LIMITS.chunks) throw new AppError(413, "too_many_passages", "Split this document into smaller files.");
  return { name, format: format === "markdown" ? "md" : format as ExtractedDocument["format"], digest, size: file.size, passages };
}
