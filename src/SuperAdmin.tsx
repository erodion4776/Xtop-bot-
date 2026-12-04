import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertCircle, BadgeCheck, MessageCircle, Send, BrainCircuit,
  CheckCircle2, ChevronRight, CircleDollarSign, CreditCard, LayoutDashboard,
  LogOut, Menu, MessageSquare, Package, RefreshCw, Search, ShieldCheck,
  ShoppingBag, Store, Users, Wallet, X, Ban, PlayCircle, Mail, GraduationCap
} from "lucide-react";
import { supabase } from "./lib/supabase";
import "./SuperAdmin.css";
import DropshippingAdmin from "./DropshippingAdmin";

type Page = "Overview" | "Merchants" | "Orders & Payments" | "Paystack Webhooks" | "Live Support" | "Activity Log" | "WhatsApp Usage" | "Platform Controls" | "Platform Email" | "Delivery Model" | "Dropshipping" | "AI Training Centre" | "Engr. Ero Hub";
type AIUsageRow = { id: string; tenant_id: string | null; provider: string; model: string; source: string; input_tokens: number; output_tokens: number; cached_input_tokens: number; total_tokens: number; estimated_cost_usd: number | string | null; pricing_status: string; created_at: string };
type WhatsAppUsageRow = {
  phone_number_id: string; billing_month: string; source_app: string;
  outbound_messages: number; inbound_messages: number; delivered_messages: number;
  read_messages: number; failed_messages: number; billable_messages: number;
  non_billable_messages: number; estimated_cost: number; currency: string;
};
type Stats = {
  activeMerchants: number; inactiveMerchants: number; products: number; orders: number;
  paidOrders: number; whatsappConnections: number; pendingPayouts: number; verifiedPayouts: number;
  paidOrderRevenue: number; recordedSalesFees: number; globalHandoff: boolean;
};
type Merchant = {
  id: string; name: string; business_name: string | null; industry: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  is_active: boolean; created_at: string; paystack_subaccount_status: string | null;
  order_count: number; paid_order_count: number; product_count: number; whatsapp_connected: boolean;
};
type Order = {
  id: string; tenant_id: string; order_number: string | null; customer_name: string | null;
  status: string; payment_status: string; subtotal: number; delivery_fee: number; total: number;
  sales_fee_amount: number | null; sales_fee_status: string | null;
  sabi_fee_amount?: number; sabi_fee_status?: string; sabi_fee_source?: string;
  created_at: string; merchant_name: string;
};
type DemoSupportMessage = { id: string; direction: string; type: string; text: string; created_at: string };
type DemoSupportChat = { conversation_id: string; contact_id: string; state: string; kind: "DEMO" | "SABI"; last_message_at: string; contact: { id: string; phone: string; name: string | null }; messages: DemoSupportMessage[] };
type PaystackEvent = {
  _id: string; domain?: string; category?: string; event_name: string; webhook_url?: string | null;
  category_row_id?: string | number; status: string; status_detail?: string; response_code?: number;
  trial_count?: number; createdAt: string; updatedAt?: string; webhook_url_code?: string | null;
};
type ActivityItem = {
  id: string; admin_user: string | null; action: string; entity: string | null;
  entity_id: string | null; metadata: Record<string, unknown> | null; created_at: string;
};

const pages: { label: Page; icon: any }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Merchants", icon: Store },
  { label: "Orders & Payments", icon: CreditCard },
  { label: "Paystack Webhooks", icon: Activity },
  { label: "Live Support", icon: MessageCircle },
  { label: "Activity Log", icon: Activity },
  { label: "WhatsApp Usage", icon: MessageSquare },
  { label: "Platform Controls", icon: ShieldCheck },
  { label: "AI Training Centre", icon: BrainCircuit },
  { label: "Engr. Ero Hub", icon: GraduationCap },
  { label: "Platform Email", icon: Mail },
  { label: "Delivery Model", icon: Package },
  { label: "Dropshipping", icon: Package },
];

const money = (value: number) => new Intl.NumberFormat("en-NG", {
  style: "currency", currency: "NGN", maximumFractionDigits: 0,
}).format(Number(value) || 0);

const dateLabel = (value: string) => new Date(value).toLocaleString("en-NG", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos",
});

export default function SuperAdmin({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [page, setPage] = useState<Page>("Overview");
  const [stats, setStats] = useState<Stats | null>(null);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [supportChats, setSupportChats] = useState<DemoSupportChat[]>([]);
  const [selectedSupportId, setSelectedSupportId] = useState("");
  const [supportDraft, setSupportDraft] = useState("");
  const [whatsappUsage, setWhatsappUsage] = useState<WhatsAppUsageRow[]>([]);
  const [usageSettings, setUsageSettings] = useState<any[]>([]);
  const [aiUsage, setAiUsage] = useState<AIUsageRow[]>([]);
  const [aiUsageTotals, setAiUsageTotals] = useState({ requests: 0, input_tokens: 0, output_tokens: 0, cached_input_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 });
  const [emailCampaigns, setEmailCampaigns] = useState<any[]>([]);
  const [paystackEvents, setPaystackEvents] = useState<PaystackEvent[]>([]);
  const [paystackMeta, setPaystackMeta] = useState<any>(null);
  const [paystackStatus, setPaystackStatus] = useState("Failed");
  const [paystackSearch, setPaystackSearch] = useState("");
  const [selectedPaystackEvent, setSelectedPaystackEvent] = useState<PaystackEvent | null>(null);
  const [paystackEventDetails, setPaystackEventDetails] = useState<any>(null);
  const [paystackMatchingCount, setPaystackMatchingCount] = useState<number | null>(null);
  const [paystackFrom, setPaystackFrom] = useState("");
  const [paystackTo, setPaystackTo] = useState("");

  const [emailAudience, setEmailAudience] = useState<"MERCHANTS" | "CUSTOMERS" | "ALL">("MERCHANTS");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailContent, setEmailContent] = useState("");
  const [emailCounts, setEmailCounts] = useState({ merchant_count: 0, customer_count: 0 });
  const [trainingInstructions, setTrainingInstructions] = useState("");
  const [trainingKnowledge, setTrainingKnowledge] = useState("");
  const [trainingHistory, setTrainingHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);

  const callAdmin = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-super-admin", {
      body: { action, ...extra },
    });
    if (invokeError) {
      let message = invokeError.message || "The Super Admin request failed.";
      try {
        const context = (invokeError as any).context;
        if (context && typeof context.json === "function") {
          const payload = await context.json();
          if (payload?.error) message = payload.error;
        }
      } catch { /* keep the original error */ }
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }, []);

  const loadPage = useCallback(async (target: Page = page) => {
    setLoading(true);
    setError("");
    try {
      if (target === "Overview") {
        const result = await callAdmin("overview");
        setStats(result.data);
      } else if (target === "Merchants") {
        const result = await callAdmin("merchants");
        setMerchants(result.data || []);
      } else if (target === "Orders & Payments") {
        const result = await callAdmin("orders");
        setOrders(result.data || []);
      } else if (target === "Paystack Webhooks") {
        const result = await callAdmin("paystack-events-list", { status: paystackStatus, category: "transactions", limit: 50 });
        setPaystackEvents(result.data || []);
        setPaystackMeta(result.meta || null);
        setSelectedPaystackEvent(null);
        setPaystackEventDetails(null);
      } else if (target === "Live Support") {
        const result = await callAdmin("support-list");
        setSupportChats(result.data || []);
        setSelectedSupportId((current) => current && (result.data || []).some((x: DemoSupportChat) => x.contact_id === current) ? current : (result.data?.[0]?.contact_id || ""));
      } else if (target === "Activity Log") {
        const result = await callAdmin("activity");
        setActivity(result.data || []);
      } else if (target === "WhatsApp Usage") {
        const result = await callAdmin("whatsapp-usage");
        setWhatsappUsage(result.data?.monthly || []);
        setUsageSettings(result.data?.settings || []);
        setAiUsage(result.data?.ai_usage || []);
        setAiUsageTotals(result.data?.ai_totals || { requests: 0, input_tokens: 0, output_tokens: 0, cached_input_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 });
      } else if (target === "Platform Controls") {
        const result = await callAdmin("overview");
        setStats(result.data);
      } else if (target === "AI Training Centre") {
        const result = await callAdmin("ai-training-get");
        setTrainingInstructions(String(result.data?.instructions || ""));
        setTrainingKnowledge(String(result.data?.knowledge || ""));
        setTrainingHistory(Array.isArray(result.data?.history) ? result.data.history : []);
      } else if (target === "Platform Email") {
        const result = await callAdmin("email-campaign-data");
        setEmailCampaigns(result.data?.campaigns || []);
        setEmailCounts({ merchant_count: result.data?.merchant_count || 0, customer_count: result.data?.customer_count || 0 });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Super Admin data.");
    } finally {
      setLoading(false);
    }
  }, [callAdmin, page, paystackStatus]);

  useEffect(() => { void loadPage(page); }, [page, loadPage]);

  // The embedded Engr. Ero panel requests the session after its own listener is ready.
  // This avoids losing the one-time token message while the iframe is initializing.
  useEffect(() => {
    const handleEngrEroReady = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin ||
          event.data?.type !== "SABI_SUPER_ADMIN_READY" ||
          !event.source) return;
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        (event.source as Window).postMessage(
          { type: "SABI_SUPER_ADMIN_SESSION", accessToken },
          event.origin
        );
      }
    };
    window.addEventListener("message", handleEngrEroReady);
    return () => window.removeEventListener("message", handleEngrEroReady);
  }, []);

  const filteredMerchants = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return merchants;
    return merchants.filter((m) => [
      m.business_name, m.name, m.contact_name, m.contact_email, m.contact_phone, m.industry,
    ].some((value) => String(value || "").toLowerCase().includes(term)));
  }, [merchants, search]);


  async function lookupPaystackEvent() {
    const term = paystackSearch.trim();
    if (!term) { setError("Enter a Paystack transaction ID or webhook event ID."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await callAdmin("paystack-event-lookup", { reference: term });
      setPaystackEventDetails(result.data || null);
      setSelectedPaystackEvent(result.data || null);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not look up the Paystack event."); }
    finally { setBusy(false); }
  }

  async function fetchPaystackEvent(event: PaystackEvent) {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await callAdmin("paystack-event-fetch", { event_id: event._id });
      setSelectedPaystackEvent(event);
      setPaystackEventDetails(result.data || null);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not fetch the Paystack event."); }
    finally { setBusy(false); }
  }

  async function resendPaystackEvent(event: PaystackEvent) {
    if (!window.confirm("Resend this Paystack webhook event to its currently configured destination? Sabi may receive it more than once; only continue after checking the event details.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await callAdmin("paystack-events-resend", { ids: [event._id] });
      setNotice("Paystack accepted the resend request. Delivery status may take a short time to update.");
      if (result.data?.failed > 0) setNotice("Paystack accepted the request, but reported a failed resend for this event.");
      await loadPage("Paystack Webhooks");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not resend the Paystack event."); }
    finally { setBusy(false); }
  }

  async function previewMatchingPaystackEvents() {
    setBusy(true); setError(""); setNotice("");
    try {
      const filters: Record<string, unknown> = { status: "Failed", category: "transactions", event_type: "charge.success" };
      if (paystackFrom) filters.from = paystackFrom;
      if (paystackTo) filters.to = paystackTo;
      const result = await callAdmin("paystack-events-resend-matching", { filters, preview: true });
      setPaystackMatchingCount(Number(result.data?.count || 0));
      setNotice("Preview complete. " + Number(result.data?.count || 0) + " failed successful-charge webhook events match these filters. Nothing has been resent.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not preview matching webhook events."); }
    finally { setBusy(false); }
  }

  async function resendMatchingPaystackEvents() {
    if (paystackMatchingCount === null || paystackMatchingCount < 1) return;
    if (!window.confirm("Paystack preview found " + paystackMatchingCount + " failed charge.success events. Resend all matching events? This can deliver duplicates, so the webhook handler must safely ignore repeats.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const filters: Record<string, unknown> = { status: "Failed", category: "transactions", event_type: "charge.success" };
      if (paystackFrom) filters.from = paystackFrom;
      if (paystackTo) filters.to = paystackTo;
      const result = await callAdmin("paystack-events-resend-matching", { filters, preview: false, confirm: "RESEND_MATCHING_EVENTS" });
      setNotice("Paystack accepted the matching-event resend request for " + Number(result.data?.count || paystackMatchingCount) + " events.");
      setPaystackMatchingCount(null);
      await loadPage("Paystack Webhooks");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not resend matching webhook events."); }
    finally { setBusy(false); }
  }

  async function reconcilePaystackSubscription(event: PaystackEvent) {
    if (!window.confirm("Verify this transaction directly with Paystack and, only if amount, currency and reference match a pending Sabi subscription payment, activate that subscription?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await callAdmin("paystack-reconcile-subscription", { event_id: event._id });
      setNotice(result.already_activated ? "This subscription payment was already activated; no duplicate subscription was created." : "Payment verified and Sabi subscription activated: " + result.package_name + " (" + money(Number(result.amount_ngn)) + ").");
      await fetchPaystackEvent(event);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not reconcile this subscription payment."); }
    finally { setBusy(false); }
  }

  async function sendSupportReply() {
    const chat = supportChats.find((x) => x.contact_id === selectedSupportId);
    const message = supportDraft.trim();
    if (!chat || !message) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await callAdmin("support-reply", { contact_id: chat.contact_id, conversation_id: chat.conversation_id, message });
      setSupportDraft("");
      setNotice("Reply sent to the customer's WhatsApp.");
      await loadPage("Live Support");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send WhatsApp reply."); }
    finally { setBusy(false); }
  }

  async function resumeDemoBot() {
    const chat = supportChats.find((x) => x.contact_id === selectedSupportId);
    if (!chat || !window.confirm(chat.kind === "DEMO" ? "End live support and return this customer to the Sabi demo bot?" : "End this support session and return this customer to the Sabi menu?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await callAdmin("support-resume", { contact_id: chat.contact_id, conversation_id: chat.conversation_id });
      setNotice("Customer returned to the Sabi demo bot.");
      await loadPage("Live Support");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not resume the demo bot."); }
    finally { setBusy(false); }
  }



  async function saveAITraining() {
    if (trainingInstructions.length > 20000 || trainingKnowledge.length > 30000) {
      setError("Training instructions are limited to 20,000 characters and knowledge notes to 30,000 characters.");
      return;
    }
    if (!window.confirm("Publish these Sabi-wide AI training changes? They will apply to future Sabi AI responses across the platform, while live prices, stock, payments and order records will still come from verified database data.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await callAdmin("ai-training-save", { instructions: trainingInstructions, knowledge: trainingKnowledge });
      setTrainingHistory(Array.isArray(result.data?.history) ? result.data.history : trainingHistory);
      setNotice("Sabi AI training published. New AI requests will use the updated global guidance.");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not publish Sabi AI training."); }
    finally { setBusy(false); }
  }

  async function sendPlatformEmail() {
    if (!emailSubject.trim() || emailContent.trim().length < 10) {
      setError("Enter an email subject and message of at least 10 characters.");
      return;
    }
    const counts = emailAudience === "MERCHANTS" ? emailCounts.merchant_count
      : emailAudience === "CUSTOMERS" ? emailCounts.customer_count
      : emailCounts.merchant_count + emailCounts.customer_count;
    if (!counts) {
      setError("There are no eligible recipients in this audience yet. Customer recipients must explicitly subscribe to Sabi platform updates.");
      return;
    }
    if (!window.confirm("Send this Sabi-branded email to up to " + counts + " eligible recipients? This action cannot be undone.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await callAdmin("email-campaign-send", {
        audience: emailAudience, subject: emailSubject.trim(), content: emailContent.trim(),
      });
      setNotice("Campaign completed: " + result.sent_count + " sent, " + result.failed_count + " failed, out of " + result.recipient_count + " recipients.");
      setEmailSubject(""); setEmailContent("");
      await loadPage("Platform Email");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send platform email campaign."); }
    finally { setBusy(false); }
  }

  async function changeMerchantStatus(merchant: Merchant) {
    const next = !merchant.is_active;
    const reason = window.prompt(
      next ? "Reason for reactivating this merchant:" : "Reason for suspending this merchant:",
    );
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError("Please enter a reason of at least 3 characters.");
      return;
    }
    const confirmed = window.confirm(
      next
        ? "Reactivate this merchant workspace?"
        : "Suspend this merchant workspace? The merchant will lose access while it is inactive.",
    );
    if (!confirmed) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await callAdmin("set-merchant-status", {
        tenant_id: merchant.id, is_active: next, reason: reason.trim(),
      });
      setMerchants((current) => current.map((m) => m.id === merchant.id ? { ...m, is_active: next } : m));
      setNotice(next ? "Merchant reactivated." : "Merchant suspended. The action was sent to the audit log.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update merchant status.");
    } finally { setBusy(false); }
  }

  async function toggleGlobalHandoff() {
    const next = !(stats?.globalHandoff === true);
    const reason = window.prompt(
      next ? "Reason for enabling global human handoff:" : "Reason for disabling global human handoff:",
    );
    if (reason === null) return;
    if (reason.trim().length < 3) {
      setError("Please enter a reason of at least 3 characters.");
      return;
    }
    const confirmed = window.confirm(
      next
        ? "Enable global human handoff? This changes the platform-wide Sabi handoff behaviour."
        : "Disable global human handoff? Sabi automation may resume for conversations not individually handed to an agent.",
    );
    if (!confirmed) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await callAdmin("toggle-global-handoff", {
        enabled: next,
        expected_enabled: !next,
        reason: reason.trim(),
      });
      setStats((current) => current ? { ...current, globalHandoff: next } : current);
      setNotice(next ? "Global human handoff enabled." : "Global human handoff disabled.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update platform control.");
    } finally { setBusy(false); }
  }

  return (
    <div className="sa-shell">
      <aside className={`sa-sidebar ${mobileOpen ? "sa-sidebar-open" : ""}`}>
        <div className="sa-brand">
          <img src="https://i.ibb.co/N2b6rJnY/Untitled-design-20261030-044935-0000.png" alt="Sabi" />
          <div><strong>Sabi</strong><span>PLATFORM ADMIN</span></div>
          <button className="sa-mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={19}/></button>
        </div>
        <div className="sa-sidebar-label">OWNER CONSOLE</div>
        <nav className="sa-nav">
          {pages.map(({ label, icon: Icon }) => (
            <button key={label} className={page === label ? "active" : ""} onClick={() => { setPage(label); setMobileOpen(false); }}>
              <Icon size={18}/><span>{label}</span>{page === label && <ChevronRight size={16}/>}
            </button>
          ))}
        </nav>
        <div className="sa-sidebar-bottom">
          <div className="sa-secure-note"><ShieldCheck size={17}/><span>Restricted owner access</span></div>
          <div className="sa-user"><div className="sa-avatar">{email.charAt(0).toUpperCase() || "A"}</div><div><strong>Super Admin</strong><small>{email}</small></div></div>
          <button className="sa-logout" onClick={onLogout}><LogOut size={17}/> Sign out</button>
        </div>
      </aside>
      {mobileOpen && <button className="sa-overlay" onClick={() => setMobileOpen(false)} aria-label="Close menu"/>}
      <main className="sa-main">
        <header className="sa-topbar">
          <button className="sa-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={21}/></button>
          <div><span> SABI BY XTOP </span><b>/ {page}</b></div>
          <div className="sa-top-right"><span className="sa-live"><i/>Owner console</span><button onClick={() => void loadPage(page)} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
        </header>
        <section className="sa-content">
          <div className="sa-heading">
            <div><p>PLATFORM MANAGEMENT</p><h1>{page}</h1><span>Manage Sabi merchants, transactions and platform operations.</span></div>
            <div className="sa-heading-mark"><ShieldCheck size={25}/><span>SECURE ADMIN</span></div>
          </div>

          {error && <div className="sa-alert sa-error"><AlertCircle size={18}/>{error}</div>}
          {notice && <div className="sa-alert sa-success"><CheckCircle2 size={18}/>{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15}/></button></div>}

          {loading ? <div className="sa-loading"><RefreshCw className="sa-spin" size={22}/><strong>Loading platform data…</strong><span>Verifying access and retrieving records.</span></div> : (
            <>
              {page === "Overview" && stats && <Overview stats={stats} onOpenMerchants={() => setPage("Merchants")} onOpenOrders={() => setPage("Orders & Payments")}/>}
              {page === "Merchants" && (
                <div className="sa-panel">
                  <div className="sa-panel-head"><div><h2>Merchant directory</h2><p>Merchant workspaces only. The internal XTOP system tenant is excluded.</p></div><span>{merchants.length} merchants</span></div>
                  <div className="sa-search"><Search size={17}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search business, owner, email or phone"/></div>
                  <div className="sa-table-wrap"><table><thead><tr><th>Business</th><th>Owner / Contact</th><th>Orders</th><th>Products</th><th>WhatsApp</th><th>Paystack</th><th>Status</th><th>Action</th></tr></thead><tbody>
                    {filteredMerchants.map((m) => <tr key={m.id}>
                      <td><strong>{m.business_name || m.name || "Unnamed business"}</strong><small>{m.industry || "Business"} · {dateLabel(m.created_at)}</small></td>
                      <td>{m.contact_name || "—"}<small>{m.contact_email || m.contact_phone || "No contact details"}</small></td>
                      <td>{m.order_count} <small>{m.paid_order_count} paid</small></td><td>{m.product_count}</td>
                      <td><span className={m.whatsapp_connected ? "sa-pill good" : "sa-pill neutral"}>{m.whatsapp_connected ? "Connected" : "Pending"}</span></td>
                      <td><span className="sa-pill neutral">{m.paystack_subaccount_status || "Not configured"}</span></td>
                      <td><span className={m.is_active ? "sa-pill good" : "sa-pill danger"}>{m.is_active ? "Active" : "Suspended"}</span></td>
                      <td><button className={m.is_active ? "sa-action danger" : "sa-action good"} disabled={busy} onClick={() => void changeMerchantStatus(m)}>{m.is_active ? <><Ban size={14}/> Suspend</> : <><PlayCircle size={14}/> Reactivate</>}</button></td>
                    </tr>)}
                    {filteredMerchants.length === 0 && <tr><td colSpan={8} className="sa-empty">No matching merchants found.</td></tr>}
                  </tbody></table></div>
                </div>
              )}
              {page === "Orders & Payments" && (
                <div className="sa-panel">
                  <div className="sa-panel-head"><div><h2>Platform orders</h2><p>Latest 100 orders across merchant workspaces. Delivery fees are displayed separately from sales fees.</p></div><span>{orders.length} records</span></div>
                  <div className="sa-table-wrap"><table><thead><tr><th>Order</th><th>Merchant</th><th>Customer</th><th>Subtotal</th><th>Delivery</th><th>Total</th><th>Payment</th><th>Sabi platform charge</th><th>Date</th></tr></thead><tbody>
                    {orders.map((o) => <tr key={o.id}><td><strong>{o.order_number || o.id.slice(0,8)}</strong><small>{o.status || "—"}</small></td><td>{o.merchant_name}</td><td>{o.customer_name || "—"}</td><td>{money(o.subtotal)}</td><td>{money(o.delivery_fee)}</td><td><strong>{money(o.total)}</strong></td><td><span className={o.payment_status === "PAID" ? "sa-pill good" : "sa-pill neutral"}>{o.payment_status || "Pending"}</span></td><td>{money(o.sabi_fee_amount ?? o.sales_fee_amount ?? 0)}<small>{o.sabi_fee_source === "PAYSTACK_CHARGE_RECORD" ? `Recorded · ${o.sabi_fee_status || "RECORDED"} (settlement not confirmed)` : (o.sabi_fee_status || o.sales_fee_status || "NOT_CHARGED")}</small></td><td>{dateLabel(o.created_at)}</td></tr>)}
                    {orders.length === 0 && <tr><td colSpan={9} className="sa-empty">No orders have been recorded yet.</td></tr>}
                  </tbody></table></div>
                </div>
              )}
              {page === "Paystack Webhooks" && (
                <div style={{display:"grid",gap:16}}>
                  <div className="sa-panel">
                    <div className="sa-panel-head">
                      <div><h2>Paystack webhook delivery monitor</h2><p>Inspect delivery attempts, server responses and failed payment notifications. Paystack Test and Live environments are determined by the secret key configured for Sabi.</p></div>
                      <span>{paystackEvents.length} events</span>
                    </div>
                    <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",marginBottom:14}}>
                      <select value={paystackStatus} onChange={(e)=>setPaystackStatus(e.target.value)} style={{padding:"10px 12px",border:"1px solid #d1d5db",borderRadius:8}}>
                        <option value="">All delivery statuses</option><option value="Failed">Failed</option><option value="Pending">Pending</option><option value="Delivered">Delivered</option>
                      </select>
                      <button className="sa-action" disabled={busy} onClick={()=>void loadPage("Paystack Webhooks")}><RefreshCw size={14}/> Refresh events</button>
                    </div>
                    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:14}}>
                      <input value={paystackSearch} onChange={(e)=>setPaystackSearch(e.target.value)} placeholder="Transaction ID or webhook event ID" style={{flex:"1 1 260px",minWidth:0,padding:10,border:"1px solid #d1d5db",borderRadius:8}}/>
                      <button className="sa-action" disabled={busy||!paystackSearch.trim()} onClick={()=>void lookupPaystackEvent()}><Search size={14}/> Look up</button>
                    </div>
                    <div className="sa-table-wrap"><table><thead><tr><th>Event</th><th>Delivery</th><th>HTTP</th><th>Attempts</th><th>Created</th><th>Actions</th></tr></thead><tbody>
                      {paystackEvents.map((event)=><tr key={event._id}>
                        <td><strong>{event.event_name}</strong><small>{event.domain || "—"} · {event.category || "—"} · {event._id}</small></td>
                        <td><span className={event.status==="Delivered"?"sa-pill good":event.status==="Failed"?"sa-pill danger":"sa-pill neutral"}>{event.status}{event.status_detail ? " · "+event.status_detail : ""}</span></td>
                        <td>{event.response_code ?? "—"}</td><td>{event.trial_count ?? "—"}</td><td>{dateLabel(event.createdAt)}</td>
                        <td><div style={{display:"flex",gap:6,flexWrap:"wrap"}}><button className="sa-action" disabled={busy} onClick={()=>void fetchPaystackEvent(event)}>Details</button>{event.status==="Failed"&&<button className="sa-action" disabled={busy} onClick={()=>void resendPaystackEvent(event)}>Resend</button>}{event.event_name==="charge.success"&&<button className="sa-action good" disabled={busy} onClick={()=>void reconcilePaystackSubscription(event)}>Reconcile</button>}</div></td>
                      </tr>)}
                      {paystackEvents.length===0&&<tr><td colSpan={6} className="sa-empty">No Paystack webhook events match this filter.</td></tr>}
                    </tbody></table></div>
                    {paystackMeta?.next&&<p style={{fontSize:12,opacity:.7}}>More events are available. Current page size: {paystackMeta.perPage || 50}. Use a narrower status/date filter to inspect older deliveries.</p>}
                  </div>
                  <div className="sa-panel">
                    <div className="sa-panel-head"><div><h2>Event details</h2><p>Full Paystack payload and the response returned by Sabi's webhook destination.</p></div><span>{selectedPaystackEvent?.status || "No event selected"}</span></div>
                    {paystackEventDetails ? <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:480,overflow:"auto",background:"#111827",color:"#e5e7eb",padding:14,borderRadius:10,fontSize:12}}>{JSON.stringify(paystackEventDetails,null,2)}</pre> : <div className="sa-empty">Choose Details on an event or look one up by transaction ID / event ID.</div>}
                    {selectedPaystackEvent?.event_name==="charge.success"&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}><button className="sa-action good" disabled={busy} onClick={()=>void reconcilePaystackSubscription(selectedPaystackEvent)}>Verify payment & reconcile subscription</button></div>}
                  </div>
                  <div className="sa-panel">
                    <div className="sa-panel-head"><div><h2>Bulk recovery</h2><p>Preview failed charge.success events before requesting a resend. This does not itself activate subscriptions.</p></div></div>
                    <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"end"}}>
                      <label style={{display:"grid",gap:5,fontSize:12}}>From<input type="date" value={paystackFrom} onChange={(e)=>{setPaystackFrom(e.target.value);setPaystackMatchingCount(null);}} style={{padding:9,border:"1px solid #d1d5db",borderRadius:8}}/></label>
                      <label style={{display:"grid",gap:5,fontSize:12}}>To<input type="date" value={paystackTo} onChange={(e)=>{setPaystackTo(e.target.value);setPaystackMatchingCount(null);}} style={{padding:9,border:"1px solid #d1d5db",borderRadius:8}}/></label>
                      <button className="sa-action" disabled={busy} onClick={()=>void previewMatchingPaystackEvents()}>Preview failed charge events</button>
                      {paystackMatchingCount!==null&&<button className="sa-action danger" disabled={busy||paystackMatchingCount===0} onClick={()=>void resendMatchingPaystackEvents()}>Confirm resend ({paystackMatchingCount})</button>}
                    </div>
                    <p style={{fontSize:12,opacity:.7,marginTop:12}}>Resending is not idempotent. Sabi records each administrative recovery attempt, and subscription reconciliation verifies the original transaction before activating a plan.</p>
                  </div>
                </div>
              )}
              {page === "Live Support" && (
                <div className="sa-panel">
                  <div className="sa-panel-head"><div><h2>Live WhatsApp Support</h2><p>Manage Sabi customer requests and shop-demo handoffs. Replies go directly to each customer’s real WhatsApp chat.</p></div><span>{supportChats.length} waiting</span></div>
                  <div className={`sa-support-layout ${selectedSupportId ? "has-selection" : ""}`} style={{display:"grid",gridTemplateColumns:"minmax(220px,0.8fr) minmax(0,1.7fr)",gap:16,minHeight:420,minWidth:0}}>
                    <div className="sa-support-list" style={{border:"1px solid var(--sa-border, #e5e7eb)",borderRadius:12,overflowY:"auto",maxHeight:560,minWidth:0}}>
                      {supportChats.map((chat) => <button key={chat.contact_id} onClick={() => setSelectedSupportId(chat.contact_id)} style={{display:"block",width:"100%",textAlign:"left",padding:14,border:0,borderBottom:"1px solid #e5e7eb",background:selectedSupportId===chat.contact_id?"#eff6ff":"transparent",color:"inherit",cursor:"pointer"}}>
                        <strong>{chat.contact.name || "WhatsApp customer"}</strong><div style={{fontSize:12,opacity:.75,marginTop:4}}>{chat.contact.phone}</div><div style={{fontSize:11,marginTop:5,opacity:.7}}>{chat.kind === "DEMO" ? "Shop demo" : "Sabi customer support"}</div><div style={{fontSize:12,opacity:.65,marginTop:4}}>{chat.messages[chat.messages.length - 1]?.text?.slice(0,70) || "Waiting for your reply"}</div>
                      </button>)}
                      {supportChats.length===0 && <div className="sa-empty" style={{padding:20}}>No customers are waiting right now. New Sabi support requests and demo handoffs will appear here.</div>}
                    </div>
                    <div className="sa-support-chat" style={{border:"1px solid #e5e7eb",borderRadius:12,padding:14,display:"flex",flexDirection:"column",minHeight:420,minWidth:0}}>
                      {(() => { const chat=supportChats.find((x)=>x.contact_id===selectedSupportId); return chat ? <>
                        <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",paddingBottom:12,borderBottom:"1px solid #e5e7eb"}}><div style={{display:"flex",alignItems:"center",gap:9,minWidth:0}}><button type="button" className="sa-support-back" onClick={()=>setSelectedSupportId("")}>← Customers</button><div><strong>{chat.contact.name || "WhatsApp customer"}</strong><div style={{fontSize:12,opacity:.7}}>{chat.contact.phone}</div><div style={{fontSize:11,opacity:.7,marginTop:4}}>{chat.kind === "DEMO" ? "Shop demo handoff" : "Sabi customer support"}</div></div></div><button className="sa-action good" disabled={busy} onClick={()=>void resumeDemoBot()}>Return to bot</button></div>
                        <div style={{flex:1,overflowY:"auto",padding:"14px 2px",display:"flex",flexDirection:"column",gap:9,maxHeight:390}}>
                          {chat.messages.map((m)=> <div key={m.id} style={{alignSelf:m.direction==="OUTBOUND"?"flex-end":"flex-start",maxWidth:"85%",padding:"9px 12px",borderRadius:12,background:m.direction==="OUTBOUND"?"#dcfce7":"#f3f4f6",color:"#111827",whiteSpace:"pre-wrap",fontSize:14}}>{m.text || (m.type==="image"?"[Image]":"[Message]")}<div style={{fontSize:10,opacity:.6,marginTop:5}}>{m.direction==="OUTBOUND"?"You":"Customer"} · {dateLabel(m.created_at)}</div></div>)}
                        </div>
                        <div style={{display:"flex",gap:8,alignItems:"end",paddingTop:10,borderTop:"1px solid #e5e7eb"}}><textarea value={supportDraft} onChange={(e)=>setSupportDraft(e.target.value)} placeholder="Write your WhatsApp reply…" rows={2} style={{flex:1,resize:"vertical",border:"1px solid #d1d5db",borderRadius:9,padding:10,font:"inherit"}}/><button className="sa-action good" disabled={busy||!supportDraft.trim()} onClick={()=>void sendSupportReply()}><Send size={15}/> Send</button></div>
                      </> : <div className="sa-empty" style={{margin:"auto"}}>Select a waiting customer to open the WhatsApp conversation.</div>; })()}
                    </div>
                  </div>
                  <p style={{fontSize:12,opacity:.7,marginTop:12}}>This inbox refreshes when you tap Refresh. Keep this page open while handling the customer. The customer’s automated experience remains paused until you select Return to bot.</p>
                </div>
              )}
              {page === "Engr. Ero Hub" && (
                <div className="sa-panel">
                  <div className="sa-panel-head">
                    <div>
                      <h2>Engr. Ero Learning Centre</h2>
                      <p>Open the lecturer administration workspace without leaving the Sabi Super Admin console. Manage course previews and review the restricted ELA401 ₦2,000 access-payment records.</p>
                    </div>
                    
                  </div>
                  <div className="sa-control-warning">
                    <ShieldCheck size={18}/>
                    <span>Your authenticated Sabi Super Admin session is securely passed to this panel. Access is checked again by the Engr. Ero server; no separate lecturer sign-in is required. Student access and the separate ₦1,000 CBT payment remain unchanged.</span>
                  </div>
                  <iframe
                    title="Engr. Ero Learning Centre administration"
                    src="/engr-ero-admin.html"
                    style={{width:"100%",height:"min(78vh, 980px)",minHeight:620,border:"1px solid #e5e7eb",borderRadius:12,background:"#f3f6f4"}}
                    loading="eager"
                    onLoad={async (event) => {
                      const { data } = await supabase.auth.getSession();
                      const accessToken = data.session?.access_token;
                      if (accessToken) event.currentTarget.contentWindow?.postMessage(
                        { type: "SABI_SUPER_ADMIN_SESSION", accessToken }, window.location.origin
                      );
                    }}
                  />
                </div>
              )}
              {page === "Dropshipping" && <DropshippingAdmin callAdmin={callAdmin} />}
              {page === "Delivery Model" && (
                <div className="sa-panel">
                  <div className="sa-panel-head">
                    <div><h2>Merchant-managed delivery</h2><p>Sabi calculates delivery charges; each merchant remains responsible for dispatch and delivery.</p></div>
                    <span className="sa-pill good">Geoapify distance pricing</span>
                  </div>
                  <div className="sa-delivery-note">
                    Sabi does not operate a rider fleet, book couriers or choose a delivery company. Merchants configure their pickup address, base charge, per-kilometre rate, minimum fee and maximum delivery distance in their own Settings.
                  </div>
                  <div className="sa-delivery-note">
                    At checkout, Geoapify calculates the road distance from each seller to the customer's address. If route calculation is unavailable, Sabi uses that merchant's existing flat delivery fee when configured. For online marketplace orders, the actual delivery amount is included in the seller's commission basis; for pay-on-delivery orders, commission is based on the delivery fee only.
                  </div>
                  <div className="sa-delivery-note">
                    No courier-partner API or booking is enabled in this delivery model.
                  </div>
                </div>
              )}
              {page === "Activity Log" && (
                <div className="sa-panel">
                  <div className="sa-panel-head"><div><h2>Administrative activity</h2><p>Recent platform-level changes and their recorded reasons.</p></div><span>{activity.length} records</span></div>
                  <div className="sa-activity-list">{activity.map((item) => <div className="sa-activity-row" key={item.id}><div className="sa-activity-icon"><Activity size={17}/></div><div className="sa-activity-body"><strong>{item.action.replace(/_/g, " ")}</strong><span>{item.admin_user || "Admin"} · {item.entity || "Platform"} · {item.entity_id || "—"}</span>{item.metadata?.previous_enabled !== undefined || item.metadata?.new_enabled !== undefined ? <p>Global handoff: {item.metadata?.previous_enabled === true ? "Enabled" : "Disabled"} → {item.metadata?.new_enabled === true ? "Enabled" : "Disabled"}</p> : null}{item.metadata?.previous_is_active !== undefined || item.metadata?.new_is_active !== undefined ? <p>Merchant status: {item.metadata?.previous_is_active === true ? "Active" : "Suspended"} → {item.metadata?.new_is_active === true ? "Active" : "Suspended"}</p> : null}{item.metadata?.reason ? <p>Reason: {String(item.metadata.reason)}</p> : null}</div><time>{dateLabel(item.created_at)}</time></div>)}{activity.length === 0 && <div className="sa-empty">No administrative activity has been recorded yet.</div>}</div>
                </div>
              )}
              {page === "WhatsApp Usage" && (
                <div className="sa-panel">
                  <div className="sa-panel-head">
                    <div><h2>WhatsApp message usage</h2><p>Meta delivery status and billing category data grouped by phone number, month and application.</p></div>
                    <span>{whatsappUsage.length} usage groups</span>
                  </div>
                  {usageSettings.length > 0 && <div className="sa-usage-settings">
                    {usageSettings.map((setting) => <div key={setting.phone_number_id}>
                      <strong>{setting.display_phone_number || setting.phone_number_id}</strong>
                      <span>Free service allowance configured: {setting.monthly_free_service_allowance} per month</span>
                    </div>)}
                  </div>}
                  <div className="sa-historical-block">
                    <div className="sa-historical-heading"><div><h3>Historical Meta usage · previous 30-day snapshot</h3><p>Imported from the Meta Insights figures you shared earlier. This is a historical summary, not a live feed.</p></div><span className="sa-pill neutral">Historical</span></div>
                    <div className="sa-historical-grid">
                      <div><span>Messages sent / delivered</span><strong>1,732</strong></div>
                      <div><span>Messages received</span><strong>1,073</strong></div>
                      <div><span>Free messages</span><strong>1,116</strong></div>
                      <div><span>Paid delivered messages</span><strong>616</strong></div>
                      <div><span>Estimated Meta billing</span><strong>$4.13</strong></div>
                    </div>
                    <p className="sa-historical-footnote">Meta classified the recorded usage as Service. These figures cover the shared WhatsApp number used by both Sabi and Engr Ero, so they cannot be reliably split by application. The screenshot's exact start and end dates were not retained. Check Meta Billing for the final invoice amount.</p>
                  </div>
                  <div className="sa-usage-note">New usage below is collected from webhook events after monitoring was deployed. Meta Billing remains the authoritative source for charges. Delivered and read are shown as separate status counts.</div>
                  <div className="sa-table-wrap"><table><thead><tr><th>Billing month</th><th>Phone number ID</th><th>Application</th><th>Outbound</th><th>Delivered</th><th>Read</th><th>Failed</th><th>Meta billable</th><th>Meta free</th><th>Estimated cost</th></tr></thead><tbody>
                    {whatsappUsage.map((row, index) => <tr key={row.phone_number_id + row.billing_month + row.source_app + index}>
                      <td>{new Date(row.billing_month).toLocaleDateString("en-NG", { month: "short", year: "numeric", timeZone: "Africa/Lagos" })}</td>
                      <td>{row.phone_number_id}</td><td><span className="sa-pill neutral">{row.source_app}</span></td>
                      <td>{row.outbound_messages}</td><td>{row.delivered_messages}</td><td>{row.read_messages}</td><td>{row.failed_messages}</td>
                      <td>{row.billable_messages}</td><td>{row.non_billable_messages}</td><td>{row.estimated_cost > 0 ? "$" + Number(row.estimated_cost).toFixed(2) : "See Meta invoice"}</td>
                    </tr>)}
                    {whatsappUsage.length === 0 && <tr><td colSpan={10} className="sa-empty">No new WhatsApp delivery-status events have been collected yet. New events will appear after Meta sends webhook status updates.</td></tr>}
                  </tbody></table></div>
                  <div className="sa-panel-head" style={{marginTop:30}}><div><h2>AI model token usage</h2><p>Actual token consumption recorded from Sabi merchant AI requests, across WhatsApp and dashboard assistants.</p></div><span>{aiUsageTotals.requests.toLocaleString("en-NG")} AI requests</span></div>
                  <div className="sa-email-audience-grid">
                    <div><span>Total tokens</span><strong>{Number(aiUsageTotals.total_tokens).toLocaleString("en-NG")}</strong></div>
                    <div><span>Input tokens</span><strong>{Number(aiUsageTotals.input_tokens).toLocaleString("en-NG")}</strong></div>
                    <div><span>Output tokens</span><strong>{Number(aiUsageTotals.output_tokens).toLocaleString("en-NG")}</strong></div>
                    <div><span>Cached input tokens</span><strong>{Number(aiUsageTotals.cached_input_tokens).toLocaleString("en-NG")}</strong></div>
                    <div><span>Provider-reported / estimated cost</span><strong>${Number(aiUsageTotals.estimated_cost_usd).toFixed(6)}</strong></div>
                  </div>
                  <div className="sa-usage-note">Token totals are based on provider usage metadata. Cost is shown only where Arena reports a cost or a model price has been configured. This is AI model cost, not Meta WhatsApp messaging cost.</div>
                  <div className="sa-table-wrap"><table><thead><tr><th>Date</th><th>Merchant ID</th><th>Provider / model</th><th>Source</th><th>Input</th><th>Output</th><th>Cached input</th><th>Total tokens</th><th>Cost (USD)</th><th>Cost status</th></tr></thead><tbody>
                    {aiUsage.map((row) => <tr key={row.id}><td>{dateLabel(row.created_at)}</td><td>{row.tenant_id || "Platform"}</td><td>{row.provider} / {row.model}</td><td><span className="sa-pill neutral">{row.source}</span></td><td>{Number(row.input_tokens || 0).toLocaleString("en-NG")}</td><td>{Number(row.output_tokens || 0).toLocaleString("en-NG")}</td><td>{Number(row.cached_input_tokens || 0).toLocaleString("en-NG")}</td><td><strong>{Number(row.total_tokens || 0).toLocaleString("en-NG")}</strong></td><td>{row.estimated_cost_usd == null ? "—" : "$" + Number(row.estimated_cost_usd).toFixed(8)}</td><td><span className="sa-pill neutral">{row.pricing_status}</span></td></tr>)}
                    {aiUsage.length === 0 && <tr><td colSpan={10} className="sa-empty">No AI usage events have been recorded yet.</td></tr>}
                  </tbody></table></div>
                </div>
              )}

              {page === "Platform Email" && (
                <div className="sa-panel">
                  <div className="sa-panel-head"><div><h2>Platform email campaigns</h2><p>Send official Sabi announcements to merchant owners and customers who explicitly subscribed to Sabi platform updates.</p></div><span>Owner only</span></div>
                  <div className="sa-email-audience-grid">
                    <div><span>Active merchant owner emails</span><strong>{emailCounts.merchant_count}</strong></div>
                    <div><span>Opted-in Sabi customers</span><strong>{emailCounts.customer_count}</strong></div>
                  </div>
                  <div className="sa-email-notice">Customer marketing emails are sent only to people who explicitly subscribed to Sabi platform updates. Checkout emails and merchant-specific store newsletter subscribers are not automatically included.</div>
                  <div className="sa-email-form">
                    <label>Recipients</label>
                    <select value={emailAudience} onChange={(e)=>setEmailAudience(e.target.value as "MERCHANTS"|"CUSTOMERS"|"ALL")}>
                      <option value="MERCHANTS">All active merchants ({emailCounts.merchant_count})</option>
                      <option value="CUSTOMERS">Subscribed Sabi customers ({emailCounts.customer_count})</option>
                      <option value="ALL">Merchants and subscribed customers ({emailCounts.merchant_count + emailCounts.customer_count})</option>
                    </select>
                    <label>Email subject</label>
                    <input value={emailSubject} onChange={(e)=>setEmailSubject(e.target.value)} maxLength={120} placeholder="e.g. Important update from Sabi by XTOP"/>
                    <label>Message</label>
                    <textarea value={emailContent} onChange={(e)=>setEmailContent(e.target.value)} rows={8} maxLength={12000} placeholder="Write your announcement here…"/>
                    <div className="sa-email-foot"><span>Sent as Sabi by XTOP · noreply@mail.sabibyxtop.com.ng</span><button className="sa-action good" disabled={busy || !emailSubject.trim() || emailContent.trim().length<10} onClick={()=>void sendPlatformEmail()}><Send size={15}/> Send campaign</button></div>
                  </div>
                  <div className="sa-panel-head" style={{marginTop:28}}><div><h2>Campaign history</h2><p>Latest platform-wide email activity and delivery submission results.</p></div><span>{emailCampaigns.length} campaigns</span></div>
                  <div className="sa-table-wrap"><table><thead><tr><th>Subject</th><th>Audience</th><th>Recipients</th><th>Sent</th><th>Failed</th><th>Status</th><th>Date</th></tr></thead><tbody>
                    {emailCampaigns.map((campaign:any)=><tr key={campaign.id}><td><strong>{campaign.subject}</strong></td><td>{campaign.audience}</td><td>{campaign.recipient_count}</td><td>{campaign.sent_count}</td><td>{campaign.failed_count}</td><td><span className={campaign.status==="SENT"?"sa-pill good":campaign.status==="FAILED"?"sa-pill danger":"sa-pill neutral"}>{campaign.status}</span></td><td>{dateLabel(campaign.created_at)}</td></tr>)}
                    {emailCampaigns.length===0 && <tr><td colSpan={7} className="sa-empty">No platform email campaigns have been sent yet.</td></tr>}
                  </tbody></table></div>
                </div>
              )}
              {page === "AI Training Centre" && (
                <div className="sa-panel">
                  <div className="sa-panel-head"><div><h2>Train Sabi AI across the platform</h2><p>Owner-managed global instructions and verified platform knowledge. Merchant-specific training remains separate.</p></div><span>Owner only · Global</span></div>
                  <div className="sa-control-warning"><AlertCircle size={18}/><span>Write stable rules, tone, customer-service behaviour, shopping guidance and platform facts. Do not put changing product prices, stock, payment status, delivery quotes or order details here; Sabi reads those from live records. Training is context for the AI model, not a model-weight fine-tune.</span></div>
                  <div className="sa-email-form">
                    <label>Global instructions — how Sabi should behave</label>
                    <textarea value={trainingInstructions} onChange={(e)=>setTrainingInstructions(e.target.value)} rows={12} maxLength={20000} placeholder={"Example:\nWhen customers ask for a product, understand their needs, compare suitable products from the live catalogue and explain the best value.\n\nUse simple Nigerian English and Nigerian Pidgin when appropriate. Never invent product details or claim an action succeeded unless the system confirms it."}/>
                    <small>{trainingInstructions.length.toLocaleString("en-NG")} / 20,000 characters</small>
                    <label>Global knowledge — Sabi policies, processes and approved facts</label>
                    <textarea value={trainingKnowledge} onChange={(e)=>setTrainingKnowledge(e.target.value)} rows={12} maxLength={30000} placeholder={"Add approved Sabi information, support procedures, onboarding steps, platform policies, checkout explanations and FAQs. Use clear headings and short facts."}/>
                    <small>{trainingKnowledge.length.toLocaleString("en-NG")} / 30,000 characters</small>
                    <div className="sa-email-foot"><span>Published guidance applies platform-wide to new AI requests.</span><button className="sa-action good" disabled={busy} onClick={()=>void saveAITraining()}><CheckCircle2 size={15}/> Publish training</button></div>
                  </div>
                  <div className="sa-panel-head" style={{marginTop:28}}><div><h2>Recent training versions</h2><p>Previous published snapshots are retained for audit and recovery.</p></div><span>{trainingHistory.length} versions</span></div>
                  <div className="sa-activity-list">{trainingHistory.map((version:any,index:number)=><div className="sa-activity-row" key={String(version.published_at || index)}><div className="sa-activity-icon"><BrainCircuit size={17}/></div><div className="sa-activity-body"><strong>Version {version.version || trainingHistory.length-index}</strong><span>{version.published_by || "Super Admin"} · {version.published_at ? dateLabel(version.published_at) : "Date unavailable"}</span><p>{String(version.instructions || "").slice(0,220) || "Knowledge-only update"}</p></div></div>)}{trainingHistory.length===0 && <div className="sa-empty">No published training changes yet.</div>}</div>
                </div>
              )}
              {page === "Platform Controls" && stats && (
                <div className="sa-panel sa-control-panel">
                  <div className="sa-panel-head"><div><h2>Global platform controls</h2><p>These controls affect Sabi platform operations, not an individual merchant setting.</p></div><span>Owner only</span></div>
                  <div className="sa-control-row"><div className="sa-control-icon"><MessageSquare size={21}/></div><div className="sa-control-copy"><strong>Global human handoff</strong><p>When enabled, Sabi's platform-wide handoff mode is active. This is separate from merchant-level bot pause and individual customer takeover.</p><span className={stats.globalHandoff ? "sa-pill good" : "sa-pill neutral"}>{stats.globalHandoff ? "Enabled" : "Disabled"}</span></div><button className={stats.globalHandoff ? "sa-toggle on" : "sa-toggle"} disabled={busy} onClick={() => void toggleGlobalHandoff()}>{stats.globalHandoff ? "Disable" : "Enable"}</button></div>
                  <div className="sa-control-warning"><AlertCircle size={18}/><span>Changes are confirmed before saving and recorded in the admin activity log. Merchant credentials and payment secrets are never displayed here.</span></div>
                </div>
              )}
            </>
          )}
        </section>
        <footer className="sa-footer">Sabi by XTOP · XTOP Retail Technologies <span>Super Admin Console</span></footer>
      </main>
    </div>
  );
}

function Overview({ stats, onOpenMerchants, onOpenOrders }: {
  stats: Stats; onOpenMerchants: () => void; onOpenOrders: () => void;
}) {
  const cards = [
    { label: "Active merchants", value: stats.activeMerchants, note: `${stats.inactiveMerchants} inactive / suspended`, icon: Store },
    { label: "Total orders", value: stats.orders, note: `${stats.paidOrders} marked paid`, icon: ShoppingBag },
    { label: "Products listed", value: stats.products, note: "Across merchant stores", icon: Package },
    { label: "WhatsApp connections", value: stats.whatsappConnections, note: "Active merchant numbers", icon: MessageSquare },
  ];
  return <>
    <div className="sa-stat-grid">{cards.map(({ label, value, note, icon: Icon }) => <div className="sa-stat-card" key={label}><div className="sa-stat-top"><span>{label}</span><Icon size={19}/></div><strong>{value.toLocaleString("en-NG")}</strong><small>{note}</small></div>)}</div>
    <div className="sa-overview-grid">
      <div className="sa-panel sa-finance-panel"><div className="sa-panel-head"><div><h2>Platform transaction snapshot</h2><p>Calculated from recorded paid orders; not a bank settlement statement.</p></div><CircleDollarSign size={21}/></div>
        <div className="sa-finance-main"><span>Paid order value</span><strong>{money(stats.paidOrderRevenue)}</strong></div>
        <div className="sa-finance-sub"><div><span>Recorded Sabi platform charges</span><strong>{money(stats.recordedSalesFees)}</strong></div><div><span>Orders marked paid</span><strong>{stats.paidOrders}</strong></div></div>
        <button className="sa-link-button" onClick={onOpenOrders}>View orders and payments <ChevronRight size={16}/></button>
      </div>
      <div className="sa-panel sa-payout-panel"><div className="sa-panel-head"><div><h2>Merchant payout verification</h2><p>Paystack subaccount onboarding status.</p></div><Wallet size={21}/></div>
        <div className="sa-payout-number"><strong>{stats.verifiedPayouts}</strong><span>Verified payout accounts</span></div>
        <div className="sa-payout-number pending"><strong>{stats.pendingPayouts}</strong><span>Awaiting verification</span></div>
        <div className="sa-payout-note"><BadgeCheck size={17}/> Payout status only. This does not confirm that a transfer has settled.</div>
      </div>
    </div>
    <div className="sa-panel sa-shortcuts"><div><h2>Platform operations</h2><p>Open the management areas you need.</p></div><button onClick={onOpenMerchants}><Users size={18}/><span><strong>Manage merchants</strong><small>Review business status and onboarding</small></span><ChevronRight size={17}/></button><button onClick={onOpenOrders}><CreditCard size={18}/><span><strong>Monitor orders and payments</strong><small>Review paid orders and recorded sales fees</small></span><ChevronRight size={17}/></button></div>
  </>;
}
