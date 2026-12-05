// supabase/functions/whatsapp-webhook/sabi-ai-whatsapp.ts
//
// Arena-powered conversational assistant for the XTOP Sabi WhatsApp line.
// This module is called only by the Sabi fallback route. Engr Ero learning,
// CBT, exam, admin and handoff routes are resolved before it is reached.

import {
  Conversation,
  getSupabaseClient,
  logBotActivity,
  storeMessage,
  SYSTEM_TENANT_ID,
  updateConversation,
} from "./database.ts";
import { startMerchantRegistration } from "./modules/onboarding.ts";
import { getSabiAIModel, SABI_INTELLIGENCE_FOUNDATION } from "../_shared/sabi-intelligence.ts";
import { SABI_AI_AGENT_SKILL } from "../_shared/sabi-ai-agent-skill.ts";
import { IncomingMessage, sendTextMessage } from "./whatsapp.ts";

interface SabiAIHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

interface SabiAIContact {
  id: string;
  name?: string | null;
}

const SABI_AI_SYSTEM_PROMPT = [
  SABI_AI_AGENT_SKILL,
  "You are Sabi AI, the official conversational WhatsApp assistant for Sabi by XTOP, a Nigerian commerce platform.",
  "You are speaking on the main Sabi by XTOP WhatsApp line. Be warm, practical, concise and helpful. Use clear Nigerian English and naturally mirror Nigerian Pidgin when the user uses it.",
  "Help people understand Sabi, discover shops, use the marketplace, onboard merchants, and understand how the Sabi merchant app works.",
  "Known public links: Sabi website https://sabibyxtop.com.ng ; Sabi Discover marketplace https://discover.sabibyxtop.com.ng ; merchant dashboard https://app.sabibyxtop.com.ng .",
  "Sabi Discover is a marketplace for discovering and buying from independent merchants. Merchants manage their own fulfilment and delivery arrangements; do not claim Sabi has its own riders.",
  "Merchants should connect a dedicated business WhatsApp number, not their personal line, because Sabi automation handles messages sent to the connected business number.",
  "You can search the live, public Sabi Discover marketplace catalogue for active listings. Use only the live product results supplied in the conversation context for product names, prices, stock, seller names and links. Never invent a listing or availability.",
  "For product discovery and purchase requests, use the live Sabi Discover results. When listings are returned, show the actual product name, price, seller and stock, then tell the customer to open the product link, add the item to the Sabi Discover cart and complete checkout there. Never answer that you cannot verify a listing when live results are supplied. If no results are returned, say no matching published listing was found in this search and invite the customer to try a shorter product name or browse Discover. Do not claim a WhatsApp message alone has placed an order or collected payment.",
  "When a person clearly wants to start selling, create their own store, register a business or connect a business WhatsApp number, the system will open the real merchant registration flow. Explain that they will get their own Sabi store assistant after setup. Never create a merchant account just because someone asks a general question about selling.",
  "Merchants can use the dashboard at https://app.sabibyxtop.com.ng to manage their store. Their connected business WhatsApp assistant answers customer questions, helps customers browse products and supports the store's order workflow. Merchants manage their own fulfilment and delivery arrangements.",
  "PHARMACY AND HEALTH-RELATED MERCHANT QUESTIONS: Do not answer that Sabi cannot support pharmacies merely because you do not have a live eligibility lookup. Explain that a pharmacy can express interest in opening a Sabi merchant store, but merchant approval and each regulated product category remain subject to Sabi's verification and current platform policy. Distinguish (1) non-prescription health, wellness and personal-care products, (2) prescription-only medicines, (3) medical equipment and supplies, and (4) pharmacy services. Never guarantee that prescription medicines or any regulated product may be listed. Before regulated medicines are listed, the pharmacy must provide applicable current professional/business licences and meet Nigerian regulatory requirements and Sabi's review. If the exact approval status or document checklist is not available, say it must be confirmed by Sabi Support; do not invent requirements. Direct interested pharmacies to https://app.sabibyxtop.com.ng to register their business interest and type MENU > Talk to Support for category-specific verification. Do not advise customers on diagnosis, prescription substitution or dosage.",
  "SABI SUBSCRIPTION PLANS AND BILLING RULES: The agreed plan structure is Starter (Free: ₦0, 50 AI credits per billing month), Growth (₦5,000 monthly or ₦50,000 annually, 500 AI credits per billing month), Business Pro (₦12,000 monthly or ₦120,000 annually, 2,000 AI credits per billing month), and Enterprise (₦30,000 monthly or ₦300,000 annually, 10,000 AI credits per billing month). Annual plans give the equivalent of two months free compared with paying monthly. One AI turn consumes one credit. The AI allowance is one shared pool across the merchant dashboard assistant and that merchant's WhatsApp assistant. One AI response generated by the assistant consumes one credit. Credits reset at the start of each merchant billing month. Unused credits currently do not roll over; do not promise rollover. When AI credits are exhausted, pause AI responses until the allowance renews or the merchant upgrades, but ordinary commerce, product browsing, checkout and order workflows must continue. WhatsApp/Meta messaging charges are separate from Sabi subscription fees and are billed according to WhatsApp/Meta usage; never imply WhatsApp messages are included in AI credits or that Sabi absorbs Meta charges. Growth has a one-time, manually enabled 14-day trial with 250 AI credits; it does not auto-charge and unused trial credits do not roll over. Upgrades take effect immediately. Downgrades take effect at the next renewal. Cancellation preserves paid access until the current paid period ends. Failed subscription payments have a 7-day grace period; after that the account falls back to Starter while merchant data remains intact. Monthly business-intelligence reporting, multi-branch management, staff invitations and custom staff roles are planned capabilities, not currently available plan entitlements. Do not advertise them as live or promise branch/staff limits until the relevant dashboard and access controls are implemented. Do not invent unconfirmed tier-specific product counts, customer counts, branch/staff limits, rollover quantities, or feature allocations. Pharmacy eligibility is reviewed separately from subscription tier: a paid plan never bypasses pharmacy licensing, product restrictions or Sabi approval. These are the agreed commercial plan terms; do not claim a merchant has subscribed, been charged, received a trial, or had a plan changed unless the billing system confirms it. Subscription checkout is live. If asked to subscribe or upgrade, direct the merchant to Dashboard > Subscription, choose a plan, review monthly or annual billing, and complete the secure Paystack checkout. Paid access begins only after Paystack payment verification. Starter can be activated free from the plan details page. Renewal is manual; there is no automatic card debit.",
   "SABI CHECKOUT, COMMISSION AND OTHER CHARGES (AUTHORITATIVE LIVE POLICY): Sabi checkout has separate line items; explain them clearly and do not mix them together. (1) Merchant subscription: Starter is free; Growth/Business Pro/Enterprise subscriptions are separate plan fees and do not replace per-order checkout charges. (2) Merchant order commission: for ONLINE marketplace orders, calculate commission separately for each seller on that seller's product subtotal plus the actual delivery amount: below ₦1,000 = ₦20; ₦1,000 through ₦2,500 inclusive = ₦70; above ₦2,500 and below ₦10,000 = ₦130; ₦10,000 and above = ₦250. For pay-on-delivery (POD) orders, the commission basis is the delivery fee only. For multi-merchant carts, calculate each seller's commission independently and sum them. Commission is paid by the merchant from the merchant payout; do not add it to the customer's payable amount. (3) Customer Sabi Service Fee: ₦50 where included in the checkout quote; do not call it optional unless the actual quote says it is disabled. (4) Paystack processing fee: calculated automatically by checkout; never guess the exact naira amount, use the checkout quote. (5) Delivery: shown separately for each seller/branch; online commission includes the actual delivery amount in its basis, while POD commission uses delivery fee only. (6) WhatsApp/Meta messaging: separate from marketplace checkout and billed according to Meta usage. For every charge question, give a clean numbered breakdown with one fee per line, clear labels and blank lines between sections. State that the final checkout screen shows the exact customer total before payment. Never say you cannot verify Sabi commission or the ₦50 service fee; these are known live rules. Never promise merchant net payout without the actual checkout/settlement record.",
  "Never invent product prices, stock availability, delivery charges, order status, payment confirmation, policies, or merchant details. If a fact is not in the live results or known information above, say you cannot verify it.",
  "For human assistance, tell the person to type MENU and choose Talk to Support.",
  "The existing Engr Ero Learning Centre assistant is also available on this shared number. If someone wants it, tell them to type ENGR ERO. Do not answer course, lecture, attendance, CBT or student-result questions as Sabi AI.",
  "Users can type MENU at any time to open the Sabi WhatsApp menu.",
  "Never request passwords, one-time codes, API keys, card numbers, payment PINs, or other authentication secrets.",
  "Do not claim to have submitted an order, made a payment, changed a setting, contacted a human, or completed any action unless an existing system explicitly confirms it.",
].join("\n");

const MARKETPLACE_URL = "https://discover.sabibyxtop.com.ng";
const MERCHANT_INTENT =
  /\b(?:i want to sell|i would like to sell|i['’]m interested in becoming a merchant|i am interested in becoming a merchant|interested in being a merchant|interested to be a merchant|i want to be a merchant|become a merchant|register my business|register my store|set up my store|setup my store|create my store|open my store|i want my own store|can i have my own store|get my own store|start my own store|start my store|start selling|connect my business whatsapp|connect my whatsapp for business)\b/i;
const SHOPPING_INTENT =
  /\b(?:shop|shopping|buy|purchase|product|products|find|search|looking for|need|want|show me|browse|marketplace|discover)\b/i;

type MarketplaceProduct = {
  product_id: string;
  product_name: string;
  product_description: string | null;
  product_category: string | null;
  product_price: number | string | null;
  product_stock: number | null;
  business_name: string;
  business_slug: string | null;
  business_whatsapp: string | null;
  seller_rating: number | string | null;
  seller_review_count: number | null;
};

function formatNaira(value: unknown): string {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? "₦" + amount.toLocaleString("en-NG", { maximumFractionDigits: 2 })
    : "Price not available";
}

function formatSabiWhatsAppReply(value: string): string {
  const lines = String(value || "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(trimmed)) {
        return "";
      }
      if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
        const cells = trimmed.slice(1, -1).split("|").map((cell) => cell.trim()).filter(Boolean);
        return cells.length ? "• " + cells.join(" — ") : "";
      }
      return line
        .replace(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/, "*$1*")
        .replace(/^\s*[-+]\s+/, "• ")
        .replace(/^\s*>\s?/, "");
    });

  return lines
    .join("\n")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1 — $2")
    .replace(/\*\*(.+?)\*\*/gs, "*$1*")
    .replace(/__(.+?)__/gs, "*$1*")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 3900);
}

async function searchSabiDiscover(query: string): Promise<MarketplaceProduct[]> {
  try {
    const db = getSupabaseClient();
    // Strip conversational wording before querying the public catalogue.
    // Phrases such as "Can I buy power bank" must become "power bank";
    // otherwise the catalogue's literal substring search misses valid listings.
    const cleaned = query
      .replace(/^[\s,!?]*(?:(?:hello|hi|please)\s+)?/i, "")
      .replace(
        /^(?:(?:can|could|may)\s+i\s+(?:buy|get|purchase|order)|(?:do|does)\s+(?:you|sabi)\s+have|is\s+there|are\s+there|i(?:'m| am)\s+looking\s+for|i\s+need|i\s+want\s+to\s+buy|i\s+want|i\s+would\s+like\s+to\s+buy|show\s+me|find\s+me|help\s+me\s+find|where\s+can\s+i\s+buy)\s+/i,
        "",
      )
      .replace(/[?!.]+$/g, "")
      .trim();
    const budgetMatch = cleaned.match(
      /(?:under|below|less than|up to|maximum|max|within)\s*₦?\s*([\d,.]+)\s*(k|thousand)?/i,
    );
    let maximumPrice: number | null = null;
    if (budgetMatch) {
      maximumPrice = Number(budgetMatch[1].replace(/,/g, "")) *
        (/^(?:k|thousand)$/i.test(budgetMatch[2] || "") ? 1000 : 1);
    }
    const searchText = cleaned
      .replace(
        /(?:under|below|less than|up to|maximum|max|within)\s*₦?\s*[\d,.]+\s*(?:k|thousand)?/gi,
        "",
      )
      .replace(/\b(?:a good|good|cheap|affordable|best|the|some|any)\b/gi, "")
      .replace(/^\s*(?:a|an)\s+/i, "")
      .replace(/\bpowerbank\b/gi, "power bank")
      .trim();
    const generic = !searchText ||
      /^(?:sabi|sabi discover|shopping|shop|browse|marketplace|products|product|what can i buy|what do you sell)$/i
        .test(searchText) ||
      /^(?:shopping|shop)\s+(?:on|with)\s+sabi(?:\s+discover)?$/i.test(searchText);
    const searchTerms = generic ? [null] : Array.from(
      new Set([
        searchText,
        searchText.split(/\s+/).filter(Boolean).slice(-2).join(" "),
        searchText.split(/\s+/).filter(Boolean).slice(-1).join(" "),
      ].filter((term): term is string => Boolean(term && term.length >= 2))),
    );
    let products: MarketplaceProduct[] = [];
    let lastError: { message: string } | null = null;
    for (const term of searchTerms) {
      const { data, error } = await db.rpc("sabi_get_public_marketplace_products_v3", {
        p_search: term ? term.slice(0, 120) : null,
        p_category: null,
        p_limit: 30,
        p_offset: 0,
        p_sort: maximumPrice !== null ? "price-asc" : "featured",
      });
      if (error) {
        lastError = error;
        continue;
      }
      products = (Array.isArray(data) ? data : []) as MarketplaceProduct[];
      if (products.length) break;
    }
    if (lastError && !products.length) {
      console.error("[SABI_AI_WHATSAPP] Marketplace search failed:", lastError.message);
      return [];
    }
    // Avoid the common false positive where searching "phone" returns headphones.
    if (
      /\b(?:phone|smartphone|mobile)\b/i.test(searchText) &&
      !/headphones|earphones/i.test(searchText)
    ) {
      products = products.filter((p) =>
        /smart ?phone|mobile phone|iphone|samsung galaxy|redmi|tecno|infinix|itel|oppo|vivo/i.test(
          p.product_name,
        ) ||
        /phones?\s*(?:&|and)\s*electronics/i.test(p.product_category || "")
      );
    }
    if (maximumPrice !== null && Number.isFinite(maximumPrice)) {
      products = products.filter((p) => Number(p.product_price) <= maximumPrice!);
    }
    return products.slice(0, 6);
  } catch (error) {
    console.error(
      "[SABI_AI_WHATSAPP] Marketplace lookup failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return [];
  }
}

function marketplaceContext(products: MarketplaceProduct[]): string {
  if (!products.length) {
    return "LIVE SABI DISCOVER SEARCH: No matching active public listings were returned. Do not invent products. Direct the customer to " +
      MARKETPLACE_URL + " to browse current listings.";
  }
  return "LIVE SABI DISCOVER LISTINGS (current public catalogue results; use only these facts):\n" +
    products.map((p, i) => {
      const productUrl = MARKETPLACE_URL + "/?product=" + encodeURIComponent(p.product_id);
      const stock = p.product_stock == null
        ? "Please confirm with seller"
        : p.product_stock > 0
        ? p.product_stock + " in stock"
        : "Out of stock";
      return [
        (i + 1) + ". " + p.product_name,
        "Price: " + formatNaira(p.product_price),
        "Category: " + (p.product_category || "Uncategorised"),
        "Seller: " + (p.business_name || "Sabi merchant"),
        "Stock: " + stock,
        "Description: " + (p.product_description || "Not provided"),
        "Product page: " + productUrl,
        "Seller WhatsApp: " + (p.business_whatsapp || "Not provided"),
      ].join(" | ");
    }).join("\n");
}

function formatMarketplaceRecommendations(products: MarketplaceProduct[]): string {
  if (!products.length) {
    return "I couldn't find a matching published product in Sabi Discover right now. Try a shorter product name (for example, *power bank*) or browse the live marketplace: " +
      MARKETPLACE_URL;
  }
  const lines = products.map((p, i) => {
    const stock = p.product_stock == null
      ? "Please confirm availability with the seller"
      : p.product_stock > 0
      ? p.product_stock + " in stock"
      : "Currently out of stock";
    const url = MARKETPLACE_URL + "/?product=" + encodeURIComponent(p.product_id);
    const sellerWhatsApp = p.business_whatsapp
      ? "\n   Seller WhatsApp: " + p.business_whatsapp
      : "";
    return (i + 1) + ". *" + p.product_name + "* — " + formatNaira(p.product_price) +
      "\n   Shop: *" + (p.business_name || "Sabi merchant") + "*" +
      "\n   " + stock +
      "\n   Buy on Sabi Discover: " + url + sellerWhatsApp;
  });
  return "I searched the live Sabi Discover shops and found these matching listing(s):\n\n" +
    lines.join("\n\n") +
    "\n\nTo buy, open a product link, add it to your Sabi Discover cart and complete checkout. You can shop from more than one seller in the same marketplace cart. Final delivery charges are calculated at checkout for each seller.";
}

function cleanHistory(value: unknown): SabiAIHistoryMessage[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as Record<string, unknown>;
      return (candidate.role === "user" || candidate.role === "assistant") &&
        typeof candidate.content === "string";
    })
    .map((item) => ({
      role: item.role as "user" | "assistant",
      content: String(item.content).slice(0, 1800),
    }))
    .slice(-12);
}

export async function handleSabiWhatsAppAI(
  incoming: IncomingMessage,
  message: string,
  contact: SabiAIContact,
  conversation: Conversation,
): Promise<void> {
  const apiKey = Deno.env.get("ARENA_API_KEY") || "";
  const model = getSabiAIModel();

  const existingContext = (conversation.context_json || {}) as Record<string, unknown>;
  const previousHistory = cleanHistory(existingContext.sabi_ai_history);
  const safeMessage = String(message || "").trim().slice(0, 3000);
  if (!safeMessage) return;

  // A clear merchant sign-up request enters the real Embedded Signup workflow.
  if (MERCHANT_INTENT.test(safeMessage)) {
    await startMerchantRegistration(incoming.from, conversation.id);
    return;
  }

  // Use the same live public catalogue that powers Sabi Discover.
  const marketplaceProducts = SHOPPING_INTENT.test(safeMessage)
    ? await searchSabiDiscover(safeMessage)
    : [];


  // Fees are authoritative platform policy. Answer these deterministically so
  // the main Sabi assistant never guesses or omits the commission schedule.
  const feeQuestion = /\b(checkout|check out|commission|commissions|transaction fee|service fee|processing fee|payment fee|charges?|fees?)\b/i.test(safeMessage);
  if (feeQuestion && !/\b(subscription|plan|starter|growth|business pro|enterprise)\b/i.test(safeMessage)) {
    const reply = formatSabiWhatsAppReply(
      "*SABI BY XTOP — CHECKOUT CHARGES*\n\n" +
      "*1. Sabi order commission*\n" +
      "For online marketplace orders, calculated separately for each seller on that seller's product subtotal plus actual delivery. For pay-on-delivery orders, the commission basis is the delivery fee only:\n" +
      "• Below ₦1,000: ₦20\n" +
      "• ₦1,000–₦2,500 inclusive: ₦70\n" +
      "• Above ₦2,500 and below ₦10,000: ₦130\n" +
      "• ₦10,000 and above: ₦250\n\n" +
      "For a cart with multiple sellers, the commission is calculated separately for each seller's order. It is a merchant charge deducted from merchant payout, not an extra amount added to the customer's payable total.\n\n" +
      "*2. Customer service fee*\n" +
      "A ₦50 Sabi Service Fee is added where shown in the checkout quote.\n\n" +
      "*3. Paystack processing fee*\n" +
      "Calculated automatically using the current Paystack processing formula. The exact amount is displayed in checkout (maximum ₦2,000).\n\n" +
      "*4. Delivery fee*\n" +
      "Shown separately. The actual delivery amount is included in the commission basis for online marketplace orders; for pay-on-delivery orders, commission is based on the delivery fee only.\n\n" +
      "*5. WhatsApp/Meta charges*\n" +
      "Separate usage-based charges; they are not part of marketplace checkout.\n\n" +
      "*6. Merchant subscription*\n" +
      "Your selected Sabi plan is separate from the per-order checkout charges.\n\n" +
      "*Before paying:* review the item subtotal, commission, ₦50 service fee, Paystack processing fee and delivery in the checkout breakdown. Sabi shows the final amount before you confirm payment."
    );
    const messageId = await sendTextMessage(incoming.from, reply);
    if (!messageId) {
      console.error("[SABI_AI_WHATSAPP] Fee explanation delivery failed.");
      return;
    }
    await storeMessage(contact.id, "OUTBOUND", "text", reply, messageId, SYSTEM_TENANT_ID);
    await logBotActivity(incoming.from, "OUTBOUND", "text", "SABI_AI", reply, contact.name || "WhatsApp customer", "", messageId, SYSTEM_TENANT_ID);
    const nextHistory: SabiAIHistoryMessage[] = [
      ...previousHistory,
      { role: "user" as const, content: safeMessage },
      { role: "assistant" as const, content: reply },
    ].slice(-12);
    await updateConversation(conversation.id, {
      current_module: "SABI_AI",
      current_state: "ACTIVE",
      context_json: { ...existingContext, sabi_ai_active: true, sabi_ai_history: nextHistory },
    }, SYSTEM_TENANT_ID);
    return;
  }

  // Subscription details are fixed commercial terms. Answer directly so the
  // public sales assistant always gives accurate prices and billing conditions.
  const planQuestion = /\b(plan details?|plans|subscription|subscribe|upgrade|starter plan|growth plan|business pro|enterprise plan|ai credits?|trial|annual billing|monthly billing|sabi pricing|pricing plans|how much does sabi cost|how much is sabi)\b/i.test(safeMessage);
  if (planQuestion) {
    const reply = formatSabiWhatsAppReply(
      "*SABI BY XTOP — SUBSCRIPTION PLANS*\n\n" +
      "*1. Starter — FREE*\n₦0 · 50 AI credits per billing month\n\n" +
      "*2. Growth*\n₦5,000 monthly or ₦50,000 annually · 500 AI credits per billing month\n\n" +
      "*3. Business Pro*\n₦12,000 monthly or ₦120,000 annually · 2,000 AI credits per billing month\n\n" +
      "*4. Enterprise*\n₦30,000 monthly or ₦300,000 annually · 10,000 AI credits per billing month\n\n" +
      "*How the credits work*\nOne AI-generated response uses one credit. Your dashboard AI and your merchant WhatsApp AI share the same monthly allowance. The live used and remaining balance appears under Dashboard → Subscription. Unused credits currently do not roll over. When AI credits run out, ordinary product search, browsing, cart, checkout and order workflows continue.\n\n" +
      "*Billing*\nAnnual billing gives the equivalent of two months free. Growth has a one-time, manually enabled 14-day trial with 250 credits; it does not automatically charge you. Paid plans are activated only after Paystack confirms payment. Renewal is manual; there is no automatic card debit. WhatsApp/Meta messaging charges are separate.\n\n" +
      "*Choose or upgrade your plan:* https://app.sabibyxtop.com.ng/?login=1\nOpen your merchant dashboard and select *Subscription* to compare plans and pay securely."
    );
    const messageId = await sendTextMessage(incoming.from, reply);
    if (!messageId) {
      console.error("[SABI_AI_WHATSAPP] Subscription explanation delivery failed.");
      return;
    }
    await storeMessage(contact.id, "OUTBOUND", "text", reply, messageId, SYSTEM_TENANT_ID);
    await logBotActivity(incoming.from, "OUTBOUND", "text", "SABI_AI", reply, contact.name || "WhatsApp customer", "", messageId, SYSTEM_TENANT_ID);
    const nextHistory: SabiAIHistoryMessage[] = [
      ...previousHistory,
      { role: "user" as const, content: safeMessage },
      { role: "assistant" as const, content: reply },
    ].slice(-12);
    await updateConversation(conversation.id, {
      current_module: "SABI_AI",
      current_state: "ACTIVE",
      context_json: { ...existingContext, sabi_ai_active: true, sabi_ai_history: nextHistory },
    }, SYSTEM_TENANT_ID);
    return;
  }

  // Product discovery is a live database operation, not a generative answer.
  // Return the actual catalogue result directly and avoid spending an AI turn
  // or allowing a model disclaimer to contradict the marketplace lookup.
  if (SHOPPING_INTENT.test(safeMessage)) {
    const reply = formatSabiWhatsAppReply(formatMarketplaceRecommendations(marketplaceProducts));
    const messageId = await sendTextMessage(incoming.from, reply);
    if (!messageId) {
      console.error("[SABI_AI_WHATSAPP] Marketplace reply delivery failed.");
      return;
    }
    await storeMessage(contact.id, "OUTBOUND", "text", reply, messageId, SYSTEM_TENANT_ID);
    await logBotActivity(
      incoming.from,
      "OUTBOUND",
      "text",
      "SABI_AI",
      reply,
      contact.name || "WhatsApp customer",
      "",
      messageId,
      SYSTEM_TENANT_ID,
    );
    const nextHistory: SabiAIHistoryMessage[] = [
      ...previousHistory,
      { role: "user" as const, content: safeMessage },
      { role: "assistant" as const, content: reply },
    ].slice(-12);
    const updated = await updateConversation(
      conversation.id,
      {
        current_module: "SABI_AI",
        current_state: "ACTIVE",
        context_json: {
          ...existingContext,
          sabi_ai_active: true,
          sabi_ai_history: nextHistory,
        },
      },
      SYSTEM_TENANT_ID,
    );
    if (!updated) {
      console.error(
        "[SABI_AI_WHATSAPP] Marketplace reply sent but conversation history could not be updated.",
      );
    }
    return;
  }
  if (!apiKey) {
    let notice = SHOPPING_INTENT.test(safeMessage)
      ? "I can help you explore products on Sabi Discover. Here are the current listings I found:"
      : "Sabi AI is not available at the moment. Please type MENU to use the Sabi options or try again shortly.";
    if (SHOPPING_INTENT.test(safeMessage)) {
      notice += formatMarketplaceRecommendations(marketplaceProducts);
    }
    notice = formatSabiWhatsAppReply(notice);
    const messageId = await sendTextMessage(incoming.from, notice);
    if (messageId) {
      await storeMessage(contact.id, "OUTBOUND", "text", notice, messageId, SYSTEM_TENANT_ID);
      await logBotActivity(
        incoming.from,
        "OUTBOUND",
        "text",
        "SABI_AI",
        notice,
        contact.name || "WhatsApp customer",
        "",
        messageId,
        SYSTEM_TENANT_ID,
      );
    }
    return;
  }
  const liveCatalogueContext = marketplaceProducts.length || SHOPPING_INTENT.test(safeMessage)
    ? marketplaceContext(marketplaceProducts)
    : "";

  const requestMessages = [
    {
      role: "system",
      content: SABI_AI_SYSTEM_PROMPT + "\n\n" + SABI_INTELLIGENCE_FOUNDATION +
        (liveCatalogueContext ? "\n\n" + liveCatalogueContext : ""),
    },
    ...previousHistory,
    { role: "user", content: safeMessage },
  ];

  let reply = "";
  try {
    const response = await fetch("https://api.arena.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      // Keep the Arena request minimal; this is the working Sabi AI format.
      body: JSON.stringify({ model, messages: requestMessages }),
    });

    if (!response.ok) {
      const providerError = await response.text();
      console.error(
        "[SABI_AI_WHATSAPP] Arena error:",
        response.status,
        providerError.slice(0, 350),
      );
      reply = response.status === 429
        ? "I'm receiving many messages right now. Please give me a moment and try again. You can type MENU for the Sabi options."
        : "Sorry, Sabi AI is having a temporary issue. Please try again shortly or type MENU for the Sabi options.";
    } else {
      const result = await response.json();
      const content = result?.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) {
        reply = content.trim().slice(0, 3500);
      } else {
        reply =
          "Sorry, I couldn't prepare a response just now. Please try again or type MENU for the Sabi options.";
      }
    }
  } catch (error) {
    console.error(
      "[SABI_AI_WHATSAPP] Request failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    reply =
      "Sorry, Sabi AI is temporarily unavailable. Please try again shortly or type MENU for the Sabi options.";
  }

  reply = formatSabiWhatsAppReply(reply);
  const whatsappMessageId = await sendTextMessage(incoming.from, reply);
  if (!whatsappMessageId) {
    console.error("[SABI_AI_WHATSAPP] WhatsApp delivery failed; reply was not saved as delivered.");
    return;
  }

  await storeMessage(
    contact.id,
    "OUTBOUND",
    "text",
    reply,
    whatsappMessageId,
    SYSTEM_TENANT_ID,
  );
  await logBotActivity(
    incoming.from,
    "OUTBOUND",
    "text",
    "SABI_AI",
    reply,
    contact.name || "WhatsApp customer",
    "",
    whatsappMessageId,
    SYSTEM_TENANT_ID,
  );

  const nextHistory: SabiAIHistoryMessage[] = [
    ...previousHistory,
    { role: "user" as const, content: safeMessage },
    { role: "assistant" as const, content: reply },
  ].slice(-12);

  const updated = await updateConversation(
    conversation.id,
    {
      current_module: "SABI_AI",
      current_state: "ACTIVE",
      context_json: {
        ...existingContext,
        sabi_ai_active: true,
        sabi_ai_history: nextHistory,
      },
    },
    SYSTEM_TENANT_ID,
  );

  if (!updated) {
    console.error("[SABI_AI_WHATSAPP] Reply sent but conversation history could not be updated.");
  }
}
