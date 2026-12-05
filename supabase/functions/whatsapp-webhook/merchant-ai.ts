import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { recordSabiAIUsage } from "../_shared/ai-usage.ts";
import { getSabiAIModel, SABI_INTELLIGENCE_FOUNDATION } from "../_shared/sabi-intelligence.ts";
import { SABI_AI_AGENT_SKILL } from "../_shared/sabi-ai-agent-skill.ts";

// Arena intent layer for each isolated Sabi merchant WhatsApp store.
// The model may interpret language, but all commerce mutations remain in the
// existing tenant-scoped deterministic store/checkout code in router.ts.

type MerchantProduct = {
  id: string;
  name: string;
  slug?: string | null;
  description?: string | null;
  category?: string | null;
  price?: number | string | null;
  price_text?: string | null;
  stock_quantity?: number | null;
  is_active?: boolean;
};

type CartItem = { name: string; quantity: number };

export type MerchantAIResult =
  | { type: "command"; command: string }
  | { type: "reply"; reply: string };

function directCommand(text: string): boolean {
  const value = text.trim().toLowerCase()
    .replace(/^[\"'“”‘’]+|[\"'“”‘’]+$/g, "")
    .replace(/[.!?]+$/g, "")
    .trim();
  return !value ||
    /^(hi|hello|hey|menu|start|shop|catalogue|catalog|products|cart|my cart|view cart|checkout|cancel|cancel checkout|stop|clear cart|online|pod|pay now|pay on delivery|agent|human|talk to human|customer service|speak to an agent)(\b|$)/
      .test(value) ||
    /^(?:(?:hi|hello|hey)[,!. ]*)?(?:what products (?:do you have|are available)|show me (?:the )?products|list (?:your )?products|i want to browse products|let me see (?:your )?products)\??$/i
      .test(value) ||
    /^(search|remove|category)\s+/i.test(value) ||
    /^(track(?:\s+SABI-\d{8}-[A-Z0-9]+)?)$/i.test(value) ||
    /^store_[a-z0-9_:.-]+$/i.test(value) ||
    /^sabi-order-[a-z0-9-]+$/i.test(value) ||
    /SABI-\d{8}-[A-Z0-9]+/i.test(value) ||
    /\b(payment\s+(?:has\s+been\s+)?confirmed|i\s+(?:have\s+)?paid|payment\s+(?:was\s+)?successful)\b/i
      .test(value);
}

function deterministicProductSearch(message: string, products: MerchantProduct[]): string | null {
  const value = message.trim().replace(/[.!?]+$/g, "").trim();
  const known = products.find((product) => {
    const name = String(product.name || "").trim().toLowerCase();
    return name.length >= 3 && value.toLowerCase().includes(name);
  });
  if (known) return String(known.name).slice(0, 100);

  const patterns = [
    /^(?:do you have|have you got|have you|is there|are there|show me|find me|find|search for|looking for|i am looking for|i'm looking for|i need|i want to buy|i want|can i get|can i buy|is|are)\s+(?:a|an|some|any|the)?\s*(.+)$/i,
    /^(?:what is the price of|what's the price of|price of|how much is|how much are|how much does)\s+(.+)$/i,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    const query = String(match?.[1] || "")
      .trim()
      .replace(/^(?:a|an|some|any|the)\s+/i, "")
      .replace(/\s+(?:available|in stock|cost|price)$/i, "")
      .trim();
    if (query.length >= 2 && query.length <= 90 &&
      !/^(your|the store|your store|your business|sabi|the subscription|a subscription|delivery policy|refund policy)$/i.test(query)) {
      return query;
    }
  }
  return null;
}

function safeCommand(value: unknown, products: MerchantProduct[]): string | null {
  if (typeof value !== "string") return null;
  const command = value.trim().replace(/\s+/g, " ").slice(0, 180);
  if (
    /^(menu|cart|checkout|track|agent|clear cart|confirm cart|edit cart|new order|start new order)$/i
      .test(command)
  ) return command.toLowerCase();

  const search = command.match(/^search\s+(.{2,100})$/i);
  if (search) return `search ${search[1]}`;

  const remove = command.match(/^remove\s+(.{2,100})$/i);
  if (remove) return `remove ${remove[1]}`;

  const category = command.match(/^category\s+(.{2,70})$/i);
  if (category) return `category ${category[1]}`;

  const quantityUpdate = command.match(/^set quantity\s+(.{2,100}?)\s+x(\d{1,2})$/i);
  if (quantityUpdate) {
    const requested = quantityUpdate[1].trim().toLowerCase();
    const product = products.find((p) =>
      String(p.name || "").trim().toLowerCase() === requested ||
      String(p.slug || "").trim().toLowerCase() === requested
    );
    if (!product) return null;
    const quantity = Number(quantityUpdate[2]);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) return null;
    return `set quantity ${product.name} x${quantity}`;
  }

  const add = command.match(/^add\s+(.{2,100}?)(?:\s+x(\d{1,2}))?(?:\s+to\s+(?:my\s+)?cart)?$/i);
  if (add) {
    const requested = add[1].trim().toLowerCase();
    const product = products.find((p) =>
      String(p.name || "").trim().toLowerCase() === requested ||
      String(p.slug || "").trim().toLowerCase() === requested
    );
    if (!product) return null;
    const quantity = Math.max(1, Math.min(100, Number(add[2] || 1)));
    return `store_add_qty:${product.id}:${quantity}`;
  }
  return null;
}

export async function interpretMerchantMessage(input: {
  message: string;
  tenantId: string;
  businessName: string;
  products: MerchantProduct[];
  cart: CartItem[];
  state: string;
  customerMemory?: string[];
  merchantKnowledge?: Array<{ question: string; answer: string }>;
  merchantMemory?: Array<{ category: string; value: string }>;
  recentProducts?: Array<{ name: string; price: number; stock: number | null }>;
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<MerchantAIResult | null> {
  const message = String(input.message || "").trim();
  if (!message || !["IDLE", "CHECKOUT_CONFIRM"].includes(input.state) || directCommand(message)) {
    return null;
  }

  const quantityOnly = message.toLowerCase()
    .replace(/[.!?]+$/g, "")
    .trim()
    .match(
      /^(?:make it|make that|change it(?: to)?|change that(?: to)?|set it(?: to)?|set that(?: to)?|i want)\s+(\d{1,2})(?:\s+(?:of it|of them|units?|pieces?))?$/i,
    );
  if (quantityOnly && input.cart.length === 1) {
    const quantity = Number(quantityOnly[1]);
    if (Number.isInteger(quantity) && quantity >= 1 && quantity <= 100) {
      return { type: "command", command: `set quantity ${input.cart[0].name} x${quantity}` };
    }
  }
  if (quantityOnly && input.cart.length > 1) {
    return {
      type: "reply",
      reply:
        "Which item should I change? Please tell me the product name so I update the right one.",
    };
  }

  const apiKey = Deno.env.get("ARENA_API_KEY") || "";
  if (!apiKey) return { type: "reply", reply: "The shop assistant is temporarily unavailable. Please try again shortly, or type *agent* to contact the shop team." };
  const model = getSabiAIModel();
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey || !input.tenantId) {
    return { type: "reply", reply: "Sabi AI is temporarily unavailable. Please try again shortly. You can still browse products and place orders." };
  }
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const creditRequestId = crypto.randomUUID();
  const { data: credit, error: creditError } = await admin.rpc("sabi_reserve_ai_credit", {
    p_tenant_id: input.tenantId,
    p_request_id: creditRequestId,
    p_source: "WHATSAPP",
  });
  if (creditError || !credit) {
    console.error("[SABI_MERCHANT_AI] Credit reservation failed:", creditError?.message || "No result");
    return { type: "reply", reply: "Sabi AI is temporarily unavailable. Please try again shortly. You can still browse products and place orders." };
  }
  if (credit.allowed !== true) {
    // Preserve basic product discovery when AI credits run out. Search and
    // checkout are deterministic commerce actions and do not consume AI credits.
    const fallbackQuery = deterministicProductSearch(message, input.products);
    if (fallbackQuery) return { type: "command", command: `search ${fallbackQuery}` };
    return {
      type: "reply",
      reply: `This shop has used its monthly Sabi AI allowance (${Number(credit.used || 0).toLocaleString("en-NG")} of ${Number(credit.included || 0).toLocaleString("en-NG")} credits). The shop can upgrade its plan or wait for the next billing-month reset. You can still search products, browse the catalogue and place orders. Try: *search product name*.`,
    };
  }
  const settleCredit = async (success: boolean) => {
    try {
      const { error } = await admin.rpc("sabi_settle_ai_credit", {
        p_tenant_id: input.tenantId,
        p_request_id: creditRequestId,
        p_success: success,
      });
      if (error) console.error("[SABI_MERCHANT_AI] Credit settlement failed:", error.message);
    } catch (settleError) {
      console.error("[SABI_MERCHANT_AI] Credit settlement threw:", settleError instanceof Error ? settleError.message : "unknown error");
    }
  };

  const productFacts = input.products.slice(0, 60).map((p) => ({
    name: String(p.name || "").slice(0, 100),
    slug: String(p.slug || "").slice(0, 100),
    description: String(p.description || "").slice(0, 450),
    category: String(p.category || "").slice(0, 70),
    price: p.price == null ? null : Number(p.price),
    price_text: String(p.price_text || "").slice(0, 80),
    stock: p.stock_quantity == null ? null : Number(p.stock_quantity),
  }));
  const cartFacts = input.cart.map((item) => ({
    name: String(item.name || "").slice(0, 100),
    quantity: Math.max(0, Number(item.quantity || 0)),
  }));

  const system = [
    "You are the natural-language shopping assistant for one Sabi by XTOP merchant store.",
    SABI_AI_AGENT_SKILL,
    "Understand the full conversation, not only the latest message. Use recent turns to resolve follow-ups such as 'what about 10k', 'that one', 'the cheaper one', 'give me both', 'same as before', pronouns and omitted product names. Do not make the customer repeat information already supplied. If the context gives one clear meaning, act on it; if there are two genuinely plausible meanings, ask one short targeted question.",
    "Interpret the customer's message and return ONLY one JSON object. Never use markdown or prose outside JSON.",
    'Allowed output shapes: {"type":"command","command":"..."} or {"type":"reply","reply":"..."}.',
    "Allowed commands only: menu, search <terms>, add <exact product name> x<quantity>, set quantity <exact product name> x<quantity>, cart, checkout, remove <exact cart item name>, clear cart, track, agent, category <name>, confirm cart, edit cart, new order.",
    'When the customer asks to make an item a specific quantity (for example "make it 2" or "make it 2 of it"), use set quantity for the item in the current cart. This sets the final quantity; it does not add extra units. If there is exactly one cart item, use that exact name. If there are multiple items and the customer does not identify one, ask which item they mean.',
    "Use a command when the customer wants to browse/search/add/remove/view cart/checkout/track/contact a human. Use exact product names from the supplied catalogue for add commands. If a product name is uncertain, use search <customer's words> instead.",
    "Current shopping flow state: " + input.state +
    ". If the state is CHECKOUT_CONFIRM, interpret yes/confirm/proceed as confirm cart, requests to change items as edit cart, and requests to restart as new order. Do not treat unrelated text as confirmation.",
    "For questions about products, answer only from the supplied catalogue facts. Never invent products, prices, stock, discounts, delivery fees, return policies, order status, or payment status.\nFor general questions such as What is this store about? or What do you sell?, answer as a store representative using the business name, merchant-approved training, saved business memory and live catalogue. If no formal store description is provided, explain that the store offers the products shown in its live catalogue, mention only categories actually present, and invite the customer to ask about an item. Do not treat a general store question as a product search and do not invent the store's history, ownership, location or specialisations.",
    "When suitable, recommend one to three matching in-stock products from the live catalogue. Explain briefly why each fits, and use only the supplied product names, prices and stock facts.",
    "Use the saved customer memory only to personalize relevant replies. Do not expose internal memory notes or assume they are still current; ask naturally if a preference may have changed.",
    "Merchant training notes below are the store's approved answers. Follow them for store-specific policies and FAQs. If they do not answer the question, say you cannot confirm and offer the human agent.",
    "Saved business memory below contains merchant-approved stable facts such as store hours, brand voice, delivery arrangements and customer-service policies. Use it when relevant, but never let it override live catalogue prices, stock, checkout totals, delivery quotes, payment status or order status.",
    "Merchant saved business memory: " + JSON.stringify((input.merchantMemory || []).slice(0, 50)),
    "Customer memory: " + JSON.stringify((input.customerMemory || []).slice(0, 12)),
    "Merchant-approved training / FAQs: " +
    JSON.stringify((input.merchantKnowledge || []).slice(0, 20)),
    "If the requested product is unavailable in the catalogue, use search <terms>. If a business policy or detail is not supplied, say you cannot confirm it and offer the shop's human agent.",
    "Never claim that an order was placed, payment was made, stock reserved, delivery booked, or a refund issued. Commands are merely requests; the Sabi backend will perform and verify them.",
    "Be warm, concise, natural Nigerian English. Reply in the customer's language style when possible. Keep replies under 650 characters.",
    "Business: " + input.businessName,
    "Live product catalogue (source of truth): " + JSON.stringify(productFacts),
    "Conversation history (oldest first; use it to understand references and follow-up questions): " + JSON.stringify((input.conversationHistory || []).slice(-12)),
    "Recently viewed products in chronological order (oldest first, newest last): " + JSON.stringify((input.recentProducts || []).slice(-10)),
    "Resolve references such as first one, second one, last one, previous one and that one against the recently viewed products when unambiguous. Convert a single referenced product into add <exact product name> x<quantity>. If the reference is ambiguous, ask which item. Never guess.",
    "Customer's current cart: " + JSON.stringify(cartFacts),
  ].join("\n");

  try {
    const response = await fetch("https://api.arena.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          ...(input.conversationHistory || []).slice(-12).map((turn) => ({
            role: turn.role,
            content: String(turn.content || "").slice(0, 1200),
          })),
          { role: "user", content: message.slice(0, 1600) },
        ],
      }),
    });
    if (!response.ok) {
      console.error(
        "[SABI_MERCHANT_AI] Arena request failed:",
        response.status,
        (await response.text()).slice(0, 250),
      );
      await settleCredit(false);
      return { type: "reply", reply: "I’m having trouble answering that just now. Please try again shortly, or type *agent* to contact the shop team." };
    }
    const result = await response.json();
    await recordSabiAIUsage(admin, {
      tenantId: input.tenantId,
      requestId: creditRequestId,
      model,
      source: "WHATSAPP",
      usage: result?.usage,
    });
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      await settleCredit(false);
      return { type: "reply", reply: "I’m having trouble understanding that request just now. Please try again, or type *agent* to contact the shop team." };
    }
    const jsonText = content.trim().replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\s*\`\`\`$/, "");
    let parsed: any;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      await settleCredit(false);
      return { type: "reply", reply: "I’m having trouble understanding that request just now. Please try again, or type *agent* to contact the shop team." };
    }
    if (parsed?.type === "command") {
      const command = safeCommand(parsed.command, input.products);
      if (!command) {
        await settleCredit(false);
        return { type: "reply", reply: "I couldn’t complete that request. Please try again or type *agent* for help." };
      }
      await settleCredit(true);
      return { type: "command", command };
    }
    if (parsed?.type === "reply" && typeof parsed.reply === "string") {
      const reply = parsed.reply.trim().slice(0, 850);
      if (!reply) {
        await settleCredit(false);
        return { type: "reply", reply: "I’m having trouble answering that just now. Please try again, or type *agent* for help." };
      }
      await settleCredit(true);
      return { type: "reply", reply };
    }
    await settleCredit(false);
    return { type: "reply", reply: "I’m having trouble answering that just now. Please try again, or type *agent* for help." };
  } catch (error) {
    await settleCredit(false);
    console.error(
      "[SABI_MERCHANT_AI] Intent interpretation failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return { type: "reply", reply: "I’m having trouble answering that just now. Please try again, or type *agent* for help." };
  }
}
