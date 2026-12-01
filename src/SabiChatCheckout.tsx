import { useEffect, useState } from "react";
import { CheckCircle2, CreditCard, Minus, Plus, ShoppingBag, Trash2, Truck, X } from "lucide-react";
import { supabase } from "./lib/supabase";
import { getSafeProductImageUrl, saveMarketplaceCart, type SabiMarketplaceCartItem } from "./marketplaceCart";
import "./SabiChatCheckout.css";

const money = (value: number) => "₦" + value.toLocaleString("en-NG", { maximumFractionDigits: 2 });

export default function SabiChatCheckout({
  open,
  items,
  onItemsChange,
  onClose,
}: {
  open: boolean;
  items: SabiMarketplaceCartItem[];
  onItemsChange: (items: SabiMarketplaceCartItem[]) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [quote, setQuote] = useState<any>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const deliveryAddress = [address.trim(), city.trim(), state.trim(), "Nigeria"].filter(Boolean).join(", ");
  const subtotal = items.reduce((sum, item) => sum + Number(item.product_price) * item.quantity, 0);

  useEffect(() => {
    if (!open) return;
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      setEmail(current => current || data.user?.email || "");
      setName(current => current || String(data.user?.user_metadata?.full_name || ""));
      setPhone(current => current || String(data.user?.user_metadata?.phone || ""));
    });
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    if (!open || !items.length || address.trim().length < 5 || city.trim().length < 2 || state.trim().length < 2) {
      setQuote(null);
      setQuoteError("");
      setQuoteLoading(false);
      return;
    }

    setQuote(null);
    setQuoteLoading(true);
    setQuoteError("");
    const timer = window.setTimeout(async () => {
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("order-api", {
          body: {
            action: "quote_marketplace_checkout",
            items: items.map(item => ({ product_id: item.product_id, quantity: item.quantity })),
            delivery_address: deliveryAddress
          }
        });
        if (cancelled) return;
        if (invokeError || !data?.success || !data?.quote_id) {
          setQuote(null);
          setQuoteError(data?.error || invokeError?.message || "We could not calculate delivery and checkout fees.");
        } else {
          setQuote(data);
        }
      } catch (quoteFailure) {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(quoteFailure instanceof Error ? quoteFailure.message : "Delivery calculation failed. Please try again.");
        }
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, 650);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, items, address, city, state]);

  function updateQuantity(productId: string, quantity: number) {
    const next = items.map(item => item.product_id === productId
      ? { ...item, quantity: Math.min(item.product_stock, Math.max(1, quantity)) }
      : item);
    onItemsChange(next);
    saveMarketplaceCart(next);
  }

  function removeItem(productId: string) {
    const next = items.filter(item => item.product_id !== productId);
    onItemsChange(next);
    saveMarketplaceCart(next);
  }

  async function checkout(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!items.length || !quote?.quote_id || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("order-api", {
        body: {
          action: "create_marketplace_checkout",
          items: items.map(item => ({ product_id: item.product_id, quantity: item.quantity })),
          customer_name: name.trim(),
          customer_phone: phone.trim(),
          customer_email: email.trim().toLowerCase(),
          delivery_address: deliveryAddress,
          notes: notes.trim() || null,
          delivery_quote_id: quote.quote_id
        }
      });
      if (invokeError || !data?.success || !data?.authorization_url) {
        setError(data?.message || data?.error || invokeError?.message || "We could not start secure payment. Please try again.");
        return;
      }
      window.location.assign(data.authorization_url);
    } catch (checkoutFailure) {
      setError(checkoutFailure instanceof Error ? checkoutFailure.message : "Secure checkout could not be started. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="sabi-chat-checkout-backdrop" role="presentation">
      <section className="sabi-chat-checkout" role="dialog" aria-modal="true" aria-labelledby="sabi-chat-checkout-title">
        <header>
          <div><span>SECURE MARKETPLACE CHECKOUT</span><h2 id="sabi-chat-checkout-title">Complete your order</h2><p>Review your items and delivery total before payment.</p></div>
          <button type="button" onClick={onClose} aria-label="Close checkout"><X size={20}/></button>
        </header>
        <div className="sabi-chat-checkout-body">
          {items.length ? (
            <>
              <div className="sabi-chat-checkout-items">
                {items.map(item => (
                  <div className="sabi-chat-checkout-item" key={item.product_id}>
                    {getSafeProductImageUrl(item.product_image_url) ? <div className="sabi-chat-checkout-image"><img src={getSafeProductImageUrl(item.product_image_url)!} alt={item.product_name} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; event.currentTarget.parentElement?.classList.add("image-unavailable"); }}/><span><ShoppingBag size={18}/></span></div> : <span className="sabi-chat-checkout-image-placeholder"><ShoppingBag size={18}/></span>}
                    <div className="sabi-chat-checkout-item-info">
                      <strong>{item.product_name}</strong><small>{item.business_name} · {money(item.product_price)}</small>
                      <div className="sabi-chat-checkout-qty">
                        <button type="button" onClick={() => updateQuantity(item.product_id,item.quantity-1)} disabled={item.quantity<=1}><Minus size={12}/></button>
                        <b>{item.quantity}</b>
                        <button type="button" onClick={() => updateQuantity(item.product_id,item.quantity+1)} disabled={item.quantity>=item.product_stock}><Plus size={12}/></button>
                        <button type="button" className="remove" onClick={() => removeItem(item.product_id)}><Trash2 size={13}/> Remove</button>
                      </div>
                    </div>
                    <strong>{money(item.product_price*item.quantity)}</strong>
                  </div>
                ))}
              </div>
              <form className="sabi-chat-checkout-form" onSubmit={checkout}>
                <h3>Delivery details</h3>
                <div className="sabi-chat-checkout-fields">
                  <label>Full name<input value={name} onChange={e=>setName(e.target.value)} autoComplete="name" required placeholder="Your full name"/></label>
                  <label>Phone number<input value={phone} onChange={e=>setPhone(e.target.value)} autoComplete="tel" required placeholder="080..."/></label>
                  <label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required placeholder="you@example.com"/></label>
                  <label>State<input value={state} onChange={e=>setState(e.target.value)} required placeholder="e.g. Edo"/></label>
                  <label>City / town<input value={city} onChange={e=>setCity(e.target.value)} required placeholder="e.g. Benin City"/></label>
                  <label className="wide">Street address<input value={address} onChange={e=>setAddress(e.target.value)} required placeholder="House number, street, area"/></label>
                  <label className="wide">Delivery instructions (optional)<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} placeholder="Landmark or delivery instructions"/></label>
                </div>
                <div className="sabi-chat-checkout-summary">
                  <div><span>Items subtotal</span><strong>{money(quote ? Number(quote.item_subtotal) : subtotal)}</strong></div>
                  <div><span>Delivery</span><strong>{quote ? money(Number(quote.delivery_total)) : quoteLoading ? "Calculating…" : "Enter address"}</strong></div>
                  {quote?.sellers?.map((seller:any)=><div key={seller.tenant_id}><span>{seller.delivery_label || (seller.merchant_name + " delivery")}{seller.distance_km != null ? " · " + seller.distance_km + " km" : ""}</span><strong>{money(Number(seller.delivery_fee))}</strong></div>)}
                  {quote && <div><span>Sabi marketplace fees</span><strong>{money(Number(quote.marketplace_fee_total))}</strong></div>}
                  {quote && <div><span>Payment processing</span><strong>{money(Number(quote.paystack_processing_fee))}</strong></div>}
                  <div className="total"><span>Total payable</span><strong>{quote ? money(Number(quote.expected_amount)) : "—"}</strong></div>
                </div>
                <p className="sabi-chat-checkout-note"><Truck size={15}/> Delivery is calculated separately for each seller. Each merchant handles dispatch and delivery.</p>
                {quoteLoading && <p className="sabi-chat-checkout-status">Calculating delivery and fees…</p>}
                {quoteError && <p className="sabi-chat-checkout-error" role="alert">{quoteError}</p>}
                {error && <p className="sabi-chat-checkout-error" role="alert">{error}</p>}
                <button className="sabi-chat-checkout-pay" type="submit" disabled={busy || quoteLoading || !quote?.quote_id}><CreditCard size={17}/>{busy ? "Preparing secure payment…" : "Continue to secure payment"}</button>
                <p className="sabi-chat-checkout-secure"><CheckCircle2 size={14}/> Secure Paystack payment · Online payment</p>
              </form>
            </>
          ) : <div className="sabi-chat-checkout-empty">Your cart is empty. Close checkout and continue shopping.</div>}
        </div>
      </section>
    </div>
  );
}
