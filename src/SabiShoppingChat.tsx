import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bot, MessageCircle, Send, ShoppingBag, Sparkles, Store } from "lucide-react";
import { supabase } from "./lib/supabase";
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

type ShoppingMessage = {
  role: "user" | "assistant";
  content: string;
  products?: ShoppingProduct[];
};

const money = (value: number) => `₦${value.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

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
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  useEffect(() => {
    let cancelled = false;
    async function restoreConversation() {
      if (!signedIn || shopSlug) {
        setMessages([]);
        setConversationId("");
        setLoadingHistory(false);
        return;
      }
      setLoadingHistory(true);
      const { data, error: historyError } = await supabase.functions.invoke("sabi-ai-core", {
        body: { action: "history", surface: "discover" },
      });
      if (cancelled) return;
      if (historyError || data?.error) {
        setError(data?.error || "Your shopping chat history could not be loaded.");
        setLoadingHistory(false);
        return;
      }
      const latest = (data?.conversations || [])[0];
      if (latest?.id) {
        const { data: detail, error: detailError } = await supabase.functions.invoke("sabi-ai-core", {
          body: { action: "history", surface: "discover", conversation_id: latest.id },
        });
        if (!cancelled && !detailError && !detail?.error) {
          setConversationId(latest.id);
          setMessages((detail?.messages || []).map((item: { role: "user" | "assistant"; content: string }) => ({
            role: item.role,
            content: item.content,
          })));
        }
      }
      if (!cancelled) setLoadingHistory(false);
    }
    restoreConversation();
    return () => { cancelled = true; };
  }, [signedIn, shopSlug]);

  function startNewChat() {
    setConversationId("");
    setMessages([]);
    setDraft("");
    setError("");
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || loading) return;
    if (!signedIn) {
      onSignIn();
      return;
    }
    setDraft("");
    setError("");
    setMessages(current => [...current, { role: "user", content: text }]);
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
      setError(data?.error || invokeError?.message || "Sabi could not complete that shopping search. Please try again.");
    } else {
      setConversationId(data.conversation_id || "");
      setMessages(current => [...current, {
        role: "assistant",
        content: String(data.reply || "I couldn't prepare a response. Please try again."),
        products: Array.isArray(data.products) ? data.products as ShoppingProduct[] : [],
      }]);
    }
    setLoading(false);
  }

  return (
    <section className="sabi-shopping" id="sabi-shopping-assistant" aria-label="Sabi AI shopping assistant">
      <div className="sabi-shopping-heading">
        <div className="sabi-shopping-heading-icon"><Sparkles size={22}/></div>
        <div>
          <span className="sabi-shopping-eyebrow">SHOPPING, MADE CONVERSATIONAL</span>
          <h2>{shopSlug ? "Ask this shop’s AI assistant" : "What are you looking for?"}</h2>
          <p>{shopSlug ? "Ask questions about this merchant’s published products, prices and availability." : "Tell Sabi what you need. It will find products, explain the details and help you compare shops."}</p>
        </div>
        <div className="sabi-shopping-actions"><a className="sabi-shopping-new" href="https://discover.sabibyxtop.com.ng">Browse Discover ↗</a><button type="button" className="sabi-shopping-new" onClick={startNewChat}>New chat</button></div>
      </div>

      <div className="sabi-shopping-panel">
        <div className="sabi-shopping-panel-top">
          <div><span className="sabi-shopping-bot-icon"><Bot size={17}/></span><span><strong>{shopSlug ? "Merchant Shop Assistant" : "Sabi Shopping Assistant"}</strong><small>{shopSlug ? "Product help for this shop" : "AI product guide · Sabi Discover"}</small></span></div>
          <span className="sabi-shopping-status"><i/> Ready to help</span>
        </div>

        {!signedIn ? (
          <div className="sabi-shopping-signin">
            <div className="sabi-shopping-welcome-icon"><MessageCircle size={24}/></div>
            <h3>Meet your personal shopping assistant</h3>
            <p>Ask for recommendations, compare products and get answers based on merchants’ published catalogues. Sign in to start and save your conversations.</p>
            <button type="button" onClick={onSignIn}>Sign in or create a customer account</button>
          </div>
        ) : (
          <>
            <div className="sabi-shopping-messages">
              {loadingHistory && <p className="sabi-shopping-muted">Restoring your recent shopping chat…</p>}
              {!loadingHistory && messages.length === 0 && (
                <div className="sabi-shopping-welcome">
                  <div className="sabi-shopping-welcome-icon"><ShoppingBag size={23}/></div>
                  <h3>{shopSlug ? "Welcome! Ask me about this shop’s products." : "Hi! What can I help you find?"}</h3>
                  <p>{shopSlug ? "I can explain product details, compare items in this shop and check the published prices and stock." : "Describe what you need in your own words. You can include your budget, preferred brand, size or intended use."}</p>
                  <div className="sabi-shopping-suggestions">
                    {(shopSlug ? [
                      "What products do you have?",
                      "Which product would you recommend for everyday use?",
                      "Explain the features of your best-selling products.",
                      "What is currently in stock?",
                    ] : [
                      "I need a laptop for engineering work under ₦500,000.",
                      "Show me affordable shoes for everyday use.",
                      "I need a gift for a child aged 8.",
                      "Compare products from different shops.",
                    ]).map(item => <button type="button" key={item} onClick={() => setDraft(item)}>{item}</button>)}
                  </div>
                </div>
              )}
              {messages.map((item, index) => (
                <div className={`sabi-shopping-message ${item.role}`} key={index}>
                  {item.role === "assistant" && <span className="sabi-shopping-avatar"><Bot size={15}/></span>}
                  <div className="sabi-shopping-message-content">
                    <div className="sabi-shopping-bubble">{item.content}</div>
                    {item.products && item.products.length > 0 && (
                      <div className="sabi-shopping-recommendations">
                        <strong className="sabi-shopping-recommendation-title">Products to consider</strong>
                        {item.products.map(product => {
                          const price = Number(product.product_price || 0);
                          const stock = Number(product.product_stock || 0);
                          const href = product.business_slug
                            ? `https://${product.business_slug}.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`
                            : `https://discover.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`;
                          return (
                            <article className="sabi-shopping-product" key={product.product_id}>
                              {product.product_image_url ? <img src={product.product_image_url} alt={product.product_name} loading="lazy"/> : <span className="sabi-shopping-product-placeholder"><ShoppingBag size={22}/></span>}
                              <div className="sabi-shopping-product-info">
                                <strong>{product.product_name}</strong>
                                <span className="sabi-shopping-product-price">{money(price)}</span>
                                <small><Store size={12}/> {product.business_name}</small>
                                <small className={stock > 0 ? "in-stock" : "out-stock"}>{stock > 0 ? `${stock.toLocaleString("en-NG")} in stock` : "Currently out of stock"}</small>
                                {product.product_description && <p>{product.product_description}</p>}
                                <a href={href} target="_blank" rel="noopener noreferrer">View product <ArrowUpRight size={13}/></a>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {loading && <div className="sabi-shopping-typing"><span/><span/><span/> Sabi is checking the marketplace…</div>}
              <div ref={bottomRef}/>
            </div>
            {error && <div className="sabi-shopping-error" role="alert">{error}</div>}
            <form className="sabi-shopping-composer" onSubmit={sendMessage}>
              <textarea value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Ask Sabi to find or compare a product…" rows={2} maxLength={4000}/>
              <button type="submit" disabled={!draft.trim() || loading} aria-label="Send message"><Send size={18}/></button>
              <small>Prices and stock are checked against published Sabi listings. Confirm final details before paying.</small>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
