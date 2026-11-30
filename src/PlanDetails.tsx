import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, BadgeCheck, Building2, CalendarDays, Check, ChevronRight,
  CircleHelp, MessageCircle, ShieldCheck, Sparkles, Users, Zap
} from "lucide-react";
import { supabase } from "./lib/supabase";

type PlanCode = "STARTER" | "GROWTH" | "BUSINESS_PRO" | "ENTERPRISE";
type BillingCycle = "monthly" | "annual";

const plans = {
  STARTER: {
    code: "STARTER" as const, name: "Starter", monthly: 0, annual: 0, credits: 50,
    tagline: "A simple way to begin selling with Sabi.",
    summary: "Set up your digital shop, organise products and serve customers through a WhatsApp-powered business experience.",
    audience: "New and small businesses getting started with digital commerce.",
    features: [
      ["50 AI credits every billing month", "Use Sabi AI to answer customer questions and support everyday selling conversations."],
      ["WhatsApp product catalogue", "Present your products with names, prices, photos and availability."],
      ["Customer conversations", "Keep customer enquiries connected to your business workflow."],
      ["Basic order management", "Review and manage orders from your merchant workspace."],
      ["Custom staff roles", "Set staff permissions for the roles your business needs."]
    ],
  },
  GROWTH: {
    code: "GROWTH" as const, name: "Growth", monthly: 5000, annual: 50000, credits: 500,
    tagline: "For businesses ready to serve more customers.",
    summary: "Get a larger AI allowance and stronger assistance for product discovery, customer questions and business decisions.",
    audience: "Growing shops that receive regular enquiries and want more AI support.",
    features: [
      ["500 AI credits every billing month", "A larger shared monthly AI allowance for your merchant workspace."],
      ["Everything in Starter", "Keep the product catalogue, customer conversations and order tools."],
      ["AI product recommendations", "Help customers discover relevant items from your available product catalogue."],
      ["Business insights", "Use sales and stock information to understand what is happening in your shop."],
      ["Custom staff roles", "Assign staff permissions to match your team's responsibilities."]
    ],
  },
  BUSINESS_PRO: {
    code: "BUSINESS_PRO" as const, name: "Business Pro", monthly: 12000, annual: 120000, credits: 2000,
    tagline: "More room for active, AI-assisted selling.",
    summary: "Support a busy business with a larger AI allowance, advanced sales assistance and priority support.",
    audience: "Established merchants handling frequent customer conversations and sales activity.",
    features: [
      ["2,000 AI credits every billing month", "A larger shared monthly AI allowance for more frequent AI interactions."],
      ["Everything in Growth", "Includes the Growth plan's catalogue, recommendations and business insights."],
      ["Advanced AI sales assistance", "Use Sabi AI to support product questions, customer guidance and selling conversations."],
      ["Priority support", "Receive priority handling for eligible support requests."],
      ["Custom staff roles", "Configure team permissions around your business workflow."]
    ],
  },
  ENTERPRISE: {
    code: "ENTERPRISE" as const, name: "Enterprise", monthly: 30000, annual: 300000, credits: 10000,
    tagline: "For larger teams and multi-branch businesses.",
    summary: "Bring more of your operation into one Sabi workspace, with the largest standard AI allowance and defined branch and staff capacity.",
    audience: "Larger merchants coordinating teams and multiple business locations.",
    features: [
      ["10,000 AI credits every billing month", "The largest standard shared monthly AI allowance."],
      ["Everything in Business Pro", "Includes advanced AI sales assistance, Growth features and priority support."],
      ["Up to 5 branches", "Manage up to five business branches within the Enterprise allowance."],
      ["Up to 10 staff accounts", "Invite up to ten staff accounts to work in your merchant workspace."],
      ["Custom staff roles", "Assign staff permissions to the responsibilities of your team."]
    ],
  },
};

const money = (amount: number) => amount === 0 ? "Free" : `₦${amount.toLocaleString("en-NG")}`;

function getPlan(code: string) {
  return plans[(code.toUpperCase() in plans ? code.toUpperCase() : "STARTER") as PlanCode];
}

export default function PlanDetailsPage({
  tenantId,
  planCode,
}: {
  tenantId: string;
  planCode: string;
}) {
  const plan = useMemo(() => getPlan(planCode), [planCode]);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [verifying, setVerifying] = useState(false);
  const amount = billingCycle === "monthly" ? plan.monthly : plan.annual;
  const savings = plan.monthly > 0 ? plan.monthly * 12 - plan.annual : 0;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    if (params.get("subscription_payment") !== "success" || !reference || !tenantId) return;

    let active = true;
    setVerifying(true);
    setError("");
    supabase.functions.invoke("subscription-checkout", {
      body: { action: "verify", tenant_id: tenantId, reference },
    }).then(({ data, error: invokeError }) => {
      if (!active) return;
      if (invokeError || !data?.success || !data?.verified) {
        setError(data?.error || invokeError?.message || "Payment verification is not complete. Your plan has not been changed.");
      } else {
        setSuccess(`${data.package_name || plan.name} is now active. Your paid access runs until ${new Date(data.expires_at).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}.`);
      }
      const clean = new URL(window.location.href);
      clean.searchParams.delete("reference");
      clean.searchParams.delete("trxref");
      clean.searchParams.delete("subscription_payment");
      window.history.replaceState({}, "", clean.toString());
      setVerifying(false);
    }).catch(() => {
      if (!active) return;
      setError("We could not verify this payment yet. Your plan will not change until Paystack confirms it.");
      setVerifying(false);
    });

    return () => { active = false; };
  }, [tenantId, plan.name]);

  async function continueToCheckout() {
    if (!tenantId || busy) return;
    setBusy(true);
    setError("");
    if (plan.code === "STARTER") {
      const { data, error: invokeError } = await supabase.functions.invoke("subscription-checkout", {
        body: { action: "activate_starter", tenant_id: tenantId },
      });
      setBusy(false);
      if (invokeError || !data?.success) {
        setError(data?.error || invokeError?.message || "Starter could not be activated. Please try again.");
      } else {
        setSuccess("Your Starter plan is active. You can continue setting up your Sabi shop.");
      }
      return;
    }

    const { data, error: invokeError } = await supabase.functions.invoke("subscription-checkout", {
      body: {
        action: "initialize",
        tenant_id: tenantId,
        plan_code: plan.code,
        billing_cycle: billingCycle,
      },
    });
    setBusy(false);
    if (invokeError || !data?.success || !data?.authorization_url) {
      setError(data?.error || invokeError?.message || "We could not open Paystack checkout. Please try again.");
      return;
    }
    window.location.assign(data.authorization_url);
  }

  return (
    <main className="sabi-plan-detail-page">
      <header className="sabi-plan-detail-nav">
        <a href="/" className="sabi-plan-detail-brand">
          <img src="https://i.ibb.co/N2b6rJnY/Untitled-design-20261030-044935-0000.png" alt="" />
          <span>Sabi <small>by XTOP</small></span>
        </a>
        <a className="sabi-plan-back" href="/?login=1"><ArrowLeft size={16} /> Back to merchant dashboard</a>
      </header>

      <div className="sabi-plan-detail-content">
        <div className="sabi-plan-detail-breadcrumb">SABI SUBSCRIPTIONS <ChevronRight size={13} /> PLAN DETAILS</div>
        <section className="sabi-plan-detail-hero">
          <div className="sabi-plan-detail-copy">
            <span className="sabi-plan-detail-kicker"><Sparkles size={14} /> SABI BY XTOP PLAN</span>
            <h1>{plan.name} <em>Plan</em></h1>
            <h2>{plan.tagline}</h2>
            <p>{plan.summary}</p>
            <div className="sabi-plan-detail-audience"><Users size={16} /> {plan.audience}</div>
          </div>
          <aside className="sabi-plan-checkout-card">
            <span className="sabi-checkout-label">YOUR SELECTED PLAN</span>
            <h2>{plan.name}</h2>
            <div className="sabi-checkout-credit"><Sparkles size={17} /><strong>{plan.credits.toLocaleString("en-NG")}</strong> AI credits / month</div>
            {plan.monthly > 0 ? (
              <>
                <div className="sabi-detail-billing-toggle">
                  <button type="button" className={billingCycle === "monthly" ? "selected" : ""} onClick={() => setBillingCycle("monthly")}>Monthly</button>
                  <button type="button" className={billingCycle === "annual" ? "selected" : ""} onClick={() => setBillingCycle("annual")}>Annual <small>Save 2 months</small></button>
                </div>
                <div className="sabi-checkout-amount">{money(amount)}<small> / {billingCycle === "monthly" ? "month" : "year"}</small></div>
                {billingCycle === "annual" && <p className="sabi-checkout-savings">You save {money(savings)} compared with 12 monthly payments.</p>}
              </>
            ) : (
              <div className="sabi-checkout-amount">₦0 <small> / always free</small></div>
            )}
            <button className="sabi-checkout-button" type="button" onClick={continueToCheckout} disabled={busy || verifying}>
              {busy ? "Preparing..." : verifying ? "Verifying payment..." : plan.code === "STARTER" ? "Activate Starter for free" : "Continue to secure checkout"}
              {!busy && !verifying && <ChevronRight size={18} />}
            </button>
            <div className="sabi-checkout-secure"><ShieldCheck size={15} /> Secure payment processed by Paystack</div>
            <p className="sabi-checkout-note">You will review the payment on Paystack before it is completed. Sabi activates your paid plan only after payment is verified.</p>
          </aside>
        </section>

        {error && <div className="sabi-plan-feedback error" role="alert">{error}</div>}
        {success && (
          <div className="sabi-plan-feedback success" role="status">
            <BadgeCheck size={20} /><div><strong>Subscription updated</strong><p>{success}</p><a href="/?login=1">Return to your merchant dashboard</a></div>
          </div>
        )}

        <section className="sabi-plan-detail-section">
          <div className="sabi-detail-section-heading"><span>WHAT'S INCLUDED</span><h2>Everything in your {plan.name} plan</h2><p>A clear breakdown of what this subscription provides.</p></div>
          <div className="sabi-plan-feature-list">
            {plan.features.map(([title, description], index) => (
              <article key={title}><span className="sabi-feature-number">{String(index + 1).padStart(2, "0")}</span><div><h3>{title}</h3><p>{description}</p></div><Check size={19} /></article>
            ))}
          </div>
        </section>

        <section className="sabi-plan-detail-section">
          <div className="sabi-detail-section-heading"><span>HOW AI CREDITS WORK</span><h2>Know what your allowance means</h2></div>
          <div className="sabi-credit-explainer-grid">
            <article><Zap size={21} /><h3>One AI turn = one credit</h3><p>Each completed merchant AI interaction uses one credit from the shared plan allowance.</p></article>
            <article><CalendarDays size={21} /><h3>Monthly allowance</h3><p>Your plan's AI allowance is allocated per billing month. Annual billing still provides the monthly allowance each month.</p></article>
            <article><Building2 size={21} /><h3>Shared business pool</h3><p>AI usage across your merchant workspace draws from the same allowance, rather than giving each staff member a separate pool.</p></article>
            <article><CircleHelp size={21} /><h3>Credit tracking status</h3><p>Your live used and remaining credits are shown in Dashboard → Subscription. When the shared allowance is exhausted, AI-generated replies pause until the next billing period or an upgrade. Product search, catalogue browsing, cart, checkout and existing order workflows continue to work.</p></article>
          </div>
        </section>

        <section className="sabi-plan-detail-section sabi-plan-terms">
          <div className="sabi-detail-section-heading"><span>IMPORTANT BILLING INFORMATION</span><h2>Before you subscribe</h2></div>
          <ul>
            <li><Check size={16} /> Annual billing costs the equivalent of ten monthly payments — two months free.</li>
            <li><Check size={16} /> This checkout is a one-time payment for the selected period. Renewal is manual; Sabi will not automatically debit your card.</li>
            <li><Check size={16} /> WhatsApp and Meta messaging charges are separate and are not paid from AI credits.</li>
            <li><Check size={16} /> Unused AI credits currently expire at the end of the billing period and do not roll over. WhatsApp / Meta messaging charges remain separate.</li>
            <li><Check size={16} /> Growth's 14-day trial is manually enabled for eligible merchants and is not automatically started by this checkout.</li>
            <li><Check size={16} /> Enterprise includes up to five branches and ten staff accounts. Branch and staff limits for other plans are not stated here.</li>
            <li><Check size={16} /> Pharmacy and regulated-product eligibility is reviewed separately from subscription payment and is never guaranteed by a paid plan.</li>
          </ul>
        </section>

        <div className="sabi-plan-detail-help">
          <MessageCircle size={18} /><span>Need help choosing a plan? <a href="https://wa.me/2348024988555?text=Hello%20Sabi%20team%2C%20please%20help%20me%20choose%20a%20subscription%20plan." target="_blank" rel="noreferrer">Talk to Sabi Support</a></span>
        </div>
      </div>
      <footer className="sabi-plan-detail-footer">Sabi by XTOP · XTOP Retail Technologies</footer>
    </main>
  );
}
