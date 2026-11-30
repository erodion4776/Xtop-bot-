import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const PAYSTACK_SECRET_KEY = Deno.env.get("PAYSTACK_SECRET_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://app.sabibyxtop.com.ng",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const PLANS = {
  GROWTH: { name: "Growth", monthly: 5000, annual: 50000 },
  BUSINESS_PRO: { name: "Business Pro", monthly: 12000, annual: 120000 },
  ENTERPRISE: { name: "Enterprise", monthly: 30000, annual: 300000 },
} as const;

type PaidPlanCode = keyof typeof PLANS;

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(error: string, status = 400) {
  return respond({ success: false, error }, status);
}

async function authenticateOwner(req: Request, tenantId: string) {
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new Error("AUTH_REQUIRED");
  const token = authorization.slice(7).trim();

  const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user) throw new Error("AUTH_REQUIRED");

  const { data: membership, error } = await db
    .from("tenant_members")
    .select("tenant_id")
    .eq("tenant_id", tenantId)
    .eq("user_id", user.id)
    .eq("role", "OWNER")
    .eq("is_active", true)
    .maybeSingle();

  if (error || !membership) throw new Error("OWNER_ACCESS_REQUIRED");
  const { data: tenant, error: tenantError } = await db
    .from("tenants")
    .select("id,is_active,contact_email")
    .eq("id", tenantId)
    .maybeSingle();
  if (tenantError || !tenant || tenant.is_active !== true) throw new Error("TENANT_NOT_FOUND");
  return { ...user, email: user.email || tenant.contact_email || null };
}

async function paystack(path: string, method = "GET", body?: Record<string, unknown>) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok || data.status !== true) {
    console.error("Sabi subscription Paystack request failed", {
      path, status: response.status, message: data?.message || null,
    });
    throw new Error("PAYSTACK_REQUEST_FAILED");
  }
  return data.data;
}

function addPeriod(date: Date, cycle: "monthly" | "annual") {
  const months = cycle === "annual" ? 12 : 1;
  const targetMonth = date.getUTCMonth() + months;
  const firstOfTarget = new Date(Date.UTC(
    date.getUTCFullYear(), targetMonth, 1,
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds(),
  ));
  const lastDay = new Date(Date.UTC(
    firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, 0,
  )).getUTCDate();
  firstOfTarget.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return firstOfTarget;
}

async function initialize(req: Request, body: Record<string, unknown>) {
  const tenantId = String(body.tenant_id || "").trim();
  const planCode = String(body.plan_code || "").trim().toUpperCase() as PaidPlanCode;
  const cycle = String(body.billing_cycle || "").trim().toLowerCase();

  if (!tenantId) throw new Error("TENANT_REQUIRED");
  if (!(planCode in PLANS)) throw new Error("INVALID_PLAN");
  if (cycle !== "monthly" && cycle !== "annual") throw new Error("INVALID_BILLING_CYCLE");

  const user = await authenticateOwner(req, tenantId);
  if (!user.email) throw new Error("EMAIL_REQUIRED");

  const plan = PLANS[planCode];
  const { data: currentSubscription, error: currentError } = await db
    .from("tenant_subscriptions")
    .select("package_code,status,paid_expires_at,trial_expires_at,is_active")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (currentError) throw new Error("SUBSCRIPTION_LOOKUP_FAILED");
  const tier: Record<string, number> = { STARTER: 0, GROWTH: 1, BUSINESS_PRO: 2, ENTERPRISE: 3 };
  const currentCode = String(currentSubscription?.package_code || "STARTER").toUpperCase();
  const currentExpiryValue = currentSubscription?.paid_expires_at || currentSubscription?.trial_expires_at || null;
  const currentExpiry = currentExpiryValue ? new Date(currentExpiryValue).getTime() : null;
  const currentStillPaid = currentSubscription?.is_active === true &&
    ["ACTIVE", "GRACE_PERIOD", "TRIAL"].includes(String(currentSubscription.status || "").toUpperCase()) &&
    (currentExpiry === null || currentExpiry > Date.now());
  if (currentStillPaid && (tier[planCode] ?? 0) < (tier[currentCode] ?? 0)) {
    throw new Error("DOWNGRADE_AT_RENEWAL");
  }
  const amountNgn = cycle === "monthly" ? plan.monthly : plan.annual;
  const reference = `SABI-SUB-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const callbackUrl = new URL("https://app.sabibyxtop.com.ng/plans");
  callbackUrl.searchParams.set("plan", planCode);
  callbackUrl.searchParams.set("subscription_payment", "success");

  const transaction = await paystack("/transaction/initialize", "POST", {
    email: user.email,
    amount: Math.round(amountNgn * 100),
    currency: "NGN",
    reference,
    callback_url: callbackUrl.toString(),
    metadata: {
      platform: "Sabi by XTOP",
      purpose: "merchant_subscription",
      tenant_id: tenantId,
      package_code: planCode,
      package_name: plan.name,
      billing_cycle: cycle,
    },
  });

  const { error: insertError } = await db.from("sabi_subscription_payments").insert({
    tenant_id: tenantId,
    user_id: user.id,
    package_code: planCode,
    package_name: plan.name,
    billing_cycle: cycle,
    amount_ngn: amountNgn,
    currency: "NGN",
    reference,
    status: "PENDING",
    metadata: { paystack_access_code: transaction.access_code || null },
  });

  if (insertError) {
    console.error("Could not save Sabi subscription payment intent", insertError.message);
    throw new Error("PAYMENT_SETUP_FAILED");
  }

  return respond({
    success: true,
    reference,
    authorization_url: transaction.authorization_url,
    amount_ngn: amountNgn,
    package_name: plan.name,
    billing_cycle: cycle,
  });
}

async function verify(req: Request, body: Record<string, unknown>) {
  const tenantId = String(body.tenant_id || "").trim();
  const reference = String(body.reference || "").trim();
  if (!tenantId || !reference) throw new Error("PAYMENT_REFERENCE_REQUIRED");

  const user = await authenticateOwner(req, tenantId);
  const { data: payment, error } = await db
    .from("sabi_subscription_payments")
    .select("id,tenant_id,user_id,package_code,package_name,billing_cycle,amount_ngn,currency,reference,status,paid_at,expires_at")
    .eq("tenant_id", tenantId)
    .eq("user_id", user.id)
    .eq("reference", reference)
    .maybeSingle();

  if (error || !payment) throw new Error("PAYMENT_NOT_FOUND");
  if (payment.status === "PAID") {
    return respond({
      success: true, verified: true, already_activated: true,
      package_code: payment.package_code, expires_at: payment.expires_at,
    });
  }
  if (payment.status !== "PENDING") throw new Error("PAYMENT_NOT_PENDING");

  const transaction = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  const expectedKobo = Math.round(Number(payment.amount_ngn) * 100);
  if (
    transaction.status !== "success" ||
    String(transaction.reference) !== reference ||
    Number(transaction.amount) !== expectedKobo ||
    String(transaction.currency).toUpperCase() !== "NGN"
  ) {
    throw new Error("PAYMENT_NOT_CONFIRMED");
  }

  const paidAt = new Date(transaction.paid_at || transaction.transaction_date || Date.now());
  if (!Number.isFinite(paidAt.getTime())) throw new Error("INVALID_PAYMENT_DATE");
  const expiresAt = addPeriod(paidAt, payment.billing_cycle as "monthly" | "annual");
  const plan = PLANS[payment.package_code as PaidPlanCode];
  if (!plan) throw new Error("INVALID_PLAN");

  const { data: activation, error: activationError } = await db.rpc("activate_sabi_subscription", {
    p_payment_id: payment.id,
    p_paid_at: paidAt.toISOString(),
    p_transaction_id: String(transaction.id),
    p_expires_at: expiresAt.toISOString(),
    p_monthly_fee_ngn: plan.monthly,
    p_billing_cycle: payment.billing_cycle,
    p_paid_amount_ngn: Number(payment.amount_ngn),
  });

  if (activationError || !activation?.success) {
    console.error("Sabi subscription activation failed", activationError?.message || activation);
    throw new Error("SUBSCRIPTION_ACTIVATION_FAILED");
  }

  return respond({
    success: true,
    verified: true,
    package_code: payment.package_code,
    package_name: payment.package_name,
    billing_cycle: payment.billing_cycle,
    amount_ngn: payment.amount_ngn,
    paid_at: paidAt.toISOString(),
    expires_at: expiresAt.toISOString(),
  });
}

async function activateStarter(req: Request, body: Record<string, unknown>) {
  const tenantId = String(body.tenant_id || "").trim();
  if (!tenantId) throw new Error("TENANT_REQUIRED");
  await authenticateOwner(req, tenantId);
  const { data, error } = await db.rpc("activate_sabi_starter", { p_tenant_id: tenantId });
  if (error || !data?.success) {
    const activationMessage = error?.message || "";
    console.error("Sabi Starter activation failed", activationMessage || data);
    if (activationMessage.includes("ACTIVE_PAID_SUBSCRIPTION_EXISTS")) {
      throw new Error("ACTIVE_PAID_SUBSCRIPTION_EXISTS");
    }
    throw new Error("SUBSCRIPTION_ACTIVATION_FAILED");
  }
  return respond({ success: true, package_code: "STARTER", package_name: "Starter" });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Method not allowed.", 405);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY || !PAYSTACK_SECRET_KEY) {
    return fail("Subscription payment service is not configured.", 500);
  }

  try {
    const body = await req.json();
    const action = String(body.action || "");
    if (action === "initialize") return await initialize(req, body);
    if (action === "verify") return await verify(req, body);
    if (action === "activate_starter") return await activateStarter(req, body);
    return fail("Unknown action.", 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const errors: Record<string, string> = {
      AUTH_REQUIRED: "Please log in again before checking out.",
      OWNER_ACCESS_REQUIRED: "Only the merchant account owner can change the subscription.",
      TENANT_REQUIRED: "Merchant workspace is required.",
      TENANT_NOT_FOUND: "Merchant workspace was not found or is inactive.",
      EMAIL_REQUIRED: "Your account needs an email address before Paystack checkout.",
      INVALID_PLAN: "Select a valid Sabi plan.",
      INVALID_BILLING_CYCLE: "Select monthly or annual billing.",
      PAYMENT_SETUP_FAILED: "We could not prepare your checkout. Please try again.",
      PAYMENT_REFERENCE_REQUIRED: "Payment reference is missing.",
      PAYMENT_NOT_FOUND: "This payment reference does not belong to your merchant account.",
      PAYMENT_NOT_PENDING: "This payment is not awaiting confirmation.",
      PAYMENT_NOT_CONFIRMED: "Paystack has not confirmed the full payment. Your plan has not been changed.",
      INVALID_PAYMENT_DATE: "Paystack returned an invalid payment date.",
      SUBSCRIPTION_ACTIVATION_FAILED: "Payment was verified, but Sabi could not activate the plan. Contact support with your payment reference.",
      DOWNGRADE_AT_RENEWAL: "Downgrades take effect at the next renewal. Your current plan remains active until then; contact Sabi Support to schedule the change.",
      ACTIVE_PAID_SUBSCRIPTION_EXISTS: "Your current paid or trial plan is still active. You cannot switch to Starter before it ends.",
      SUBSCRIPTION_LOOKUP_FAILED: "We could not check your current plan. Please refresh and try again.",
      PAYSTACK_REQUEST_FAILED: "Paystack is temporarily unavailable. Please try again.",
    };
    const status = message === "AUTH_REQUIRED" ? 401 :
      message === "OWNER_ACCESS_REQUIRED" ? 403 :
      message === "PAYMENT_NOT_FOUND" || message === "TENANT_NOT_FOUND" ? 404 :
      message === "PAYSTACK_REQUEST_FAILED" ? 502 : 400;
    console.error("Sabi subscription checkout error:", message);
    return fail(errors[message] || "Unable to complete the subscription request.", status);
  }
});
