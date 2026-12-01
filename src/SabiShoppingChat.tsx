import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUp, Check, ChevronDown, Compass, Menu, MessageSquare, Package, Plus, Search, ShoppingBag, ShoppingCart, Sparkles, Store, X } from "lucide-react";
import { supabase } from "./lib/supabase";
import { addToMarketplaceCart, getMarketplaceCart, getSafeProductImageUrl, type SabiMarketplaceCartItem } from "./marketplaceCart";
import SabiChatCheckout from "./SabiChatCheckout";
import "./SabiShoppingChat.css";

type ShoppingProduct = {
  product_id: string;
  product_name: string;
  product_description: string | null;
  product_category: string | null;
  product_price: number | string | null;
  product_stock: number | string | null;
  product_image_url: string | null;
  business_name: string;
  business_slug: string | null;
  seller_rating: number | string | null;
  seller_review_count: number | string | null;
};

type ShoppingOrder = {
  reference: string;
  status: string;
  payment_status: string;
  item_subtotal: number | string;
  delivery_total: number | string;
  total: number | string;
  created_at: string;
  paid_at: string | null;
  sellers: Array<{
    merchant_name: string;
    order_id: string;
    order_number: string;
    status: string;
    payment_status: string;
    shipping_required: boolean;
    shipping_payment_status: string;
    tracking_number?: string | null;
    tracking_url?: string | null;
    delivery_status?: string | null;
    requests?: Array<{ request_type: string; status: string; reason: string; created_at: string }>;
    items: Array<{ product_name: string; quantity: number; unit_price: number | string; line_total: number | string }>;
  }>;
};

type ShoppingMessage = {
  role: "user" | "assistant";
  content: string;
  products?: ShoppingProduct[];
  orders?: ShoppingOrder[];
};

type Conversation = {
  id: string;
  title?: string;
  first_message?: string;
  updated_at?: string;
  created_at?: string;
};

const money = (value: number) => `₦${value.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
function renderInline(text: string, keyPrefix: string) {
  const normalized = text.replace(/\\\*\\\*/g, "**").replace(/\\\*/g, "*");
  const parts = normalized.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+|\*\*[^*]+\*\*|\*[^*]+\*|\x60[^\x60]+\x60)/g);
  return parts.map((part: string, index: number) => {
    const key = keyPrefix + "-" + index;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (link) return <a key={key} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
    if (/^https?:\/\//i.test(part)) {
      const url = part.replace(/[.,!?;:]+$/, "");
      const trailing = part.slice(url.length);
      return <Fragment key={key}><a href={url} target="_blank" rel="noopener noreferrer">{url}</a>{trailing}</Fragment>;
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={key}>{part.slice(1, -1)}</em>;
    if (part.startsWith("\x60") && part.endsWith("\x60")) return <code key={key}>{part.slice(1, -1)}</code>;
    return part;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: { type: "ul" | "ol"; items: string[] } | null = null;
  const flushList = () => {
    if (!list) return;
    const Tag = list.type;
    blocks.push(<Tag key={"list-" + blocks.length}>{list.items.map((item, index) => <li key={index}>{renderInline(item, "li-" + blocks.length + "-" + index)}</li>)}</Tag>);
    list = null;
  };
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) { flushList(); return; }
    const bullet = /^(?:[-•*])\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      const type = bullet ? "ul" : "ol";
      if (list && list.type !== type) flushList();
      if (!list) list = { type, items: [] };
      list.items.push((bullet || numbered)![1]);
      return;
    }
    flushList();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const Tag = heading[1].length === 1 ? "h3" : "h4";
      blocks.push(<Tag key={"heading-" + index}>{renderInline(heading[2], "h-" + index)}</Tag>);
    } else {
      blocks.push(<p key={"p-" + index}>{renderInline(line, "p-" + index)}</p>);
    }
  });
  flushList();
  return <div className="sabi-formatted-message">{blocks}</div>;
}

export default function SabiShoppingChat({
  signedIn,
  onSignIn,
  shopSlug,
}: {
  signedIn: boolean;
  onSignIn: () => void;
  shopSlug?: string;
}) {
  const [messages, setMessages] = useState<ShoppingMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [cartItems, setCartItems] = useState<SabiMarketplaceCartItem[]>(() => getMarketplaceCart());
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  useEffect(() => {
    const syncCart = () => setCartItems(getMarketplaceCart());
    window.addEventListener("sabi-cart-updated", syncCart);
    window.addEventListener("storage", syncCart);
    return () => {
      window.removeEventListener("sabi-cart-updated", syncCart);
      window.removeEventListener("storage", syncCart);
    };
  }, []);

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  function addProduct(product: ShoppingProduct) {
    const stock = Number(product.product_stock || 0);
    if (stock < 1) { setError("This product is currently out of stock."); return; }
    const next = addToMarketplaceCart({
      product_id: product.product_id,
      product_name: product.product_name,
      product_price: Number(product.product_price || 0),
      product_image_url: getSafeProductImageUrl(product.product_image_url),
      business_name: product.business_name,
      business_slug: product.business_slug,
      product_stock: stock,
    }, 1);
    setCartItems(next);
    setError("");
    setMessages(current => [...current, {
      role: "assistant",
      content: "Added **" + product.product_name + "** to your shopping cart at " + money(Number(product.product_price || 0)) + ". Your cart now has " + next.reduce((sum, item) => sum + item.quantity, 0) + " item(s). Keep shopping or say **checkout** when you are ready."
    }]);
  }

  function buyProduct(product: ShoppingProduct) {
    const stock = Number(product.product_stock || 0);
    if (stock < 1) { setError("This product is currently out of stock."); return; }
    const next = addToMarketplaceCart({
      product_id: product.product_id,
      product_name: product.product_name,
      product_price: Number(product.product_price || 0),
      product_image_url: getSafeProductImageUrl(product.product_image_url),
      business_name: product.business_name,
      business_slug: product.business_slug,
      product_stock: stock,
    }, 1);
    setCartItems(next);
    setError("");
    setCheckoutOpen(true);
  }

  function openCheckout() {
    if (!signedIn) { onSignIn(); return; }
    if (!cartItems.length) {
      setMessages(current => [...current, { role: "assistant", content: "Your shopping cart is empty. Ask me to find a product, then tap **Add to cart** on its product card." }]);
      return;
    }
    setCheckoutOpen(true);
  }

  async function loadMyOrders(userText?: string) {
    if (!signedIn) { onSignIn(); return; }
    if (userText) setMessages(current => [...current, { role: "user", content: userText }]);
    setLoading(true);
    setError("");
    const { data, error: ordersError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "customer_orders", surface: "discover" }
    });
    if (ordersError || data?.error) {
      setMessages(current => [...current, { role: "assistant", content: data?.error || ordersError?.message || "I couldn't load your order history. Please try again." }]);
    } else if (!Array.isArray(data?.orders) || data.orders.length === 0) {
      setMessages(current => [...current, { role: "assistant", content: "I couldn't find any marketplace orders linked to your signed-in email address yet. Orders placed with another email won't appear here." }]);
    } else {
      setMessages(current => [...current, {
        role: "assistant",
        content: "Here are your recent Sabi Discover orders. You can check the payment and fulfilment status for each seller below.",
        orders: data.orders as ShoppingOrder[]
      }]);
    }
    setLoading(false);
  }

  async function submitOrderRequest(orderId: string, requestType: "CANCELLATION" | "RETURN" | "REFUND" | "SUPPORT") {
    if (!signedIn) { onSignIn(); return; }
    const labels: Record<string, string> = { CANCELLATION: "cancellation", RETURN: "return", REFUND: "refund", SUPPORT: "support" };
    const reason = window.prompt("Please explain your " + labels[requestType] + " request (at least 5 characters):");
    if (reason === null) return;
    if (reason.trim().length < 5) { setError("Please enter at least five characters explaining your request."); return; }
    setLoading(true);
    setError("");
    const { data, error: requestError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "customer_order_request", surface: "discover", order_id: orderId, request_type: requestType, reason: reason.trim() }
    });
    if (requestError || data?.error) {
      setMessages(current => [...current, { role: "assistant", content: data?.error || requestError?.message || "Your request could not be submitted. Please try again." }]);
    } else {
      setMessages(current => [...current, { role: "assistant", content: "Request submitted successfully. " + String(data.message || "Our team will review it.") }]);
      await loadMyOrders();
    }
    setLoading(false);
  }

  const loadHistory = useCallback(async (selectLatest = true) => {
    if (!signedIn || shopSlug) return;
    setLoadingHistory(true);
    const { data, error: historyError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "history", surface: "discover" },
    });
    if (historyError || data?.error) {
      setError(data?.error || "Your chat history could not be loaded.");
      setLoadingHistory(false);
      return;
    }
    const list: Conversation[] = Array.isArray(data?.conversations) ? data.conversations : [];
    setConversations(list);
    if (selectLatest && list[0]?.id) await openConversation(list[0].id);
    setLoadingHistory(false);
  }, [signedIn, shopSlug]);

  const openConversation = useCallback(async (id: string) => {
    setLoadingHistory(true);
    setError("");
    const { data, error: detailError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "history", surface: "discover", conversation_id: id },
    });
    if (detailError || data?.error) {
      setError(data?.error || "This conversation could not be opened.");
    } else {
      setConversationId(id);
      setMessages((data?.messages || []).map((item: { role: "user" | "assistant"; content: string }) => ({
        role: item.role,
        content: item.content,
      })));
      setSidebarOpen(false);
    }
    setLoadingHistory(false);
  }, []);

  useEffect(() => {
    if (!signedIn || shopSlug) {
      setMessages([]);
      setConversationId("");
      setConversations([]);
      setLoadingHistory(false);
      return;
    }
    void loadHistory(true);
  }, [signedIn, shopSlug, loadHistory]);

  function startNewChat() {
    setConversationId("");
    setMessages([]);
    setDraft("");
    setError("");
    setSidebarOpen(false);
    textareaRef.current?.focus();
  }

  async function sendMessage(event?: FormEvent<HTMLFormElement>, overrideText?: string) {
    event?.preventDefault();
    const text = (overrideText ?? draft).trim();
    if (!text || loading) return;
    if (!signedIn) {
      onSignIn();
      return;
    }

    if (/\b(cancel|cancellation|return|refund)\b.*\b(order|purchase)\b|\b(order|purchase)\b.*\b(cancel|cancellation|return|refund)\b/i.test(text)) {
      setDraft("");
      await loadMyOrders(text);
      return;
    }
    if (/\b(my orders|order history|track (my )?order|order status|where is my order|my last order|recent orders?|purchase history|my purchase|where is my package|where is my delivery)\b/i.test(text)) {
      setDraft("");
      await loadMyOrders(text);
      return;
    }
    if (/\b(?:show|view|see|check|what(?:'s| is) in|contents? of|how many items? (?:are )?in)\b.{0,35}\b(?:my )?(?:cart|basket)\b|\b(?:my cart|my basket|cart contents|basket contents|cart total)\b/i.test(text)) {
      setDraft("");
      const total = cartItems.reduce((sum, item) => sum + Number(item.product_price || 0) * Number(item.quantity || 0), 0);
      const lines = cartItems.map((item, index) =>
        (index + 1) + ". **" + item.product_name + "** — " + item.quantity + " × " +
        money(Number(item.product_price || 0)) + " = " +
        money(Number(item.product_price || 0) * Number(item.quantity || 0)) +
        " (" + item.business_name + ")"
      );
      setMessages(current => [...current, { role: "user", content: text }, {
        role: "assistant",
        content: cartItems.length
          ? "Here is your current Sabi shopping cart:\n\n" + lines.join("\n") +
            "\n\n**" + cartItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0) +
            " item(s) · Cart subtotal: " + money(total) + "**\n\nDelivery and any checkout fees are calculated and shown before you pay. Say **checkout** when you're ready."
          : "Your Sabi shopping cart is currently empty. Ask me to find a product, then tap **Add to cart** or **Buy now** on its product card."
      }]);
      return;
    }
    if (/\b(checkout|check out|pay now|place (my )?order|complete (my )?purchase)\b/i.test(text)) {
      setDraft("");
      setMessages(current => [...current, { role: "user", content: text }]);
      if (cartItems.length) {
        setMessages(current => [...current, { role: "assistant", content: "Let's complete your order. Your secure checkout is now open here in the chat." }]);
        setCheckoutOpen(true);
      } else {
        const previous = [...messages].reverse().find(item => item.role === "assistant" && item.products && item.products.length);
        const lastProducts = previous?.products || [];
        if (lastProducts.length === 1) {
          const product = lastProducts[0];
          if (Number(product.product_stock || 0) > 0) {
            const next = addToMarketplaceCart({
              product_id: product.product_id,
              product_name: product.product_name,
              product_price: Number(product.product_price || 0),
              product_image_url: getSafeProductImageUrl(product.product_image_url),
              business_name: product.business_name,
              business_slug: product.business_slug,
              product_stock: Number(product.product_stock),
            }, 1);
            setCartItems(next);
            setMessages(current => [...current, { role: "assistant", content: "I've added **" + product.product_name + "** to your cart. Your secure checkout is now open here in the chat." }]);
            setCheckoutOpen(true);
          } else {
            setMessages(current => [...current, { role: "assistant", content: "That product is currently out of stock. I can help you find another option." }]);
          }
        } else {
          setMessages(current => [...current, { role: "assistant", content: "Your cart is empty. Choose a product and tap **Add to cart** or **Buy now** to continue." }]);
        }
      }
      return;
    }
    const addIntent = /\b(add|put|include)\b.*\b(cart|basket|xart)\b|\b(add to (?:the )?(?:cart|basket|xart)|buy this|i want this)\b/i.test(text);
    if (addIntent) {
      const previous = [...messages].reverse().find(item => item.role === "assistant" && item.products && item.products.length);
      const available = previous?.products || [];
      const normalized = text.toLowerCase();
      const ordinalMatch = normalized.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th)\b/);
      const ordinal = ordinalMatch
        ? ({ first: 0, "1st": 0, second: 1, "2nd": 1, third: 2, "3rd": 2, fourth: 3, "4th": 3 } as Record<string, number>)[ordinalMatch[1]]
        : -1;
      const matched = available.find(product => normalized.includes(product.product_name.toLowerCase()))
        || (available.length === 1 ? available[0] : ordinal >= 0 ? available[ordinal] : undefined);
      setDraft("");
      setMessages(current => [...current, { role: "user", content: text }]);
      if (matched) {
        addProduct(matched);
      } else if (available.length > 1) {
        const choices = available.slice(0, 4).map((product, index) =>
          (index + 1) + ". **" + product.product_name + "** — " + money(Number(product.product_price || 0)) +
          " (" + Number(product.product_stock || 0) + " in stock)"
        ).join("\n");
        setMessages(current => [...current, {
          role: "assistant",
          content: "Which product should I add? Please reply with its number or exact name.\n\n" + choices
        }]);
      } else {
        setMessages(current => [...current, {
          role: "assistant",
          content: "I couldn't identify a product card to add. Please search for the product first, then tap **Add to cart** on its card."
        }]);
      }
      return;
    }
    setDraft("");
    setError("");
    if (overrideText === undefined) setMessages(current => [...current, { role: "user", content: text }]);
    setLoading(true);
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-ai-core", {
      body: {
        action: "message",
        surface: "discover",
        shop_slug: shopSlug || null,
        conversation_id: conversationId || null,
        message: text,
      },
    });
    if (invokeError || data?.error) {
      setError(data?.error || invokeError?.message || "Sabi could not complete that request. Please try again.");
    } else {
      const nextId = data.conversation_id || conversationId;
      setConversationId(nextId);
      setMessages(current => [...current, {
        role: "assistant",
        content: String(data.reply || "I couldn't prepare a response. Please try again."),
        products: Array.isArray(data.products) ? data.products as ShoppingProduct[] : [],
      }]);
      if (!shopSlug) void loadHistory(false);
    }
    setLoading(false);
  }

  async function copyMessage(content: string, index: number) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIndex(index);
      window.setTimeout(() => setCopiedIndex(null), 1600);
    } catch {
      setError("Copy is not available in this browser.");
    }
  }

  const filteredConversations = conversations.filter(item =>
    (item.title || item.first_message || "New conversation").toLowerCase().includes(historySearch.toLowerCase())
  );

  return (
    <section className={`sabi-chatgpt-shell ${shopSlug ? "merchant-chat" : ""}`} aria-label="Sabi AI assistant">
      <aside className={`sabi-chatgpt-sidebar ${sidebarOpen ? "is-open" : ""}`}>
        <div className="sabi-chatgpt-side-brand">
          <a href="https://ai.sabibyxtop.com.ng" className="sabi-chatgpt-brand">
            <span className="sabi-chatgpt-brand-mark"><Sparkles size={19}/></span>
            <span><strong>Sabi AI</strong><small>by XTOP</small></span>
          </a>
          <button type="button" className="sabi-chatgpt-icon-button sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu"><X size={19}/></button>
        </div>
        <button type="button" className="sabi-chatgpt-new-chat" onClick={startNewChat}><Plus size={17}/> New chat</button>
        <a className="sabi-chatgpt-discover" href="https://discover.sabibyxtop.com.ng"><Compass size={17}/> Explore Sabi Discover <span>↗</span></a>
        {!shopSlug && (
          <div className="sabi-chatgpt-history">
            <div className="sabi-chatgpt-history-heading">Your conversations</div>
            <label className="sabi-chatgpt-search"><Search size={15}/><input value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search chats"/></label>
            <div className="sabi-chatgpt-history-list">
              {filteredConversations.map(item => (
                <button type="button" key={item.id} className={conversationId === item.id ? "active" : ""} onClick={() => void openConversation(item.id)}>
                  <MessageSquare size={15}/><span>{item.title || item.first_message || "New conversation"}</span>
                </button>
              ))}
              {!loadingHistory && filteredConversations.length === 0 && <p>{historySearch ? "No matching chats" : "Your saved chats will appear here."}</p>}
            </div>
          </div>
        )}
        <div className="sabi-chatgpt-sidebar-bottom">
          <a href="https://sabibyxtop.com.ng"><Store size={16}/> About Sabi by XTOP</a>
          <span>AI that helps you think, learn and shop.</span>
        </div>
      </aside>

      {sidebarOpen && <button className="sabi-chatgpt-overlay" type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}/>}

      <div className="sabi-chatgpt-main">
        <header className="sabi-chatgpt-topbar">
          <div className="sabi-chatgpt-top-left">
            <button type="button" className="sabi-chatgpt-icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="Open menu"><Menu size={20}/></button>
            <button type="button" className="sabi-chatgpt-model" onClick={() => setSidebarOpen(value => !value)}>
              {shopSlug ? "Shop assistant" : "Sabi AI"} <ChevronDown size={15}/>
            </button>
          </div>
          <div className="sabi-chatgpt-top-actions">
            <button type="button" className="sabi-chatgpt-orders-button" onClick={() => void loadMyOrders()}><Package size={15}/> My Orders</button>
            <button type="button" className="sabi-chatgpt-cart-button" onClick={openCheckout}><ShoppingCart size={16}/> Cart <span>{cartCount}</span></button>
            <a href="https://discover.sabibyxtop.com.ng" className="sabi-chatgpt-top-discover"><ShoppingBag size={16}/> Discover</a>
          </div>
        </header>

        <div className="sabi-chatgpt-conversation">
          {loadingHistory && messages.length === 0 ? (
            <div className="sabi-chatgpt-loading">Loading your conversations…</div>
          ) : messages.length === 0 ? (
            <div className="sabi-chatgpt-welcome">
              <div className="sabi-chatgpt-welcome-mark"><Sparkles size={27}/></div>
              <h1>{shopSlug ? "How can I help you shop here?" : "What can I help you with?"}</h1>
              <p>{shopSlug ? "Ask me about this shop’s products, prices, features and availability." : "Ask anything. Learn something new, solve a problem, create something or discover what to buy."}</p>
              <div className="sabi-chatgpt-prompt-grid">
                {(shopSlug ? [
                  ["Find a product", "What products do you have in stock?"],
                  ["Compare items", "Compare your best products and explain the differences."],
                  ["Product advice", "Help me choose the right product for my needs."],
                  ["Product details", "Explain the features and benefits of your products."],
                ] : [
                  ["Learn something", "Explain a difficult topic to me in simple terms."],
                  ["Write something", "Help me write a clear and professional message."],
                  ["Solve a problem", "Help me think through a problem step by step."],
                  ["Shop smarter", "Help me find and compare products on Sabi Discover."],
                ]).map(([label, prompt]) => (
                  <button type="button" key={label} onClick={() => setDraft(prompt)}>
                    <strong>{label}</strong><span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="sabi-chatgpt-messages">
              {messages.map((item, index) => (
                <article className={`sabi-chatgpt-message ${item.role}`} key={index}>
                  {item.role === "assistant" && <div className="sabi-chatgpt-assistant-mark"><Sparkles size={16}/></div>}
                  <div className="sabi-chatgpt-message-body">
                    <div className="sabi-chatgpt-message-text"><FormattedMessage content={item.content}/></div>
                    {item.products && item.products.length > 0 && (
                      <div className="sabi-chatgpt-products">
                        <div className="sabi-chatgpt-products-heading">Products from Sabi Discover</div>
                        {item.products.map(product => {
                          const price = Number(product.product_price || 0);
                          const imageUrl = getSafeProductImageUrl(product.product_image_url);
                          const stock = Number(product.product_stock || 0);
                          const href = product.business_slug
                            ? `https://${product.business_slug}.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`
                            : `https://discover.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`;
                          return (
                            <article className="sabi-chatgpt-product" key={product.product_id}>
                              <div className="sabi-chatgpt-product-media">
                                {imageUrl
                                  ? <a className="sabi-chatgpt-product-image-link" href={imageUrl} target="_blank" rel="noopener noreferrer" aria-label={"View photo of " + product.product_name}><img src={imageUrl} alt={product.product_name} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; event.currentTarget.parentElement?.classList.add("image-unavailable"); }}/><span className="sabi-chatgpt-product-placeholder"><ShoppingBag size={22}/><small>Image unavailable</small></span></a>
                                  : <span className="sabi-chatgpt-product-placeholder"><ShoppingBag size={22}/><small>Photo not uploaded</small></span>}
                              </div>
                              <div className="sabi-chatgpt-product-info">
                                <strong>{product.product_name}</strong>
                                <b>{money(price)}</b>
                                <small><Store size={12}/> {product.business_name}</small>
                                <small className={stock > 0 ? "in-stock" : "out-stock"}>{stock > 0 ? `${stock.toLocaleString("en-NG")} in stock` : "Currently out of stock"}</small>
                                {product.product_description && <p>{product.product_description}</p>}
                                <div className="sabi-chatgpt-product-actions">
                                  <button type="button" onClick={() => addProduct(product)} disabled={stock < 1}><ShoppingBag size={14}/> Add to cart</button>
                                  <button type="button" className="buy-now" onClick={() => buyProduct(product)} disabled={stock < 1}>Buy now</button>
                                  <a href={href} target="_blank" rel="noopener noreferrer">Details ↗</a>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                    {item.orders && item.orders.length > 0 && (
                      <div className="sabi-chatgpt-order-list">
                        {item.orders.map(order => (
                          <section className="sabi-chatgpt-order-card" key={order.reference}>
                            <div className="sabi-chatgpt-order-head"><div><small>ORDER REFERENCE</small><strong>{order.reference}</strong></div><span className={"sabi-chatgpt-order-status " + String(order.payment_status || order.status).toLowerCase()}>{String(order.payment_status || order.status).replace(/_/g," ")}</span></div>
                            <div className="sabi-chatgpt-order-total"><span>Total paid / payable</span><strong>{money(Number(order.total || 0))}</strong></div>
                            <small className="sabi-chatgpt-order-date">Placed {new Date(order.created_at).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"})}</small>
                            {order.sellers.map(seller => (
                              <div className="sabi-chatgpt-seller-order" key={seller.order_number || seller.merchant_name}>
                                <div><strong>{seller.merchant_name}</strong><span>{seller.order_number ? "Order " + seller.order_number : "Seller order"}</span></div>
                                <small>Fulfilment: {String(seller.status).replace(/_/g," ")} · Payment: {String(seller.payment_status).replace(/_/g," ")}</small>
                                {seller.tracking_url ? <a className="sabi-chatgpt-tracking-link" href={seller.tracking_url} target="_blank" rel="noopener noreferrer">Track delivery ↗</a> : <small className="sabi-chatgpt-tracking-pending">{seller.tracking_number ? "Tracking: " + seller.tracking_number : "Tracking details will appear when the seller or delivery partner adds them."}</small>}
                                {seller.items.map((orderedItem,index)=><p key={index}>{orderedItem.quantity} × {orderedItem.product_name} — {money(Number(orderedItem.line_total || 0))}</p>)}
                                {seller.requests?.length ? <div className="sabi-chatgpt-request-history">{seller.requests.map((request,index)=><small key={index}>{request.request_type.replace(/_/g," ")}: {request.status.replace(/_/g," ")} · {new Date(request.created_at).toLocaleDateString("en-NG")}</small>)}</div> : null}
                                <div className="sabi-chatgpt-order-actions">
                                  {!["CANCELLED","COMPLETED","DISPATCHED"].includes(String(seller.status).toUpperCase()) && <button type="button" onClick={() => void submitOrderRequest(seller.order_id,"CANCELLATION")}>Request cancellation</button>}
                                  {String(seller.payment_status).toUpperCase() === "PAID" && <button type="button" onClick={() => void submitOrderRequest(seller.order_id,"REFUND")}>Request refund</button>}
                                  {String(seller.payment_status).toUpperCase() === "PAID" && String(seller.status).toUpperCase() === "COMPLETED" && <button type="button" onClick={() => void submitOrderRequest(seller.order_id,"RETURN")}>Request return</button>}
                                  <button type="button" onClick={() => void submitOrderRequest(seller.order_id,"SUPPORT")}>Get help</button>
                                </div>
                              </div>
                            ))}
                          </section>
                        ))}
                      </div>
                    )}
                    {item.role === "assistant" && <div className="sabi-chatgpt-message-tools"><button type="button" onClick={() => void copyMessage(item.content, index)}>{copiedIndex === index ? <Check size={14}/> : <span>▢</span>}{copiedIndex === index ? "Copied" : "Copy"}</button></div>}
                  </div>
                </article>
              ))}
              {loading && <div className="sabi-chatgpt-thinking"><span/><span/><span/> Sabi is thinking…</div>}
              <div ref={bottomRef}/>
            </div>
          )}
        </div>

        {error && <div className="sabi-chatgpt-error" role="alert">{error}</div>}
        <SabiChatCheckout open={checkoutOpen} items={cartItems} onItemsChange={setCartItems} onClose={() => setCheckoutOpen(false)} />
        <div className="sabi-chatgpt-composer-wrap">
          <form className="sabi-chatgpt-composer" onSubmit={event => void sendMessage(event)}>
            <textarea ref={textareaRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Message Sabi AI" rows={1} maxLength={4000}/>
            <button type="submit" disabled={!draft.trim() || loading} aria-label="Send message">{loading ? <span className="sabi-chatgpt-send-loading"/> : <ArrowUp size={19}/>}</button>
          </form>
          <p>Sabi AI can make mistakes. Check important information and confirm product details before purchasing.</p>
        </div>
      </div>
    </section>
  );
}
