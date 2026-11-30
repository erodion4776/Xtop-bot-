import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, CalendarDays, Check, CreditCard, RefreshCw, Sparkles } from "lucide-react";
import { supabase } from "./lib/supabase";

type SubscriptionRow = {
  package_code: string | null;
  package_name: string | null;
  status: string | null;
  trial_started_at: string | null;
  trial_expires_at: string | null;
  paid_started_at: string | null;
  paid_expires_at: string | null;
  monthly_fee_ngn: number | string | null;
  paid_amount_ngn: number | string | null;
  billing_cycle: "monthly" | "annual" | null;
  messages_included: number | null;
  messages_used: number | null;
  is_active: boolean | null;
  created_at: string;
};

type AICreditUsage = { included: number; used: number; remaining: number; period_start: string };


const plans = [
  { code: "STARTER", name: "Starter", monthly: 0, annual: 0, credits: 50, description: "For getting started with AI-powered commerce", features: ["50 AI credits every month", "WhatsApp product catalogue", "Customer conversations", "Basic order management"] },
  { code: "GROWTH", name: "Growth", monthly: 5000, annual: 50000, credits: 500, description: "For growing businesses ready to sell more", features: ["500 AI credits every month", "Everything in Starter", "AI product recommendations", "Business insights and reports"] },
  { code: "BUSINESS_PRO", name: "Business Pro", monthly: 12000, annual: 120000, credits: 2000, description: "For busy businesses that need more automation", features: ["2,000 AI credits every month", "Everything in Growth", "Advanced AI sales assistance", "Priority support"] },
  { code: "ENTERPRISE", name: "Enterprise", monthly: 30000, annual: 300000, credits: 10000, description: "For larger teams and multi-branch operations", features: ["10,000 AI credits every month", "Everything in Business Pro", "Up to 5 branches", "Up to 10 staff accounts"] }
];

const money = (amount: number) => amount === 0 ? "Free" : "₦" + amount.toLocaleString("en-NG");
const dateLabel = (value: string | null) => value
  ? new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })
  : "";

function isSubscriptionInGracePeriod(row: SubscriptionRow | null): boolean {
  if (!row) return false;
  const status = String(row.status || "").toUpperCase();
  const expiry = row.paid_expires_at ? new Date(row.paid_expires_at).getTime() : null;
  if (expiry === null || !Number.isFinite(expiry)) return false;
  const now = Date.now();
  return (status === "GRACE_PERIOD" || status === "ACTIVE") &&
    expiry <= now && expiry + 7 * 24 * 60 * 60 * 1000 > now;
}

function isSubscriptionEntitled(row: SubscriptionRow | null): boolean {
  if (!row || row.is_active !== true) return false;
  const status = String(row.status || "").toUpperCase();
  const now = Date.now();
  if (status === "TRIAL") return !row.trial_expires_at || new Date(row.trial_expires_at).getTime() > now;
  if (status === "GRACE_PERIOD") return isSubscriptionInGracePeriod(row);
  if (status === "ACTIVE") return !row.paid_expires_at || new Date(row.paid_expires_at).getTime() + 7 * 24 * 60 * 60 * 1000 > now;
  return false;
}

function matchPlan(row: SubscriptionRow | null) {
  if (!row || !isSubscriptionEntitled(row)) return plans[0];
  const value = `${row.package_code || ""} ${row.package_name || ""}`.toLowerCase().replace(/[^a-z0-9]/g, "");
  return plans.find((plan) => value.includes(plan.code.toLowerCase().replace(/[^a-z0-9]/g, "")) || value.includes(plan.name.toLowerCase().replace(/[^a-z0-9]/g, ""))) || plans[0];
}

export default function SubscriptionPage({ tenantId }: { tenantId: string }) {
  const [subscription, setSubscription] = useState<SubscriptionRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [refreshing, setRefreshing] = useState(false);
  const [aiUsage, setAiUsage] = useState<AICreditUsage | null>(null);
  const [aiUsageError, setAiUsageError] = useState("");

  async function loadAiUsage() {
    if (!tenantId) return;
    const { data, error: usageError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "usage", tenant_id: tenantId },
    });
    if (usageError || !data?.ai_credits) {
      setAiUsageError("Live AI credit balance is temporarily unavailable.");
      return;
    }
    setAiUsageError("");
    setAiUsage(data.ai_credits as AICreditUsage);
  }

  function openPlanDetails(planCode: string) {
    const url = new URL(window.location.href);
    url.pathname = "/";
    url.searchParams.set("plan", planCode);
    window.history.pushState({}, "", url.toString());
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function loadSubscription() {
    if (!tenantId) return;
    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("tenant_subscriptions")
      .select("package_code,package_name,status,trial_started_at,trial_expires_at,paid_started_at,paid_expires_at,monthly_fee_ngn,paid_amount_ngn,billing_cycle,messages_included,messages_used,is_active,created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (queryError) {
      setError("We could not load your subscription details. Please refresh and try again.");
      setSubscription(null);
    } else {
      setSubscription(data as SubscriptionRow | null);
    }
    void loadAiUsage();
    setLoading(false);
    setRefreshing(false);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      if (!tenantId) return;
      setLoading(true);
      const { data, error: queryError } = await supabase
        .from("tenant_subscriptions")
        .select("package_code,package_name,status,trial_started_at,trial_expires_at,paid_started_at,paid_expires_at,monthly_fee_ngn,paid_amount_ngn,billing_cycle,messages_included,messages_used,is_active,created_at")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!active) return;
      if (queryError) {
        setError("We could not load your subscription details. Please refresh and try again.");
        setSubscription(null);
      } else {
        setError("");
        setSubscription(data as SubscriptionRow | null);
      }
      void loadAiUsage();
      setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [tenantId]);

  const currentPlan = useMemo(() => matchPlan(subscription), [subscription]);
  const rawStatus = (subscription?.status || "").toUpperCase();
  const subscriptionEntitled = isSubscriptionEntitled(subscription);
  const inGracePeriod = isSubscriptionInGracePeriod(subscription);
  const status = !subscriptionEntitled ? "Starter plan" : rawStatus === "TRIAL" ? "Free trial" : inGracePeriod ? "Grace period" : rawStatus ? rawStatus.replace(/_/g, " ") : "Active";
  const expiry = !subscriptionEntitled ? null : subscription?.trial_expires_at || (inGracePeriod && subscription?.paid_expires_at
    ? new Date(new Date(subscription.paid_expires_at).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
    : subscription?.paid_expires_at || null);
  const paidAmount = subscriptionEntitled ? Number(subscription?.paid_amount_ngn ?? subscription?.monthly_fee_ngn ?? 0) : 0;
  const paidCycle = subscription?.billing_cycle || "monthly";

  if (loading) return <div className="panel sabi-subscription-loading">Loading your subscription...</div>;

  return (
    <div className="sabi-subscription-page">
      {error && <div className="sabi-subscription-error" role="alert">{error}</div>}
      <section className="sabi-current-plan">
        <div className="sabi-current-plan-top">
          <div>
            <p className="eyebrow">YOUR SUBSCRIPTION</p>
            <div className="sabi-current-plan-name">
              <h2>{currentPlan.name} Plan</h2>
              <span className={subscription?.is_active === false ? "sabi-plan-status inactive" : "sabi-plan-status"}><BadgeCheck size={15} /> {status}</span>
            </div>
            <p className="sabi-plan-description">{currentPlan.description}</p>
          </div>
          <div className="sabi-plan-price">
            <strong>{subscription && paidAmount > 0 ? money(paidAmount) : money(currentPlan.monthly)}</strong>
            <span>{currentPlan.monthly === 0 ? "No subscription fee" : `per ${subscription && paidAmount > 0 ? paidCycle === "annual" ? "year" : "month" : "month"}`}</span>
          </div>
        </div>
        <div className="sabi-plan-metrics">
          <div className="sabi-plan-metric">
            <span><Sparkles size={16} /> AI credits included</span>
            <strong>{currentPlan.credits.toLocaleString("en-NG")} <small>/ month</small></strong>
            <p>Credits allocated by your plan</p>
          </div>
          <div className="sabi-plan-metric">
            <span><CalendarDays size={16} /> {subscription?.trial_expires_at ? "Trial ends" : inGracePeriod ? "Grace period ends" : "Next billing date"}</span>
            <strong>{expiry ? dateLabel(expiry) : currentPlan.monthly === 0 ? "No payment due" : "Not set"}</strong>
            <p>{subscription?.paid_started_at ? "Based on your subscription record" : "Billing dates appear after activation"}</p>
          </div>
          <div className="sabi-plan-metric">
            <span><CreditCard size={16} /> Subscription payment</span>
            <strong>{currentPlan.monthly === 0 ? "₦0" : paidAmount > 0 ? money(paidAmount) : "Awaiting activation"}</strong>
            <p>{currentPlan.monthly === 0 ? "You are on the free plan" : paidAmount > 0 ? `Paid ${paidCycle}` : "Shown from your saved subscription record"}</p>
          </div>
        </div>
        <div className="sabi-credit-note">
          <Sparkles size={17} />
          <div>
            <strong>AI credits: {aiUsage ? `${Number(aiUsage.remaining).toLocaleString("en-NG")} remaining of ${Number(aiUsage.included).toLocaleString("en-NG")}` : `${currentPlan.credits.toLocaleString("en-NG")} credits per billing month`}</strong>
            <p>{aiUsage ? `${Number(aiUsage.used).toLocaleString("en-NG")} used this period · Billing period started ${dateLabel(aiUsage.period_start)}.` : aiUsageError || "Loading your live AI credit balance."} WhatsApp / Meta messaging is billed separately.</p>
            {aiUsage && <div className="sabi-ai-credit-progress" role="progressbar" aria-label="AI credits used" aria-valuemin={0} aria-valuemax={Math.max(1, Number(aiUsage.included))} aria-valuenow={Number(aiUsage.used)}><span style={{ width: `${Math.min(100, Math.max(0, Number(aiUsage.used) / Math.max(1, Number(aiUsage.included)) * 100))}%` }} /></div>}
          </div>
        </div>
        {subscription?.messages_included != null && (
          <div className="sabi-whatsapp-usage">
            WhatsApp messaging allowance: <strong>{Number(subscription.messages_used || 0).toLocaleString("en-NG")} used</strong> of <strong>{Number(subscription.messages_included).toLocaleString("en-NG")}</strong>. This is not your AI credit balance.
          </div>
        )}
        <div className="sabi-subscription-actions">
          <button className="sabi-upgrade-button" type="button" onClick={() => openPlanDetails("GROWTH")}><CreditCard size={17} /> Explore upgrade plans</button>
          <button className="sabi-refresh-button" onClick={() => { setRefreshing(true); void loadSubscription(); }} disabled={refreshing}><RefreshCw size={16} className={refreshing ? "sabi-spin" : ""} /> Refresh plan</button>
        </div>
      </section>

      <section className="sabi-plans-section">
        <div className="sabi-plans-heading">
          <div><p className="eyebrow">CHOOSE WHAT FITS YOUR BUSINESS</p><h2>Sabi plans</h2><p>Compare the monthly AI credit allowance and subscription price for each plan.</p></div>
          <div className="sabi-billing-toggle" aria-label="Billing cycle">
            <button className={billingCycle === "monthly" ? "selected" : ""} onClick={() => setBillingCycle("monthly")}>Monthly</button>
            <button className={billingCycle === "annual" ? "selected" : ""} onClick={() => setBillingCycle("annual")}>Annual <span>2 months free</span></button>
          </div>
        </div>
        <div className="sabi-plan-grid">
          {plans.map((plan) => {
            const isCurrent = plan.code === currentPlan.code;
            const amount = billingCycle === "monthly" ? plan.monthly : plan.annual;
            return (
              <article className={`sabi-plan-option ${isCurrent ? "current" : ""}`} key={plan.code}>
                {isCurrent && <span className="sabi-current-label">YOUR CURRENT PLAN</span>}
                <h3>{plan.name}</h3>
                <p className="sabi-option-description">{plan.description}</p>
                <div className="sabi-option-price">{money(amount)}{amount > 0 && <small> / {billingCycle === "monthly" ? "month" : "year"}</small>}</div>
                <div className="sabi-option-credits"><Sparkles size={17} /> <strong>{plan.credits.toLocaleString("en-NG")}</strong> AI credits / month</div>
                <ul>{plan.features.map((feature) => <li key={feature}><Check size={15} /> {feature}</li>)}</ul>
                <button className="sabi-plan-contact" type="button" onClick={() => openPlanDetails(plan.code)}>{isCurrent ? "View current plan details" : "Explore this plan"}</button>
              </article>
            );
          })}
        </div>
        <p className="sabi-plan-footnote">AI credits are for Sabi AI interactions. WhatsApp / Meta messaging charges are separate. Choose a plan to review its full features and complete secure checkout. Paid plans activate only after Paystack confirms payment.</p>
      </section>
    </div>
  );
}
