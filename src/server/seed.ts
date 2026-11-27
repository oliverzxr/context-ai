import { createHash } from "node:crypto";
import type { Citation, Status } from "@/lib/contracts";
import type { Query } from "./db";
import { demoEmbedding, demoModel } from "./retrieval";

const examples = [
  {
    name: "Returns & exchanges.md",
    text: "Fieldwork Supply accepts returns within 30 days of delivery. Items must be unused and in their original packaging. Start a return by sending your order number to the support team.",
  },
  {
    name: "Shipping handbook.txt",
    text: "Standard shipping takes 3–5 business days within the continental United States. Orders ship Monday through Friday. A tracking link is sent by email when your order leaves the warehouse.",
  },
  {
    name: "Damage & warranty.md",
    text: "Report damaged items within 7 days of delivery. Include your order number and a photo of the damage. Fieldwork Supply will arrange a replacement at no additional cost when the damage is confirmed.",
  },
];

export async function seedDemo(query: Query, workspace: string) {
  const citations: Citation[] = [];
  for (const { name, text } of examples) {
    const [{ id: document }] = await query<{ id: string }>(`
      INSERT INTO contextai.documents (workspace, name, format, digest, size, example)
      VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
      [workspace, name, name.split(".").at(-1), createHash("sha256").update(text).digest("hex"), Buffer.byteLength(text)]);
    const [{ id }] = await query<{ id: string }>(`
      INSERT INTO contextai.chunks (workspace, document, position, content, embedding_model, embedding)
      VALUES ($1, $2, 0, $3, $4, $5::extensions.vector) RETURNING id`,
      [workspace, document, text, demoModel, JSON.stringify(demoEmbedding(text))]);
    citations.push({ id, name, page: null, excerpt: text });
  }

  const examplesThreads: {
    visitor: string; title: string; question: string; answer: string; status: Status; source: number; age: number;
  }[] = [
    {
      visitor: "Avery Morgan", title: "Return window for an order",
      question: "Hi! My order just arrived. How long do I have to return it?",
      answer: "You have 30 days from delivery to return your order. Keep the item unused and in its original packaging. To start the return, send your order number to our support team. [1]",
      status: "open", source: 0, age: 0,
    },
    {
      visitor: "Jamie Park", title: "Arrived with a broken clasp",
      question: "My bag arrived with a broken clasp. Can I get a replacement?",
      answer: "Report the damage within 7 days of delivery and include your order number and a photo. Once we confirm the damage, we’ll arrange a replacement at no additional cost. [1]",
      status: "waiting", source: 2, age: 1,
    },
    {
      visitor: "Taylor Reed", title: "Standard shipping estimate",
      question: "How many days does standard shipping take?",
      answer: "Standard shipping takes 3–5 business days within the continental United States. [1]",
      status: "resolved", source: 1, age: 3,
    },
  ];
  for (const item of examplesThreads) {
    const time = new Date(Date.now() - item.age * 86_400_000 - 5 * 60_000).toISOString();
    const [{ id }] = await query<{ id: string }>(`
      INSERT INTO contextai.conversations (workspace, title, visitor, status, preview, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [workspace, item.title, item.visitor, item.status, item.question, time]);
    await query(`
      INSERT INTO contextai.messages (workspace, conversation, role, content, citations, outcome, created_at)
      VALUES ($1, $2, 'visitor', $3, '[]'::jsonb, NULL, $6),
             ($1, $2, 'agent', $4, $5::jsonb, 'grounded', $6)`,
      [workspace, id, item.question, item.answer, JSON.stringify([citations[item.source]]), time]);
  }
}
