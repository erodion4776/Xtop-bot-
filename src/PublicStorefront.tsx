import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Search, Share2, ShoppingBag, ShoppingCart, Store, Star, Zap, MessageCircle, Heart, ChevronRight, Bot } from "lucide-react";
import { supabase } from "./lib/supabase";
import { addToMarketplaceCart, getMarketplaceCart } from "./marketplaceCart";

type StorefrontRow = {
  store_id: string;
  business_name: string;
  business_slug: string;
  business_logo: string | null;
  brand_color: string | null;
  industry: string | null;
  welcome_greeting: string | null;
  contact_phone: string | null;
  business_whatsapp: string | null;
  product_id: string | null;
  product_name: string | null;
  product_description: string | null;
  product_category: string | null;
  product_price: number | string | null;
  product_stock: number | null;
  product_image_url: string | null;
  seller_rating: number | string | null;
  seller_review_count: number | null;
  sold_quantity: number | null;
  product_updated_at: string | null;
};

type StorefrontProduct = {
  product_id: string;
  product_name: string;
  product_description: string | null;
  product_category: string | null;
  product_price: number;
  product_stock: number;
  product_image_url: string | null;
  seller_rating: number;
  seller_review_count: number;
  sold_quantity: number;
};

const LOGO_URL = "https://i.ibb.co/N2b6rJnY/Untitled-design-20261030-044935-0000.png";
const money = (value: number) => `₦${value.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

export default function PublicStorefront() {
  const hostname = window.location.hostname.toLowerCase();
  const hostSlug = hostname.endsWith(".sabibyxtop.com.ng") && hostname.split(".").length === 3
    ? hostname.slice(0, -".sabibyxtop.com.ng".length)
    : "";
  const reservedStoreSubdomains = new Set(["www", "app", "discover", "admin", "connect", "engr", "r", "mail", "api", "status", "help", "support", "auth", "assets"]);
  const slug = !reservedStoreSubdomains.has(hostSlug) && hostSlug ? hostSlug : (new URLSearchParams(window.location.search).get("store") || "");
  const [store, setStore] = useState<StorefrontRow | null>(null);
  const [websitePage, setWebsitePage] = useState<any>(null);
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [shareMessage, setShareMessage] = useState("");
  const [cartMessage, setCartMessage] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [category, setCategory] = useState("All");
  const [sortBy, setSortBy] = useState("featured");
  const [following, setFollowing] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    try { setFollowing(localStorage.getItem(`sabi-follow-${slug}`) === "1"); } catch {}
  }, [slug]);

  useEffect(() => {
    const updateCartCount = () => setCartCount(getMarketplaceCart().reduce((sum, item) => sum + Number(item.quantity || 0), 0));
    updateCartCount();
    window.addEventListener("sabi-cart-updated", updateCartCount);
    window.addEventListener("storage", updateCartCount);
    return () => { window.removeEventListener("sabi-cart-updated", updateCartCount); window.removeEventListener("storage", updateCartCount); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadStorefront() {
      if (!slug.trim()) {
        setError("No store was specified.");
        setLoading(false);
        return;
      }
      const { data, error: lookupError } = await supabase.rpc("sabi_get_public_storefront_v3", { p_slug: slug });
      if (cancelled) return;
      if (lookupError) {
        setError("We could not load this store right now. Please try again.");
        setLoading(false);
        return;
      }
      const rows = (data || []) as StorefrontRow[];
      if (!rows.length) {
        setError("This store is not published or is currently unavailable.");
        setLoading(false);
        return;
      }
      const first = rows[0];
      setStore(first);
      const { data: generatedPage } = await supabase.rpc("sabi_get_public_merchant_website_page", { p_slug: slug });
      if (!cancelled) setWebsitePage(generatedPage || null);
      setProducts(rows.filter(row => row.product_id && row.product_name).map(row => ({
        product_id: row.product_id as string,
        product_name: row.product_name as string,
        product_description: row.product_description,
        product_category: row.product_category,
        product_price: Number(row.product_price || 0),
        product_stock: Number(row.product_stock || 0),
        product_image_url: row.product_image_url,
        seller_rating: Number(row.seller_rating || 0),
        seller_review_count: Number(row.seller_review_count || 0),
        sold_quantity: Number(row.sold_quantity || 0)
      })));
      setLoading(false);
    }
    loadStorefront();
    return () => { cancelled = true; };
  }, [slug]);

  const categories = useMemo(() => ["All", ...Array.from(new Set(products.map(product => product.product_category?.trim()).filter((value): value is string => Boolean(value))))], [products]);
  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = products.filter(product => {
      const matchesSearch = !term || [product.product_name, product.product_description || "", product.product_category || ""].some(value => value.toLowerCase().includes(term));
      return matchesSearch && (category === "All" || product.product_category?.trim() === category);
    });
    if (sortBy === "price-low") return [...filtered].sort((a,b) => a.product_price-b.product_price);
    if (sortBy === "price-high") return [...filtered].sort((a,b) => b.product_price-a.product_price);
    if (sortBy === "name") return [...filtered].sort((a,b) => a.product_name.localeCompare(b.product_name));
    if (sortBy === "popular") return [...filtered].sort((a,b) => b.sold_quantity-a.sold_quantity);
    return filtered;
  }, [products, search, category, sortBy]);

  useEffect(() => {
    if (!store) return;
    const storeUrl = `https://${store.business_slug}.sabibyxtop.com.ng/`;
    const industryText = (store.industry || "").replace(/\\s+/g, " ").trim();
    const productNames = products.slice(0, 5).map(product => product.product_name).filter(Boolean);
    const catalogueText = productNames.length
      ? `Featured products include ${productNames.join(", ")}.`
      : `Welcome to ${store.business_name}. Browse our products and contact our business directly.`;
    const description = [
      `Shop ${store.business_name}`,
      industryText ? `(${industryText})` : "",
      `on this business website. Browse ${products.length} available ${products.length === 1 ? "product" : "products"}.`,
      catalogueText
    ].filter(Boolean).join(" ").slice(0, 300);
    const title = `${store.business_name} Store | Shop ${industryText || "products"} online`;
    document.title = title;
    const setMeta = (selector: string, attribute: string, value: string) => {
      let element = document.head.querySelector(selector) as HTMLMetaElement | null;
      if (!element) {
        element = document.createElement("meta");
        if (selector.startsWith("meta[property=")) element.setAttribute("property", attribute);
        else element.setAttribute("name", attribute);
        document.head.appendChild(element);
      }
      element.setAttribute("content", value);
    };
    setMeta('meta[name="description"]', "description", description);
    setMeta('meta[property="og:type"]', "og:type", "website");
    setMeta('meta[property="og:title"]', "og:title", title);
    setMeta('meta[property="og:description"]', "og:description", description);
    setMeta('meta[property="og:url"]', "og:url", storeUrl);
    setMeta('meta[property="og:site_name"]', "og:site_name", store.business_name);
    setMeta('meta[property="og:image"]', "og:image", store.business_logo || LOGO_URL);
    setMeta('meta[property="og:image:alt"]', "og:image:alt", `${store.business_name} store website`);
    setMeta('meta[name="twitter:card"]', "twitter:card", "summary_large_image");
    setMeta('meta[name="twitter:title"]', "twitter:title", title);
    setMeta('meta[name="twitter:description"]', "twitter:description", description);
    setMeta('meta[name="twitter:image"]', "twitter:image", store.business_logo || LOGO_URL);
    let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = storeUrl;
    document.getElementById("sabi-store-jsonld")?.remove();
    const schema = document.createElement("script");
    schema.id = "sabi-store-jsonld";
    schema.type = "application/ld+json";
    schema.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Store",
      name: store.business_name,
      url: storeUrl,
      image: store.business_logo || LOGO_URL,
      description,
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: `${store.business_name} products`,
        itemListElement: products.map((product, index) => ({
          "@type": "ListItem",
          position: index + 1,
          item: {
            "@type": "Product",
            name: product.product_name,
            description: product.product_description || undefined,
            category: product.product_category || undefined,
            url: `https://${store.business_slug}.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`,
            image: product.product_image_url || undefined,
            brand: { "@type": "Brand", name: store.business_name },
            offers: {
              "@type": "Offer",
              url: `https://${store.business_slug}.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`,
              priceCurrency: "NGN",
              price: product.product_price.toFixed(2),
              availability: product.product_stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
              seller: { "@type": "Organization", name: store.business_name }
            }
          }
        }))
      }
    });
    document.head.appendChild(schema);
    return () => document.getElementById("sabi-store-jsonld")?.remove();
  }, [store, products]);

  function toggleFollow() {
    const next = !following;
    setFollowing(next);
    try { localStorage.setItem(`sabi-follow-${slug}`, next ? "1" : "0"); } catch {}
  }

  function toggleFavorite(productId: string) {
    setFavorites(current => current.includes(productId) ? current.filter(id => id !== productId) : [...current, productId]);
  }

  async function shareStore() {
    if (!store) return;
    const url = `https://${store.business_slug}.sabibyxtop.com.ng/share/store/${encodeURIComponent(store.business_slug)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: store.business_name, text: `Shop ${store.business_name} online.`, url });
        setShareMessage("Store shared.");
      } else {
        await navigator.clipboard.writeText(url);
        setShareMessage("Store link copied. Share it with your customers.");
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setShareMessage("Copy the store link from your browser address bar to share it.");
    }
  }

  if (loading) return <main style={styles.center}><div style={styles.spinner} /><p>Loading store...</p></main>;
  if (error || !store) return <main style={styles.center}><Store size={42} color="#94a3b8" /><h2>Store unavailable</h2><p>{error || "We could not find this store."}</p><a href="/" style={styles.back}><ArrowLeft size={17}/> Back to shop</a></main>;

  const brandColor = websitePage?.theme?.primary || store.brand_color || "#176b4b";
  const rating = Number(store.seller_rating || 0);
  const reviewCount = Number(store.seller_review_count || 0);
  const whatsappValue = store.business_whatsapp || "";
  const whatsappDigits = whatsappValue.replace(/\D/g, "");
  const normalizedWhatsapp = whatsappDigits.startsWith("0") ? `234${whatsappDigits.slice(1)}` : whatsappDigits.startsWith("234") ? whatsappDigits : whatsappDigits.length === 10 ? `234${whatsappDigits}` : whatsappDigits;
  const whatsappMessage = `Hello ${store.business_name}, I found your business website. I would like to ask about your products and place an order.`;
  const whatsappLink = normalizedWhatsapp.length >= 12 && normalizedWhatsapp.length <= 15 ? `https://wa.me/${normalizedWhatsapp}?text=${encodeURIComponent(whatsappMessage)}` : "";
  const shopAssistantLink = `https://ai.sabibyxtop.com.ng/?shop=${encodeURIComponent(store.business_slug)}`;

  return (
    <main style={styles.page}>
      <style>{`
        @media (min-width: 760px) {
          .sabi-store-layout { padding-left:24px!important; padding-right:24px!important; }
          .sabi-store-grid { grid-template-columns:repeat(4,minmax(0,1fr))!important; gap:18px!important; }
          .sabi-store-tools { grid-template-columns:minmax(240px,1fr) 180px 180px!important; width:auto!important; min-width:min(620px,100%)!important; }
          .sabi-store-search { grid-column:auto!important; }
          .sabi-store-hero { padding:30px 34px!important; }
          .sabi-store-hero-main { display:flex!important; align-items:center!important; justify-content:space-between!important; gap:24px!important; }
          .sabi-store-feature-grid { grid-template-columns:repeat(4,minmax(0,1fr))!important; }
          .sabi-store-action-buttons { grid-template-columns:repeat(3,minmax(0,1fr))!important; }
          .sabi-store-chat { grid-column:auto!important; }

        }
        @media (max-width: 520px) {
          .sabi-store-layout { padding-left:12px!important; padding-right:12px!important; }
          .sabi-store-header { height:62px!important; }
          .sabi-store-back { display:none!important; }
          .sabi-store-hero { border-radius:13px!important; margin-top:8px!important; }
          .sabi-store-hero h1 { font-size:22px!important; line-height:1.2!important; }
          .sabi-store-section-title { font-size:19px!important; }
          .sabi-store-card-title { font-size:13px!important; }
          .sabi-store-action-buttons { grid-template-columns:repeat(2,minmax(0,1fr))!important; }
          .sabi-store-chat { grid-column:1 / -1!important; }
        }
        .sabi-premium-hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,.9fr);gap:24px;align-items:center;min-height:390px;padding:clamp(22px,4vw,54px)}
        .sabi-premium-copy{max-width:650px}.sabi-premium-kicker{display:inline-flex;color:#b6f2d1;font-size:11px;font-weight:850;letter-spacing:2px;text-transform:uppercase}
        .sabi-premium-copy h1{font-size:clamp(34px,5vw,62px);line-height:1.04;letter-spacing:-2px;margin:16px 0;color:#fff;max-width:680px}
        .sabi-premium-copy p{font-size:clamp(15px,1.5vw,18px);line-height:1.75;color:#d5e9df;max-width:560px;margin:0}
        .sabi-premium-hero-actions{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-top:25px}.sabi-premium-hero-actions a{display:inline-flex;align-items:center;gap:8px;padding:13px 18px;border-radius:9px;color:#fff;text-decoration:none;font-weight:800;font-size:13px}.sabi-premium-hero-actions span{font-size:12px;color:#d5e9df}
        .sabi-premium-assurance{display:flex;gap:18px;flex-wrap:wrap;margin-top:27px;color:#c4dfd0;font-size:12px}.sabi-premium-assurance span{display:flex;align-items:center;gap:7px}
        .sabi-premium-art{position:relative;min-height:300px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:12px;align-items:center}
        .sabi-premium-product{position:relative;display:flex;flex-direction:column;justify-content:space-between;min-width:0;height:100%;min-height:135px;padding:12px;border:1px solid rgba(255,255,255,.23);border-radius:15px;background:rgba(255,255,255,.96);color:#183329;text-decoration:none;box-shadow:0 16px 38px rgba(0,0,0,.18);overflow:hidden}
        .sabi-premium-product img{width:100%;height:112px;object-fit:contain}.sabi-premium-product span{display:flex;flex-direction:column;gap:5px}.sabi-premium-product b{font-size:11px;line-height:1.35}.sabi-premium-product strong{font-size:13px;color:#176b4b}
        .sabi-premium-product-1{grid-row:1/3;min-height:280px}.sabi-premium-product-1 img{height:210px}.sabi-premium-product-2{transform:translateY(9px)}.sabi-premium-product-3{transform:translateY(-9px)}
        .sabi-premium-storebar{display:flex;align-items:center;justify-content:space-between;gap:14px;border-top:1px solid rgba(255,255,255,.18);padding-top:16px;margin-top:4px}
        .sabi-premium-storeidentity,.sabi-premium-storeactions,.sabi-premium-storeactions button,.sabi-premium-storeactions a{display:flex;align-items:center;gap:8px}.sabi-premium-storeidentity{color:#fff;font-size:13px}.sabi-premium-storeidentity img,.sabi-premium-storeidentity>span{width:34px;height:34px;object-fit:contain;border-radius:8px;background:#fff;display:grid;place-items:center;color:#fff}
        .sabi-premium-storeactions{flex-wrap:wrap}.sabi-premium-storeactions button,.sabi-premium-storeactions a{border:1px solid rgba(255,255,255,.32);background:rgba(255,255,255,.1);color:#fff;border-radius:8px;padding:9px 11px;font-size:11px;font-weight:750;text-decoration:none;cursor:pointer}
        .sabi-editorial-sections{max-width:1180px;margin:0 auto 28px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
        .sabi-editorial-card{display:flex;gap:16px;padding:24px;border:1px solid #e5ece7;border-radius:16px;background:#fff;box-shadow:0 8px 24px rgba(18,48,34,.035)}
        .sabi-editorial-cta{background:#102f25;color:#fff;border-color:#102f25}.sabi-editorial-mark{width:42px;height:42px;flex:0 0 42px;border-radius:12px;background:#e8f5ec;color:#176b4b;display:grid;place-items:center}
        .sabi-editorial-cta .sabi-editorial-mark{background:rgba(255,255,255,.12);color:#c4f0d4}.sabi-editorial-content>span{font-size:10px;letter-spacing:1.5px;font-weight:850;color:#39805d}.sabi-editorial-cta .sabi-editorial-content>span{color:#b6f2d1}
        .sabi-editorial-content h2{font-size:clamp(19px,2vw,25px);letter-spacing:-.5px;margin:7px 0 9px;color:#183329}.sabi-editorial-cta h2{color:#fff}.sabi-editorial-content p{font-size:13px;line-height:1.8;color:#63756b;margin:0}.sabi-editorial-cta p{color:#d2e6db}
        .sabi-editorial-content ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;padding:0;margin:15px 0 0;list-style:none}.sabi-editorial-content li{font-size:12px;color:#43584b}.sabi-editorial-content li:before{content:"✓";color:#16834e;font-weight:900;margin-right:8px}
        .sabi-editorial-content a{display:inline-flex;align-items:center;gap:6px;margin-top:16px;background:#fff;color:#176b4b;padding:10px 13px;border-radius:8px;text-decoration:none;font-weight:800;font-size:12px}
        @media(max-width:700px){.sabi-premium-hero{grid-template-columns:1fr;gap:18px;padding:22px 17px}.sabi-premium-copy h1{font-size:36px;letter-spacing:-1.3px}.sabi-premium-art{min-height:235px;gap:8px}.sabi-premium-product{min-height:110px;padding:9px}.sabi-premium-product img{height:80px}.sabi-premium-product-1{min-height:235px}.sabi-premium-product-1 img{height:165px}.sabi-premium-storebar{align-items:flex-start;flex-direction:column}.sabi-premium-storeactions{width:100%}.sabi-premium-storeactions button,.sabi-premium-storeactions a{flex:1;justify-content:center}.sabi-editorial-sections{grid-template-columns:1fr;gap:10px}.sabi-editorial-card{padding:18px;gap:12px}.sabi-editorial-content ul{grid-template-columns:1fr}}
        .sabi-store-category-nav { scrollbar-width:none; -ms-overflow-style:none; scroll-behavior:smooth; }
        .sabi-store-category-nav::-webkit-scrollbar { display:none; width:0; height:0; }
        .sabi-store-feature-title { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; white-space:normal; line-height:1.3; }
        .sabi-store-card-title { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; white-space:normal; line-height:1.35; min-height:2.7em; }
      `}</style>
      <header className="sabi-store-header sabi-store-layout" style={styles.header}>
        <a href="/" style={styles.brand}>{store.business_logo ? <img src={store.business_logo} alt={store.business_name} style={styles.brandImg}/> : <span style={{ ...styles.storeLogoPlaceholder, width: 42, height: 42, minWidth: 42, minHeight: 42, maxWidth: 42, maxHeight: 42, flex: "0 0 42px", borderRadius: 10, background: brandColor }}><Store size={20} color="#fff"/></span>}<span><strong>{store.business_name}</strong><small>OFFICIAL WEBSITE</small></span></a>
        <div style={styles.headerRight}>
          <a href="/" className="sabi-store-back" style={styles.back}><ArrowLeft size={15}/> Back to shop</a>
          <a href="/?cart=1" aria-label={`Open cart, ${cartCount} items`} style={styles.cartLink}><ShoppingCart size={19}/><span>Cart</span>{cartCount > 0 && <b style={styles.cartBadge}>{cartCount > 99 ? "99+" : cartCount}</b>}</a>
        </div>
      </header>

      <section className="sabi-store-hero sabi-store-layout" style={{...styles.storeHero,background:"linear-gradient(115deg,#071d18 0%,#123d30 55%,#1b6045 100%)",borderTop:0}}>
        <div className="sabi-premium-hero">
          <div className="sabi-premium-copy">
            <span className="sabi-premium-kicker">{websitePage?.hero?.eyebrow || "THE OFFICIAL STORE"}</span>
            <h1>{websitePage?.hero?.title || store.business_name}</h1>
            <p>{websitePage?.hero?.subtitle || store.welcome_greeting || "Discover products selected for everyday living."}</p>
            <div className="sabi-premium-hero-actions">
              <a href="#store-products" style={{background:brandColor}}>{websitePage?.hero?.button_text || "Explore collection"} <ChevronRight size={17}/></a>
              <span>{products.length} products available</span>
            </div>
            <div className="sabi-premium-assurance"><span><ShoppingBag size={15}/> Easy online shopping</span><span><Bot size={15}/> AI shopping help</span></div>
          </div>
          <div className="sabi-premium-art" aria-label="Featured products">
            {products.slice(0,3).map((product,index)=><a key={product.product_id} className={`sabi-premium-product sabi-premium-product-${index+1}`} href={`/?product=${encodeURIComponent(product.product_id)}`}>
              {product.product_image_url?<img src={product.product_image_url} alt={product.product_name}/>:<ShoppingBag size={34}/>}
              <span><b>{product.product_name}</b><strong>{money(product.product_price)}</strong></span>
            </a>)}
          </div>
        </div>
        <div className="sabi-premium-storebar">
          <div className="sabi-premium-storeidentity">{store.business_logo?<img src={store.business_logo} alt=""/>:<span style={{background:brandColor}}><Store size={18}/></span>}<b>{store.business_name}</b></div>
          <div className="sabi-premium-storeactions"><button onClick={toggleFollow}><Heart size={15} fill={following?"currentColor":"none"}/>{following?"Following":"Follow"}</button><button onClick={shareStore}><Share2 size={15}/>Share</button><a href={shopAssistantLink}><Bot size={15}/>Ask AI</a>{whatsappLink&&<a href={whatsappLink} target="_blank" rel="noopener noreferrer"><MessageCircle size={15}/>WhatsApp</a>}</div>
        </div>
        {shareMessage && <p role="status" style={styles.status}>{shareMessage}</p>}
      </section>

      {Array.isArray(websitePage?.sections) && websitePage.sections.length > 0 && <section className="sabi-store-layout sabi-editorial-sections">{websitePage.sections.filter((section:any)=>section.title||section.body).map((section:any,index:number)=><article key={index} className={`sabi-editorial-card sabi-editorial-${section.type}`}><div className="sabi-editorial-mark">{section.type==="cta"?<Zap size={19}/>:section.type==="services"?<ShoppingBag size={19}/>:<Star size={19}/>}</div><div className="sabi-editorial-content"><span>{section.type==="about"?"OUR STORY":section.type==="features"?"THE DIFFERENCE":section.type==="services"?"WHAT YOU'LL FIND":section.type==="testimonials"?"CUSTOMER VOICES":"SHOP WITH CONFIDENCE"}</span><h2>{section.title}</h2><p>{section.body}</p>{Array.isArray(section.items)&&section.items.length>0&&<ul>{section.items.map((item:string,i:number)=><li key={i}>{item}</li>)}</ul>}{section.type==="cta"&&<a href="#store-products">{section.button_text||"Explore the store"} <ChevronRight size={16}/></a>}</div></article>)}</section>}

      <nav className="sabi-store-layout sabi-store-category-nav" aria-label="Store categories" style={styles.categoryNav}>
        {categories.map(item => <button key={item} onClick={() => {setCategory(item); document.getElementById("store-products")?.scrollIntoView({behavior:"smooth",block:"start"});}} style={{...styles.categoryChip, ...(category === item ? styles.categoryChipActive : {})}}>{item === "All" ? "All products" : item}</button>)}
      </nav>

      {products.length >= 4 && <section className="sabi-store-layout" style={styles.featuredSection}>
        <div style={styles.sectionHeading}><div><span style={styles.eyebrowDark}>SHOP THE COLLECTION</span><h2 className="sabi-store-section-title" style={styles.featureTitle}>Popular in this store</h2></div><button onClick={() => {setSortBy("popular");document.getElementById("store-products")?.scrollIntoView({behavior:"smooth"});}} style={styles.textAction}>View all <ChevronRight size={16}/></button></div>
        <div className="sabi-store-feature-grid" style={styles.featureGrid}>
          {[...products].sort((a,b)=>b.sold_quantity-a.sold_quantity).slice(0,4).map(product => <a key={product.product_id} href={`https://${store.business_slug}.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`} style={styles.featureCard}><div className="sabi-store-feature-image" style={styles.featureImage}>{product.product_image_url ? <img src={product.product_image_url} alt={product.product_name} loading="lazy" style={styles.featureImageElement}/> : <ShoppingBag size={26}/>}</div><div style={styles.featureInfo}><strong className="sabi-store-feature-title" style={styles.featureProductName}>{product.product_name}</strong><b style={styles.featurePrice}>{money(product.product_price)}</b></div></a>)}
        </div>
      </section>}

      <section id="store-products" className="sabi-store-layout" style={styles.catalogue}>
        <div style={styles.catalogueHeading}>
          <div style={styles.catalogueIntro}>
            <span style={styles.catalogueEyebrow}>EXPLORE THE CATALOG</span>
            <div style={styles.catalogueTitleRow}>
              <h2 className="sabi-store-section-title" style={styles.catalogueTitle}>Shop {store.business_name}</h2>
              <span style={styles.productCountPill}>{products.length} {products.length === 1 ? "item" : "items"}</span>
            </div>
            <p style={styles.catalogueSubtitle}>Handpicked essentials at great prices—search or filter by category to find what you need.</p>
          </div>
          <div className="sabi-store-tools" style={styles.catalogueTools}>
            <label className="sabi-store-search" style={styles.search}><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search this store" style={styles.searchInput}/></label>
            <select aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)} style={styles.filterSelect}>{categories.map(item => <option key={item} value={item}>{item === "All" ? "All categories" : item}</option>)}</select>
            <select aria-label="Sort products" value={sortBy} onChange={event => setSortBy(event.target.value)} style={styles.filterSelect}><option value="featured">Featured</option><option value="popular">Best sellers</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A–Z</option></select>
          </div>
        </div>
        {visibleProducts.length > 0 ? <div className="sabi-store-grid" style={styles.grid}>
          {visibleProducts.map(product => <article key={product.product_id} style={styles.productCard}>
            <a href={`https://${store.business_slug}.sabibyxtop.com.ng/?product=${encodeURIComponent(product.product_id)}`} style={styles.productLink}>
              <div style={styles.productImage}>
                {product.product_image_url ? <img src={product.product_image_url} alt={product.product_name} loading="lazy" style={styles.productImageElement}/> : <ShoppingBag size={35} color="#94a3b8"/>}
                {product.sold_quantity > 0 && <span style={styles.bestSeller}><Zap size={11}/> BEST SELLER</span>}
              </div>
              <div style={styles.productInfo}>
                {product.product_category && <small style={styles.category}>{product.product_category}</small>}
                <h3 className="sabi-store-card-title">{product.product_name}</h3>
                <strong style={{...styles.price,color:brandColor}}>{money(product.product_price)}</strong>
                <small style={styles.productRating}>{product.product_stock > 0 ? `${product.product_stock} in stock` : "Out of stock"}</small>
              </div>
            </a>
            <button aria-label={favorites.includes(product.product_id) ? "Remove from wishlist" : "Add to wishlist"} onClick={() => toggleFavorite(product.product_id)} style={styles.favoriteButton}><Heart size={17} fill={favorites.includes(product.product_id) ? "#dc2626" : "none"} color={favorites.includes(product.product_id) ? "#dc2626" : "#334155"}/></button>
            <button style={{...styles.addButton,background:brandColor}} disabled={product.product_stock < 1} onClick={() => { addToMarketplaceCart({ product_id: product.product_id, product_name: product.product_name, product_price: product.product_price, product_image_url: product.product_image_url, business_name: store.business_name, business_slug: store.business_slug, product_stock: product.product_stock }, 1); setCartMessage(`${product.product_name} added to your cart.`); }}><ShoppingBag size={15}/> Add to cart</button>
          </article>)}
        </div> : <div style={styles.empty}><ShoppingBag size={32}/><h3>{products.length ? "No matching products" : "This store is getting ready"}</h3><p>{products.length ? "Try another product name or category." : "This merchant has not published any available products yet. Check back soon."}</p></div>}
        {cartMessage && <p role="status" style={styles.status}>{cartMessage} <a href="/?cart=1">View cart</a></p>}
      </section>

      <footer style={styles.footer}>Store powered by <strong>Sabi by XTOP</strong></footer>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page:{minHeight:"100vh",width:"100vw",maxWidth:"none",position:"relative",left:"50%",marginLeft:"-50vw",boxSizing:"border-box",overflowX:"hidden",background:"#f5f7f6",color:"#14231b",fontFamily:"Inter,system-ui,sans-serif",padding:"0 16px 40px"},
  center:{minHeight:"100vh",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:12,color:"#64748b",fontFamily:"system-ui,sans-serif",padding:24,textAlign:"center"},
  spinner:{width:30,height:30,border:"3px solid #dce8df",borderTopColor:"#176b4b",borderRadius:"50%",animation:"sabi-store-spin 1s linear infinite"},
  header:{width:"100%",maxWidth:1180,boxSizing:"border-box",margin:"0 auto",height:74,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,position:"sticky",top:0,zIndex:20,background:"#f5f7f6"},
  headerRight:{display:"flex",alignItems:"center",gap:12},
  cartLink:{position:"relative",display:"inline-flex",alignItems:"center",gap:6,padding:"9px 11px",border:"1px solid #dce7df",borderRadius:9,color:"#176b4b",fontWeight:750,fontSize:13,textDecoration:"none",whiteSpace:"nowrap"},
  cartBadge:{position:"absolute",top:-7,right:-7,minWidth:18,height:18,padding:"0 4px",borderRadius:99,background:"#dc2626",color:"#fff",fontSize:10,display:"grid",placeItems:"center"},
  brand:{display:"flex",alignItems:"center",gap:9,textDecoration:"none",color:"#14231b"},
  brandImg:{width:42,height:42,objectFit:"contain"},
  back:{display:"inline-flex",alignItems:"center",gap:7,color:"#176b4b",fontWeight:700,textDecoration:"none",fontSize:13},
  storeHero:{position:"relative",isolation:"isolate",zIndex:0,width:"100%",maxWidth:1180,boxSizing:"border-box",margin:"14px auto 30px",background:"#0D3B26",color:"#fff",borderRadius:18,padding:"clamp(18px,3vw,26px)",overflow:"hidden",contain:"layout paint",boxShadow:"0 8px 28px rgba(20,35,27,.08)"},
  storeIdentity:{position:"relative",zIndex:1,display:"flex",alignItems:"center",gap:18,minWidth:0},
  storeLogoFrame:{position:"relative",zIndex:2,width:76,height:76,minWidth:76,minHeight:76,maxWidth:76,maxHeight:76,flex:"0 0 76px",display:"block",overflow:"hidden",borderRadius:15,background:"#fff",isolation:"isolate",contain:"strict"},
  storeLogo:{position:"absolute",inset:0,display:"block",width:76,height:76,minWidth:76,minHeight:76,maxWidth:76,maxHeight:76,objectFit:"contain",objectPosition:"center",borderRadius:15},
  storeLogoPlaceholder:{position:"relative",zIndex:2,width:76,height:76,minWidth:76,minHeight:76,maxWidth:76,maxHeight:76,flex:"0 0 76px",borderRadius:15,display:"grid",placeItems:"center",overflow:"hidden"},
  eyebrow:{fontSize:10,letterSpacing:1.3,fontWeight:800,color:"#c6e6d2"},
  industry:{margin:"5px 0",color:"#e0eee5",fontSize:13},
  rating:{display:"flex",alignItems:"center",gap:5,color:"#e0eee5",fontSize:12,marginTop:8},
  storeActions:{position:"relative",zIndex:1,width:"100%",maxWidth:"100%",boxSizing:"border-box",marginTop:18,paddingTop:16,borderTop:"1px solid rgba(255,255,255,.2)",color:"#e0eee5",fontSize:13},
  actionButtons:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",alignItems:"stretch",gap:9,width:"100%",maxWidth:"100%",minWidth:0,boxSizing:"border-box"},
  chatButton:{display:"flex",width:"100%",maxWidth:"100%",minWidth:0,boxSizing:"border-box",gridColumn:"1 / -1",alignItems:"center",justifyContent:"center",gap:7,background:"#fff",border:"1px solid #fff",borderRadius:9,padding:"10px 16px",fontWeight:750,color:"#176b4b",textDecoration:"none",fontSize:13,whiteSpace:"normal",overflowWrap:"anywhere",textAlign:"center",lineHeight:1.35},
  followButton:{display:"flex",width:"100%",minWidth:0,boxSizing:"border-box",alignItems:"center",justifyContent:"center",gap:7,background:"rgba(255,255,255,.13)",border:"1px solid rgba(255,255,255,.65)",borderRadius:9,padding:"10px 12px",fontWeight:750,cursor:"pointer",color:"#fff",fontSize:13,whiteSpace:"normal"},
  shareButton:{display:"flex",width:"100%",minWidth:0,boxSizing:"border-box",alignItems:"center",justifyContent:"center",gap:8,background:"#fff",border:"1px solid",borderRadius:9,padding:"10px 12px",fontWeight:750,cursor:"pointer",fontSize:13,whiteSpace:"normal"},
  status:{color:"#176b4b",fontSize:13,margin:"12px 0 0"},
  categoryNav:{width:"100%",maxWidth:1180,boxSizing:"border-box",margin:"0 auto 26px",display:"flex",gap:8,overflowX:"auto",overflowY:"hidden",padding:"2px 16px 10px",scrollbarWidth:"none",msOverflowStyle:"none",WebkitOverflowScrolling:"touch"},
  categoryChip:{flex:"0 0 auto",border:"1px solid #dce7df",borderRadius:99,padding:"9px 15px",background:"#fff",color:"#526b5d",fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap"},
  categoryChipActive:{background:"#176b4b",borderColor:"#176b4b",color:"#fff"},
  featuredSection:{width:"100%",maxWidth:1180,boxSizing:"border-box",margin:"0 auto 30px",background:"#fff",border:"1px solid #e6ece8",borderRadius:15,padding:"18px"},
  sectionHeading:{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,marginBottom:14},
  eyebrowDark:{fontSize:10,letterSpacing:1.2,fontWeight:800,color:"#718278"},
  featureTitle:{fontSize:20,margin:"5px 0 0",color:"#14231b"},
  textAction:{display:"inline-flex",alignItems:"center",gap:3,border:0,background:"transparent",color:"#176b4b",fontWeight:800,fontSize:12,cursor:"pointer"},
  featureGrid:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:10},
  featureCard:{minWidth:0,display:"flex",alignItems:"center",gap:9,padding:8,border:"1px solid #edf1ee",borderRadius:11,textDecoration:"none",color:"#14231b"},
  featureImage:{width:48,height:48,minWidth:48,minHeight:48,flex:"0 0 48px",borderRadius:9,overflow:"hidden",background:"#fff",display:"grid",placeItems:"center",color:"#94a3b8"},
  featureImageElement:{display:"block",width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%",objectFit:"contain",objectPosition:"center"},
  featureInfo:{minWidth:0,flex:"1 1 0%",display:"flex",flexDirection:"column",gap:6,fontSize:12,overflow:"hidden"},
  featureProductName:{display:"-webkit-box",minWidth:0,overflow:"hidden",fontSize:12,lineHeight:1.3,whiteSpace:"normal",WebkitLineClamp:2,WebkitBoxOrient:"vertical"},
  featurePrice:{display:"block",minWidth:0,fontSize:12,fontWeight:700,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"},
  favoriteButton:{position:"absolute",top:8,right:8,zIndex:10,width:34,height:34,border:0,borderRadius:99,background:"rgba(255,255,255,.92)",display:"grid",placeItems:"center",cursor:"pointer",boxShadow:"0 1px 4px rgba(0,0,0,.10)"},
  catalogue:{width:"100%",maxWidth:1180,boxSizing:"border-box",margin:"0 auto"},
  catalogueHeading:{display:"flex",alignItems:"end",justifyContent:"space-between",gap:18,flexWrap:"wrap",marginBottom:18,paddingTop:8},
  catalogueIntro:{minWidth:0,flex:"1 1 320px"},
  catalogueEyebrow:{display:"inline-block",fontSize:12,fontWeight:600,letterSpacing:"0.08em",textTransform:"uppercase",color:"#15803d",marginBottom:5},
  catalogueTitleRow:{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"},
  catalogueTitle:{fontSize:20,fontWeight:700,color:"#0f172a",margin:"0"},
  productCountPill:{display:"inline-flex",alignItems:"center",justifyContent:"center",padding:"5px 10px",borderRadius:999,background:"#ecfdf5",color:"#15803d",fontSize:12,fontWeight:700,whiteSpace:"nowrap",lineHeight:1.2},
  catalogueSubtitle:{fontSize:14,lineHeight:1.6,color:"#475569",margin:"7px 0 0"},
  catalogueTools:{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",alignItems:"center",gap:9,width:"100%",minWidth:0},
  search:{gridColumn:"1 / -1",display:"flex",alignItems:"center",gap:9,background:"#fff",border:"1px solid #dfe7e1",borderRadius:10,padding:"0 12px",height:44,width:"100%",minWidth:0,color:"#718278",boxSizing:"border-box"},
  searchInput:{flex:1,minWidth:0,width:"100%",height:"100%",border:0,outline:"none",boxShadow:"none",background:"transparent",fontSize:14,color:"#14231b"},
  filterSelect:{height:44,width:"100%",minWidth:0,maxWidth:"100%",padding:"0 10px",border:"1px solid #dfe7e1",borderRadius:10,background:"#fff",color:"#334155",fontSize:13,boxSizing:"border-box"},
  grid:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:12,alignItems:"stretch"},
  productCard:{position:"relative",minWidth:0,boxSizing:"border-box",background:"#fff",border:"1px solid #e8eee9",borderRadius:14,overflow:"hidden",boxShadow:"0 5px 18px rgba(20,35,27,.05)",display:"flex",flexDirection:"column"},
  productLink:{textDecoration:"none",color:"inherit",display:"flex",flexDirection:"column",flex:1,minWidth:0},
  productImage:{width:"100%",aspectRatio:"1 / 1",boxSizing:"border-box",padding:12,background:"#fff",display:"flex",alignItems:"center",justifyContent:"center",position:"relative",overflow:"hidden"},
  productImageElement:{display:"block",width:"100%",height:"100%",minWidth:0,minHeight:0,maxWidth:"100%",maxHeight:"100%",objectFit:"contain",objectPosition:"center"},
  bestSeller:{position:"absolute",left:9,top:9,display:"flex",alignItems:"center",gap:4,background:"#176b4b",color:"#fff",fontSize:9,fontWeight:800,padding:"5px 7px",borderRadius:5},
  productInfo:{padding:"11px 11px 7px",display:"flex",flexDirection:"column",gap:7,flex:1,minWidth:0},
  category:{fontSize:10,color:"#718278",textTransform:"uppercase",letterSpacing:.5},
  price:{fontSize:17},
  productRating:{fontSize:11,color:"#718278"},
  addButton:{border:0,color:"#fff",borderRadius:8,padding:"10px 8px",fontWeight:750,display:"flex",alignItems:"center",justifyContent:"center",gap:7,margin:"auto 10px 10px",cursor:"pointer",fontSize:12,whiteSpace:"nowrap"},
  empty:{background:"#fff",borderRadius:14,padding:35,textAlign:"center",color:"#718278"},
  footer:{width:"100%",maxWidth:1180,boxSizing:"border-box",margin:"38px auto 0",paddingTop:18,borderTop:"1px solid #e2e9e4",fontSize:12,color:"#718278",textAlign:"center"},
  footerLink:{color:"#176b4b",textDecoration:"none"}
};
