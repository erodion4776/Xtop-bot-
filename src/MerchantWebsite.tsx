import { useEffect, useState } from "react";
import { Bot, Globe, ExternalLink, Copy, Check, Package, Settings, Sparkles, Eye } from "lucide-react";
import { supabase } from "./lib/supabase";

type Profile = { business_name: string; logo_url: string; slug: string; isPublished: boolean };

export default function MerchantWebsite({ tenantId, onGoSettings }: { tenantId: string; onGoSettings: () => void }) {
  const [profile, setProfile] = useState<Profile>({ business_name: "", logo_url: "", slug: "", isPublished: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [aiCopied, setAiCopied] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase.functions.invoke("xtop-dashboard?action=merchant-profile", { method: "GET" }),
      supabase.rpc("sabi_get_merchant_marketplace_status", { p_tenant_id: tenantId })
    ]).then(([{ data, error: invokeError }, { data: publishData }]) => {
        if (!active) return;
        if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Could not load your business profile.");
        else {
          const publishRow = Array.isArray(publishData) ? publishData[0] : publishData;
          setProfile({ business_name: data?.business_name || "", logo_url: data?.logo_url || "", slug: data?.slug || "", isPublished: publishRow?.is_published === true });
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tenantId]);

  const storeUrl = profile.slug ? `https://${profile.slug}.sabibyxtop.com.ng` : "";
  const assistantUrl = profile.slug ? `https://ai.sabibyxtop.com.ng/?shop=${encodeURIComponent(profile.slug)}` : "";
  async function copy(value: string, which: "store" | "ai") {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (which === "store") { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
      else { setAiCopied(true); window.setTimeout(() => setAiCopied(false), 1800); }
    } catch { window.prompt("Copy this link:", value); }
  }

  const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5ece7", borderRadius: 16, padding: 20, minWidth: 0 };
  const action: React.CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "11px 14px", borderRadius: 10, border: "1px solid #d7e5dc", background: "#fff", color: "#185b3c", fontWeight: 700, fontSize: 13, textDecoration: "none", cursor: "pointer" };

  if (loading) return <div style={card}>Preparing your business website…</div>;
  if (error) return <div style={{ ...card, color: "#a33" }} role="alert">{error}</div>;

  return <div style={{ display: "grid", gap: 18, color: "#183329" }}>
    <section style={{ ...card, background: "linear-gradient(135deg,#103d2d,#176b4b)", color: "#fff", padding: 26 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 15, flexWrap: "wrap" }}>
        {profile.logo_url ? <img src={profile.logo_url} alt="" style={{ width: 64, height: 64, borderRadius: 14, objectFit: "contain", background: "#fff" }} /> : <span style={{ width: 64, height: 64, borderRadius: 14, display: "grid", placeItems: "center", background: "rgba(255,255,255,.14)" }}><Globe size={30}/></span>}
        <div style={{ flex: "1 1 220px" }}>
          <small style={{ letterSpacing: 1.4, fontWeight: 800, color: "#c8ead5" }}>YOUR BUSINESS WEBSITE</small>
          <h2 style={{ fontSize: 25, margin: "7px 0" }}>{profile.business_name || "Your business"}</h2>
          <p style={{ color: "#e1f0e7", fontSize: 13 }}>Your landing page, online shop and AI assistant work together as one website.</p>
        </div>
      </div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap", marginTop: 20 }}>
        <button style={{ ...action, background: "#fff", borderColor: "#fff" }} onClick={() => copy(storeUrl, "store")} disabled={!storeUrl}><Copy size={16}/>{copied ? "Copied" : "Copy website link"}</button>
        <a style={{ ...action, background: "transparent", borderColor: "rgba(255,255,255,.55)", color: "#fff" }} href={storeUrl || undefined} target="_blank" rel="noreferrer" aria-disabled={!storeUrl}><Eye size={16}/> Preview website <ExternalLink size={14}/></a>
      </div>
    </section>

    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 14 }}>
      <section style={card}>
        <span style={{ width: 42, height: 42, borderRadius: 12, background: "#eaf5ee", color: "#176b4b", display: "grid", placeItems: "center" }}><Globe size={22}/></span>
        <h3 style={{ margin: "13px 0 7px", fontSize: 17 }}>Business landing page</h3>
        <p style={{ color: "#687970", fontSize: 13, lineHeight: 1.6 }}>Your public page introduces your business, displays your brand and gives customers a direct way to contact and shop with you.</p>
        <p style={{ marginTop: 12, fontSize: 12, fontWeight: 700, color: profile.isPublished ? "#176b4b" : "#9a6b24" }}>{profile.isPublished ? "Website published and publicly accessible" : "Website not published yet"}</p>\n        {!profile.isPublished && <button style={{ ...action, marginTop: 10 }} onClick={onGoSettings}><Settings size={15}/> Publish my website</button>}
      </section>
      <section style={card}>
        <span style={{ width: 42, height: 42, borderRadius: 12, background: "#eaf5ee", color: "#176b4b", display: "grid", placeItems: "center" }}><Package size={22}/></span>
        <h3 style={{ margin: "13px 0 7px", fontSize: 17 }}>Online storefront</h3>
        <p style={{ color: "#687970", fontSize: 13, lineHeight: 1.6 }}>Customers can browse published products, check displayed prices and availability, add items to their cart and place orders.</p>
        <button style={{ ...action, marginTop: 13 }} onClick={onGoSettings}><Settings size={15}/> Store settings</button>
      </section>
      <section style={card}>
        <span style={{ width: 42, height: 42, borderRadius: 12, background: "#eaf5ee", color: "#176b4b", display: "grid", placeItems: "center" }}><Bot size={22}/></span>
        <h3 style={{ margin: "13px 0 7px", fontSize: 17 }}>Your dedicated AI assistant</h3>
        <p style={{ color: "#687970", fontSize: 13, lineHeight: 1.6 }}>A shop-specific assistant answers questions using your shop catalogue and helps customers choose products and start orders.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 13 }}>
          <a style={action} href={assistantUrl || undefined} target="_blank" rel="noreferrer" aria-disabled={!assistantUrl}><Sparkles size={15}/> Preview AI</a>
          <button style={action} onClick={() => copy(assistantUrl, "ai")} disabled={!assistantUrl}><Copy size={15}/>{aiCopied ? "Copied" : "Copy AI link"}</button>
        </div>
      </section>
    </div>

    <section style={card}>
      <h3 style={{ fontSize: 16, marginBottom: 8 }}>Your website address</h3>
      {storeUrl ? <p style={{ color: "#176b4b", fontWeight: 750, overflowWrap: "anywhere" }}>{storeUrl}</p> : <p style={{ color: "#687970", fontSize: 13 }}>Your store address will appear here after your merchant profile is created.</p>}
      <p style={{ color: "#687970", fontSize: 12, lineHeight: 1.6, marginTop: 8 }}>You can connect a domain you already own. Domain search and paid registration will be added as a separate merchant-paid service. Sabi will not pay domain registration or renewal costs on your behalf.</p>
    </section>
  </div>;
}
