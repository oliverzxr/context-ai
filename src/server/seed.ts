import { createHash } from "node:crypto";
import type { Citation, Status } from "@/lib/contracts";
import type { Query } from "./db";
import { demoEmbedding, demoModel } from "./retrieval";
import { textPdf } from "./demo-pdf";

const examples = [
  {
    name: "Returns & exchanges.md",
    text: "Fieldwork Supply accepts returns within 30 days of delivery. Items must be unused and in their original packaging. Start a return by sending your order number to the support team.",
    pt: "A Fieldwork Supply aceita devoluções em até 30 dias após a entrega. O item deve estar sem uso e na embalagem original. Para iniciar a devolução, envie o número do pedido para a equipe de suporte.",
  },
  {
    name: "Shipping handbook.txt",
    text: "Standard shipping takes 3–5 business days within the continental United States. Orders ship Monday through Friday. A tracking link is sent by email when your order leaves the warehouse.",
    pt: "O prazo da entrega padrão é de 3 a 5 dias úteis nos Estados Unidos continentais. Os pedidos saem de segunda a sexta. O link de rastreamento é enviado por e-mail quando o pedido sai do depósito.",
  },
  {
    name: "Damage & warranty.md",
    text: "Report damaged items within 7 days of delivery. Include your order number and a photo of the damage. Fieldwork Supply will arrange a replacement at no additional cost when the damage is confirmed.",
    pt: "Comunique um item danificado em até 7 dias após a entrega. Informe o número do pedido e envie uma foto do dano. A Fieldwork Supply organiza uma troca sem custo após confirmar o dano.",
  },
];

export async function seedDemo(query: Query, workspace: string) {
  await query(`UPDATE contextai.workspaces SET name = 'Milo', tone = 'friendly',
    agent_profile = '{"company":"Fieldwork Supply","avatar":"spark"}'::jsonb WHERE id = $1`, [workspace]);
  const citations: Citation[] = [];
  for (const { name, text, pt } of examples) {
    const bilingualText = `${text}\n\n${pt}`;
    const [{ id: document }] = await query<{ id: string }>(`
      INSERT INTO contextai.documents (workspace, name, format, digest, size, example)
      VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
      [workspace, name, name.split(".").at(-1), createHash("sha256").update(bilingualText).digest("hex"), Buffer.byteLength(bilingualText)]);
    const [{ id }] = await query<{ id: string }>(`
      INSERT INTO contextai.chunks (workspace, document, position, content, embedding_model, embedding)
      VALUES ($1, $2, 0, $3, $4, $5::extensions.vector) RETURNING id`,
      [workspace, document, bilingualText, demoModel, JSON.stringify(demoEmbedding(bilingualText))]);
    citations.push({ id, name, page: null, excerpt: text });
  }
  const care = "Clean Fieldwork canvas bags with a soft brush and cold water. Dry the bag flat, away from direct heat.";
  const pdf = textPdf(care);
  const [{ id: careDocument }] = await query<{ id: string }>(`
    INSERT INTO contextai.documents (workspace, name, format, digest, size, example)
    VALUES ($1, 'Canvas bag care.pdf', 'pdf', $2, $3, true) RETURNING id`,
    [workspace, createHash("sha256").update(pdf).digest("hex"), pdf.byteLength]);
  await query(`INSERT INTO contextai.chunks (workspace, document, position, page, content, embedding_model, embedding)
    VALUES ($1, $2, 0, 1, $3, $4, $5::extensions.vector)`,
    [workspace, careDocument, care, demoModel, JSON.stringify(demoEmbedding(care))]);

  const conversations: {
    visitor: string; title: string; status: Status; minutesAgo: number;
    turns: [question: string, answer: string | null, source?: number][];
    operatorReply?: string;
  }[] = [
    { visitor: "Avery Morgan", title: "Prazo de devolução do pedido", status: "open", minutesAgo: 4, turns: [
      ["Meu pedido acabou de chegar. Em quanto tempo posso solicitar a devolução?",
        "Você pode solicitar a devolução em até 30 dias a partir da data de entrega. O item deve estar sem uso e na embalagem original. [1]", 0],
      ["Perfeito. Como faço para iniciar a devolução?",
        "Envie o número do pedido para nossa equipe de suporte para iniciar a devolução. Se preferir, posso encaminhar a conversa para um atendente humano. [1]", 0],
    ] },
    { visitor: "Jamie Park", title: "Fecho quebrado na mochila", status: "waiting", minutesAgo: 29, turns: [
      ["Minha mochila chegou com o fecho danificado. Posso solicitar a troca?",
        "Comunique o dano em até 7 dias e envie o número do pedido e uma foto. A equipe pode organizar uma troca sem custo após a confirmação. [1]", 2],
      ["Consigo retirar o fecho de reposição na loja de Porto Alegre?",
        "A base de conhecimento não informa se esta loja tem a peça para retirada. Vou encaminhar a conversa a um atendente."],
    ] },
    { visitor: "Taylor Reed", title: "Estimativa de entrega", status: "open", minutesAgo: 1_450, turns: [
      ["Em quantos dias o pedido padrão chega?",
        "A entrega padrão leva de 3 a 5 dias úteis nos Estados Unidos continentais. [1]", 1],
    ] },
    { visitor: "Jordan Riley", title: "Disponibilidade de tamanho", status: "open", minutesAgo: 1_510, turns: [
      ["Vocês têm a jaqueta no tamanho M?", null],
    ] },
    { visitor: "Elise Kim", title: "Nota fiscal", status: "open", minutesAgo: 2_900, turns: [
      ["Onde posso baixar a nota fiscal da minha compra?", null],
    ] },
    { visitor: "Morgan Lee", title: "Link de rastreamento", status: "open", minutesAgo: 3_050, turns: [
      ["Quando recebo o código de rastreamento?", "Enviamos um link por e-mail quando o pedido sai do depósito. [1]", 1],
    ] },
    { visitor: "Robin Chen", title: "Replacement for a damaged item", status: "handling", minutesAgo: 3_510,
      operatorReply: "I’m reviewing this request. Could you send the order number and a photo of the clasp?", turns: [
      ["Does a damaged clasp qualify for a replacement?", "We arrange a replacement after confirming the damage. Please include a photo and your order number. [1]", 2],
    ] },
    { visitor: "Casey Lopez", title: "How to prepare a return", status: "resolved", minutesAgo: 4_370, turns: [
      ["Can I send back my jacket without the original box?", "Return items unused and in their original packaging. [1]", 0],
    ] },
    { visitor: "Sam Rivera", title: "Weekend shipping", status: "resolved", minutesAgo: 4_890, turns: [
      ["Do orders go out on Sundays?", "Orders ship Monday through Friday. [1]", 1],
    ] },
    { visitor: "Drew Patel", title: "Report transit damage", status: "resolved", minutesAgo: 5_890, turns: [
      ["How soon should I report transit damage?", "Report damage within seven days of delivery. [1]", 2],
    ] },
    { visitor: "Alex Brooks", title: "Returning an unopened order", status: "resolved", minutesAgo: 6_020, turns: [
      ["What is your return window for unopened orders?", "Fieldwork Supply accepts eligible returns within 30 days of delivery. [1]", 0],
    ] },
    { visitor: "Finley Martin", title: "Delivery address change", status: "open", minutesAgo: 8_730, turns: [
      ["Can I change the address before my package ships?", null],
    ] },
  ];
  for (const { visitor, title, status, minutesAgo, turns, operatorReply } of conversations) {
    const lastActivity = Date.now() - minutesAgo * 60_000;
    const [{ id }] = await query<{ id: string }>(`
      INSERT INTO contextai.conversations (workspace, title, visitor, status, preview, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [workspace, title, visitor, status, turns[0][0], new Date(lastActivity).toISOString()]);
    const createdAt = new Date(lastActivity - turns.length * 180_000).toISOString();
    await query(`INSERT INTO contextai.conversation_events (workspace, conversation, type, created_at)
      VALUES ($1, $2, 'created', $3)`, [workspace, id, createdAt]);
    if (status === "waiting" || status === "handling") await query(`
      INSERT INTO contextai.conversation_events (workspace, conversation, type, created_at)
      VALUES ($1, $2, $3, $4)`, [workspace, id, status === "waiting" ? "handoff_automatic" : "handoff_manual",
        new Date(status === "waiting" ? lastActivity : lastActivity - 30_000).toISOString()]);
    if (status === "handling" || status === "resolved") await query(`
      INSERT INTO contextai.conversation_events (workspace, conversation, type, created_at)
      VALUES ($1, $2, $3, $4)`, [workspace, id, status === "handling" ? "claimed" : "resolved",
        new Date(operatorReply ? lastActivity - 15_000 : lastActivity).toISOString()]);
    for (const [index, [question, answer, source]] of turns.entries()) {
      const timestamp = lastActivity - (turns.length - index - 1) * 3 * 60_000 - (operatorReply ? 45_000 : 0);
      await query(`
        INSERT INTO contextai.messages (workspace, conversation, role, content, created_at)
        VALUES ($1, $2, 'visitor', $3, $4)`, [workspace, id, question, new Date(timestamp - 60_000).toISOString()]);
      if (answer) {
        await query(`
          INSERT INTO contextai.messages (workspace, conversation, role, content, citations, outcome, created_at)
          VALUES ($1, $2, 'agent', $3, $4::jsonb, $5, $6)`,
          [workspace, id, answer, JSON.stringify(source === undefined ? [] : [citations[source]]),
            source === undefined ? "insufficient" : "grounded", new Date(timestamp).toISOString()]);
      }
    }
    if (operatorReply) await query(`
      INSERT INTO contextai.messages (workspace, conversation, role, content, created_at)
      VALUES ($1, $2, 'operator', $3, $4)`, [workspace, id, operatorReply, new Date(lastActivity).toISOString()]);
  }
}
