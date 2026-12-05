
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  MessageSquare,
  BarChart3,
  Settings,
  Menu,
  X,
  LogOut,
  Bot,
  BrainCircuit,
  Send,
  Headset,
  Mail,
  Store,
  CreditCard
} from "lucide-react";

import Auth from "./Auth";
import Products from "./Products";
import Orders from "./Orders";
import SettingsPage from "./Settings";
import SubscriptionPage from "./Subscription";
import AICreditOverview from "./AICreditOverview";
import PlanDetailsPage from "./PlanDetails";
import Inbox from "./Inbox";
import Analytics from "./Analytics";
import Newsletter from "./Newsletter";
import PublicProduct from "./PublicProduct";
import PublicStorefront from "./PublicStorefront";
import PublicNewsletter from "./PublicNewsletter";
import SabiAI from "./SabiAI";
import MerchantWebsite from "./MerchantWebsite";
import SabiTraining from "./SabiTraining";
import SabiAIPortal from "./SabiAIPortal";
import Landing from "./Landing";
import MarketplaceCart from "./MarketplaceCart";
import SuperAdmin from "./SuperAdmin";
import { supabase } from "./lib/supabase";

const navigation = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "My Website", icon: Store },
  { label: "Sabi AI", icon: Bot },
  { label: "Train Sabi", icon: BrainCircuit },
  { label: "Subscription", icon: CreditCard },
  { label: "Products", icon: Package },
  { label: "Orders", icon: ShoppingCart },
  { label: "Customer Service", icon: MessageSquare },
  { label: "Analytics", icon: BarChart3 },
  { label: "Newsletter", icon: Mail },
  { label: "Settings", icon: Settings }
];

const LOGO_URL =
  "https://i.ibb.co/N2b6rJnY/Untitled-design-20261030-044935-0000.png";

async function readEdgeFunctionErrorPayload(error: unknown): Promise<Record<string, unknown> | null> {
  const context = (error as { context?: unknown } | null)?.context as
    | { json?: () => Promise<unknown> }
    | undefined;
  if (!context || typeof context.json !== "function") return null;
  try {
    const body = await context.json();
    return body && typeof body === "object" ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [tenantId, setTenantId] = useState("");
  const [registrationError, setRegistrationError] = useState("");
  const [registrationRetry, setRegistrationRetry] = useState(0);
  const [registrationOwnerName, setRegistrationOwnerName] = useState("");
  const [registrationBusinessName, setRegistrationBusinessName] = useState("");
  const [registrationPersonalWhatsApp, setRegistrationPersonalWhatsApp] = useState("");
  const [submittingMerchantDetails, setSubmittingMerchantDetails] = useState(false);
  const [planRouteCode, setPlanRouteCode] = useState(() => new URLSearchParams(window.location.search).get("plan"));

  const registeredUser = useRef("");
  const authUserId = useRef("");

  const query = new URLSearchParams(window.location.search);

  useEffect(() => {
    const syncPlanRoute = () => setPlanRouteCode(new URLSearchParams(window.location.search).get("plan"));
    window.addEventListener("popstate", syncPlanRoute);
    return () => window.removeEventListener("popstate", syncPlanRoute);
  }, []);
  const hostname = window.location.hostname.toLowerCase();
  const hostnameParts = hostname.split(".");
  const subdomain = hostname.endsWith(".sabibyxtop.com.ng") ? hostname.slice(0, -".sabibyxtop.com.ng".length) : "";
  const reservedStoreSubdomains = new Set(["www", "app", "discover", "ai", "admin", "connect", "engr", "r", "mail", "api", "status", "help", "support", "auth", "assets"]);
  const isMerchantStoreHost = hostnameParts.length === 3 && Boolean(subdomain) && !reservedStoreSubdomains.has(subdomain);
  const merchantStoreSlug = isMerchantStoreHost ? subdomain : "";
  const isDashboardHost = hostname === "app.sabibyxtop.com.ng";
  const isPrimarySiteHost = hostname === "sabibyxtop.com.ng" || hostname === "www.sabibyxtop.com.ng";
  const isPlanDetailsPage = (isDashboardHost || isPrimarySiteHost) && (window.location.pathname.replace(/\/+$/, "") === "/plans" || Boolean(planRouteCode));
  const isDiscoverPage = hostname === "discover.sabibyxtop.com.ng" || window.location.pathname === "/discover" || query.get("cart") === "1";
  const isMarketplaceCartPage = isDiscoverPage && query.get("cart") === "1";
  const isSuperAdminHost = hostname === "admin.sabibyxtop.com.ng";
  const isConnectPortalHost = hostname === "connect.sabibyxtop.com.ng";
  const isEngrPortalHost = hostname === "engr.sabibyxtop.com.ng";
  const isDedicatedPortalHost = isConnectPortalHost || isEngrPortalHost;
  const isPublicProductPage = query.has("product");
  const isPublicStorefrontPage = query.has("store") || (Boolean(merchantStoreSlug) && !query.has("product") && !query.has("newsletter") && query.get("cart") !== "1");
  const isPublicNewsletterPage = query.has("newsletter");
  // The owner portal is available on its dedicated hostname and on the
  // protected /super-admin path for setup and recovery.
  const isSuperAdminPage =
    isSuperAdminHost ||
    window.location.pathname.replace(/\/+$/, "") === "/super-admin";
  const isPasswordRecovery = query.get("recovery") === "1";
  const isSabiAIPage = hostname === "ai.sabibyxtop.com.ng" || query.get("ai") === "1";
  const isMarketingPage =
    !isDashboardHost &&
    !isMerchantStoreHost &&
    !isSuperAdminHost &&
    !isDedicatedPortalHost &&
    window.location.pathname === "/" &&
    !query.has("login") &&
    !query.has("plan") &&
    !isSabiAIPage &&
    !query.has("signup") &&
    !isPasswordRecovery &&
    !query.has("session_token") &&
    !isPublicProductPage &&
    !isPublicNewsletterPage &&
    !isDiscoverPage;

  const registrationToken = new URLSearchParams(
    window.location.search
  ).get("session_token")?.trim() || "";

  useEffect(() => {
    if (isPublicProductPage || isPublicStorefrontPage || isPublicNewsletterPage || isMarketingPage || isDiscoverPage || isDedicatedPortalHost || isSabiAIPage) return;

    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;

      if (error) {
        setRegistrationError(error.message);
      }

      authUserId.current = data.session?.user?.id || "";
      setSession(data.session);
      setCheckingSession(false);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!mounted) return;

      const nextUserId = newSession?.user?.id || "";

      // Token refreshes and repeated INITIAL_SESSION events for the same
      // user must not clear an already loaded merchant workspace.
      if (authUserId.current !== nextUserId) {
        authUserId.current = nextUserId;
        setTenantId("");
        setRegistrationError("");
        setRegistrationOwnerName("");
        setRegistrationBusinessName("");
        setRegistrationPersonalWhatsApp("");
        setRegistering(false);
        registeredUser.current = "";
      }

      setSession(newSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [isPublicProductPage, isPublicStorefrontPage, isPublicNewsletterPage, isMarketingPage, isDiscoverPage, isDedicatedPortalHost, isPasswordRecovery, isSabiAIPage]);

  useEffect(() => {
    if (isPublicProductPage || isPublicStorefrontPage || isPublicNewsletterPage || isMarketingPage || isDiscoverPage || isSuperAdminPage || isDedicatedPortalHost || isPasswordRecovery || isSabiAIPage) return;

    if (!session?.user?.id) {
      setTenantId("");
      setRegistering(false);
      return;
    }

    const userId = session.user.id;

    if (registeredUser.current === userId) return;

    let cancelled = false;

    async function registerMerchant() {
      setRegistering(true);
      setRegistrationError("");

      if (cancelled) return;

      const { data, error } = await supabase.functions.invoke(
        "merchant-register",
        {
          body: {
            session_token: registrationToken || null
          }
        }
      );

      if (cancelled) return;

      const errorPayload = error ? await readEdgeFunctionErrorPayload(error) : null;
      if (cancelled) return;
      const responseData = data || errorPayload;
      if (error || !responseData?.success || !responseData?.tenant_id) {
        registeredUser.current = "";

        setRegistrationError(
          String(responseData?.error || error?.message || "Unable to load your merchant workspace.")
        );

        setRegistering(false);
        return;
      }

      registeredUser.current = userId;
      setTenantId(String(responseData.tenant_id));
      setRegistering(false);
    }

    registerMerchant();

    return () => {
      cancelled = true;
    };
  }, [
    session?.user?.id,
    registrationRetry,
    isPublicProductPage,
    isPublicStorefrontPage,
    isPublicNewsletterPage,
    isMarketingPage,
    isDiscoverPage,
    isSuperAdminPage,
    isDedicatedPortalHost,
    registrationToken,
    isPasswordRecovery,
    isSabiAIPage
  ]);

  useEffect(() => {
    if (!session?.user?.id || !/registration details are incomplete|owner name and business name/i.test(registrationError)) return;
    const metadata = session.user.user_metadata || {};
    setRegistrationOwnerName((current) =>
      current || String(metadata.owner_name || metadata.full_name || metadata.name || "")
    );
  }, [session?.user?.id, registrationError]);

  async function refreshSession() {
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
  }

  async function logout() {
    await supabase.auth.signOut();
    setSession(null);
    setTenantId("");
    setRegistrationError("");
    setRegistrationOwnerName("");
    setRegistrationBusinessName("");
    setRegistrationPersonalWhatsApp("");
    authUserId.current = "";
    registeredUser.current = "";
  }

  async function completeMerchantRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentUserId = session?.user?.id || "";
    if (!currentUserId) {
      setRegistrationError("Sign in before completing your merchant registration.");
      return;
    }
    const ownerName = registrationOwnerName.trim();
    const businessName = registrationBusinessName.trim();
    const personalWhatsApp = registrationPersonalWhatsApp.replace(/\D/g, "");
    if (!ownerName || !businessName) {
      setRegistrationError("Enter the owner's full name and business name.");
      return;
    }
    if (personalWhatsApp && personalWhatsApp.length < 10) {
      setRegistrationError("Enter a valid personal WhatsApp number or leave it blank.");
      return;
    }

    setSubmittingMerchantDetails(true);
    setRegistrationError("");
    try {
      const { data, error } = await supabase.functions.invoke("merchant-register", {
        body: {
          session_token: registrationToken || null,
          owner_name: ownerName,
          business_name: businessName,
          personal_whatsapp: personalWhatsApp || null,
        },
      });
      if (authUserId.current !== currentUserId) return;
      const errorPayload = error ? await readEdgeFunctionErrorPayload(error) : null;
      if (authUserId.current !== currentUserId) return;
      const responseData = data || errorPayload;
      if (error || !responseData?.success || !responseData?.tenant_id) {
        setRegistrationError(String(responseData?.error || error?.message || "We could not finish creating your merchant workspace. Please try again."));
        return;
      }
      registeredUser.current = currentUserId;
      setTenantId(String(responseData.tenant_id));
      setRegistrationError("");
      setRegistering(false);
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("signup");
      nextUrl.searchParams.delete("session_token");
      window.history.replaceState({}, document.title, nextUrl.pathname + nextUrl.search + nextUrl.hash);
    } catch (cause) {
      setRegistrationError(cause instanceof Error ? cause.message : "We could not finish creating your merchant workspace.");
    } finally {
      setSubmittingMerchantDetails(false);
    }
  }

  if (isSabiAIPage) {
    return <SabiAIPortal />;
  }

  if (isConnectPortalHost) {
    if (window.location.pathname !== "/connect-whatsapp.html") {
      window.location.replace(`/connect-whatsapp.html${window.location.search}`);
    }
    return null;
  }

  if (isEngrPortalHost) {
    if (window.location.pathname !== "/engr-ero-portal.html") {
      window.location.replace(`/engr-ero-home.html${window.location.search}`);
    }
    return null;
  }

  if (isPublicProductPage) {
    return <PublicProduct />;
  }

  if (isPublicStorefrontPage) {
    return <PublicStorefront />;
  }

  if (isPublicNewsletterPage) {
    return <PublicNewsletter />;
  }

  if (isDiscoverPage) {
    return isMarketplaceCartPage ? <MarketplaceCart /> : <DiscoverPaused />;
  }

  if (isMarketingPage) {
    return <Landing />;
  }

  if (checkingSession) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h2>Loading Sabi...</h2>
          <p>Checking your account.</p>
        </div>
      </div>
    );
  }

  if (isPasswordRecovery) {
    return <Auth onAuthenticated={refreshSession} isPasswordRecovery />;
  }

  if (!session) {
    return <Auth onAuthenticated={refreshSession} />;
  }

  if (isSuperAdminPage) {
    return <SuperAdmin email={session.user.email || ""} onLogout={logout} />;
  }

  if (registering || (!tenantId && !registrationError)) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <img
            className="workspace-loading-logo"
            src={LOGO_URL}
            alt="Sabi by XTOP"
          />
          <h2>Preparing your workspace</h2>
          <p>Setting up your merchant workspace.</p>
        </div>
      </div>
    );
  }

  if (registrationError) {
    const missingBusinessDetails = /registration details are incomplete|owner name and business name/i.test(registrationError);
    const showMerchantDetailsForm = missingBusinessDetails ||
      Boolean(registrationOwnerName.trim() && registrationBusinessName.trim());
    return (
      <div className="auth-page">
        <div className="auth-card">
          {showMerchantDetailsForm ? (
            <>
              <h2>Complete your merchant registration</h2>
              <div className="auth-notice">
                <strong>Use your existing Sabi login.</strong>
                <p>Your Sabi AI account can also have a merchant workspace. You are signed in as <strong>{session?.user?.email || "your account"}</strong>. Enter your business details below; you do not need a second email account.</p>
              </div>
              <form onSubmit={completeMerchantRegistration}>
                <label>Owner's full name *</label>
                <input
                  value={registrationOwnerName}
                  onChange={(event) => setRegistrationOwnerName(event.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                  maxLength={120}
                  required
                />
                <label>Business name *</label>
                <input
                  value={registrationBusinessName}
                  onChange={(event) => setRegistrationBusinessName(event.target.value)}
                  placeholder="Your business name"
                  maxLength={160}
                  required
                />
                <label>Personal WhatsApp number (optional)</label>
                <input
                  type="tel"
                  value={registrationPersonalWhatsApp}
                  onChange={(event) => setRegistrationPersonalWhatsApp(event.target.value)}
                  placeholder="e.g. 08012345678"
                  autoComplete="tel"
                />
                {!missingBusinessDetails && registrationError && (
                  <div className="auth-message" role="alert">{registrationError}</div>
                )}
                <button className="auth-submit" type="submit" disabled={submittingMerchantDetails}>
                  {submittingMerchantDetails ? "Creating your workspace…" : "Complete merchant registration"}
                </button>
              </form>
            </>
          ) : (
            <>
              <h2>Workspace setup issue</h2>
              <div className="auth-message" role="alert">{registrationError}</div>
              <button
                className="auth-submit"
                onClick={() => {
                  registeredUser.current = "";
                  setRegistrationError("");
                  setTenantId("");
                  setRegistering(true);
                  setRegistrationRetry((value) => value + 1);
                }}
              >
                Try again
              </button>
            </>
          )}
          <button className="forgot-password" onClick={logout}>
            Log out
          </button>
        </div>
      </div>
    );
  }

  if (isPlanDetailsPage) {
    return <PlanDetailsPage tenantId={tenantId} planCode={planRouteCode || query.get("plan") || "STARTER"} />;
  }

  return (
    <Dashboard
      tenantId={tenantId}
      email={session.user.email || ""}
      onLogout={logout}
    />
  );
}

function Dashboard({
  tenantId,
  email,
  onLogout
}: {
  tenantId: string;
  email: string;
  onLogout: () => void;
}) {
  const validPages = navigation.map((item) => item.label);
  const pageStorageKey = `sabi:merchant:last-page:${tenantId}`;

  const [activePage, setActivePage] = useState(() => {
    try {
      const savedPage = window.localStorage.getItem(pageStorageKey);
      return savedPage && validPages.includes(savedPage)
        ? savedPage
        : "Overview";
    } catch {
      return "Overview";
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [merchantStoreSlug, setMerchantStoreSlug] = useState("");
  const [merchantStoreName, setMerchantStoreName] = useState("");
  const [storeLinkCopied, setStoreLinkCopied] = useState(false);
  const merchantStoreUrl = merchantStoreSlug
    ? `https://${merchantStoreSlug}.sabibyxtop.com.ng`
    : "";

  useEffect(() => {
    let cancelled = false;

    async function loadMerchantStoreLink() {
      const { data, error } = await supabase.functions.invoke(
        "xtop-dashboard?action=merchant-profile",
        { method: "GET" }
      );

      if (cancelled) return;

      if (!error && data && !data.error) {
        setMerchantStoreSlug(
          typeof data.slug === "string" ? data.slug.trim() : ""
        );
        setMerchantStoreName(
          typeof data.business_name === "string" ? data.business_name : ""
        );
      }
    }

    if (tenantId) {
      // XTOP's original platform tenant has the canonical storefront slug "xtop".
      // Set it immediately so an old cached/profile response cannot keep showing
      // the retired long slug in the merchant dashboard.
      if (tenantId === "00000000-0000-0000-0000-000000000001") {
        setMerchantStoreSlug("xtop");
        setMerchantStoreName("XTOP Retail Technologies");
      }
      loadMerchantStoreLink();
    } else {
      setMerchantStoreSlug("");
      setMerchantStoreName("");
    }

    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  async function copyMerchantStoreLink() {
    if (!merchantStoreUrl) return;

    try {
      await navigator.clipboard.writeText(merchantStoreUrl);
      setStoreLinkCopied(true);
      window.setTimeout(() => setStoreLinkCopied(false), 2200);
    } catch {
      window.prompt("Copy your store link:", merchantStoreUrl);
    }
  }

  // Remember the last page separately for each merchant workspace.
  useEffect(() => {
    if (!tenantId || !validPages.includes(activePage)) return;

    try {
      window.localStorage.setItem(pageStorageKey, activePage);
    } catch {
      // The dashboard remains usable when browser storage is unavailable.
    }
  }, [activePage, pageStorageKey, tenantId]);

  const [overviewStats, setOverviewStats] = useState({
    orders: 0,
    products: 0,
    whatsappConnected: false
  });

  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadOverviewStats() {
      setStatsLoading(true);

      const [
        ordersResult,
        productsResult,
        whatsappResult
      ] = await Promise.all([
        supabase
          .from("tenant_orders")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId),

        supabase
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId),

        supabase.functions.invoke(
          "xtop-dashboard?action=whatsapp-status",
          { body: {} }
        )
      ]);

      if (cancelled) return;

      setOverviewStats({
        orders: ordersResult.error ? 0 : ordersResult.count || 0,
        products: productsResult.error ? 0 : productsResult.count || 0,
        // WhatsApp account rows are intentionally protected by service-role-only
        // RLS. Read connection status through the authenticated dashboard
        // endpoint, just like the Settings page does.
        whatsappConnected:
          !whatsappResult.error &&
          whatsappResult.data?.connected === true
      });

      setStatsLoading(false);
    }

    loadOverviewStats();

    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenuOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <img
            className="brand-logo"
            src={LOGO_URL}
            alt="Sabi by XTOP"
          />

          <div>
            <strong>Sabi</strong>
            <span>by XTOP</span>
          </div>

          <button
            className="mobile-close"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>

        <div className="workspace-label">MERCHANT WORKSPACE</div>

        <nav>
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${
                activePage === label ? "active" : ""
              }`}
              onClick={() => {
                setActivePage(label);
                setMobileMenuOpen(false);
              }}
            >
              <Icon size={19} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="plan-card">
            <span>YOUR BUSINESS</span>
            <strong>Merchant workspace</strong>
            <small>Manage your website, shop and AI</small>
          </div>

          <div className="sidebar-footer">
            XTOP Retail Technologies
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <button
          className="mobile-overlay"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
        />
      )}

      <main className="main-area">
        <header className="topbar">
          <button
            className="menu-toggle"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={22} />
          </button>

          <div className="breadcrumb">
            <span>Workspace</span>
            <span>/</span>
            <strong>{activePage}</strong>
          </div>

          <div className="topbar-right">
            <span className="connection-status">
              <span className="status-dot" />
              Account connected
            </span>

            <div className="avatar">
              {email.charAt(0).toUpperCase() || "S"}
            </div>

            <button
              className="logout-button"
              onClick={onLogout}
              title="Log out"
              aria-label="Log out"
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <section className="page-content">
          <div className="welcome-section">
            <div>
              <p className="eyebrow">SABI MERCHANT CENTRE</p>
              <h1>{activePage}</h1>
              <p className="welcome-description">
                Manage your business and WhatsApp commerce from one place.
              </p>
            </div>

            <img
              className="welcome-logo"
              src={LOGO_URL}
              alt="Sabi by XTOP"
            />
          </div>

          <div
            className="panel"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
              marginBottom: 20,
              padding: 18,
              border: "1px solid #cfe5d8",
              background: "linear-gradient(135deg, #f0faf4, #ffffff)"
            }}
          >
            <div style={{ minWidth: 0, flex: "1 1 240px" }}>
              <p className="eyebrow" style={{ margin: "0 0 6px", color: "#145c3b" }}>
                YOUR ONLINE STORE
              </p>
              <h2 style={{ margin: "0 0 6px", fontSize: 18 }}>
                {merchantStoreName || "Your Sabi storefront"}
              </h2>
              {merchantStoreUrl ? (
                <a
                  href={merchantStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: "#145c3b",
                    fontWeight: 700,
                    overflowWrap: "anywhere"
                  }}
                >
                  {merchantStoreUrl}
                </a>
              ) : (
                <p style={{ margin: 0, color: "#64748b", fontSize: 13 }}>
                  Your store link is being loaded. Refresh the dashboard if it does not appear.
                </p>
              )}
              <p style={{ margin: "7px 0 0", color: "#64748b", fontSize: 12 }}>
                Share this link with customers so they can browse your products.
              </p>
            </div>
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={!merchantStoreUrl}
                onClick={copyMerchantStoreLink}
                style={{
                  border: 0,
                  borderRadius: 9,
                  padding: "11px 15px",
                  background: "#145c3b",
                  color: "#fff",
                  fontWeight: 700,
                  cursor: merchantStoreUrl ? "pointer" : "not-allowed",
                  opacity: merchantStoreUrl ? 1 : 0.55
                }}
              >
                {storeLinkCopied ? "Copied!" : "Copy Store Link"}
              </button>
              <a
                href={merchantStoreUrl || "#"}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!merchantStoreUrl}
                onClick={(event) => {
                  if (!merchantStoreUrl) event.preventDefault();
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  border: "1px solid #145c3b",
                  borderRadius: 9,
                  padding: "10px 14px",
                  color: "#145c3b",
                  fontWeight: 700,
                  textDecoration: "none",
                  opacity: merchantStoreUrl ? 1 : 0.55
                }}
              >
                <Store size={17} /> View Store ↗
              </a>
            </div>
          </div>

          {activePage === "My Website" ? (
            <MerchantWebsite onGoSettings={() => setActivePage("Settings")} />
          ) : activePage === "Sabi AI" ? (
            <SabiAI tenantId={tenantId} />
          ) : activePage === "Train Sabi" ? (
            <SabiTraining tenantId={tenantId} />
          ) : activePage === "Products" ? (
            <Products tenantId={tenantId} />
          ) : activePage === "Orders" ? (
            <Orders tenantId={tenantId} />
          ) : activePage === "Settings" ? (
            <SettingsPage tenantId={tenantId} />
          ) : activePage === "Subscription" ? (
            <SubscriptionPage tenantId={tenantId} />
          ) : activePage === "Customer Service" ? (
            <Inbox />
          ) : activePage === "Analytics" ? (
            <Analytics />
          ) : activePage === "Newsletter" ? (
            <Newsletter tenantId={tenantId} />
          ) : activePage === "Overview" ? (
            <>
              <AICreditOverview tenantId={tenantId} onViewPlan={() => setActivePage("Subscription")} />
              <div className="stats-grid">
                <div className="stat-card">
                  <span>Total orders</span>
                  <strong>
                    {statsLoading ? "…" : overviewStats.orders}
                  </strong>
                  <small>Orders received</small>
                </div>

                <div className="stat-card">
                  <span>Products</span>
                  <strong>
                    {statsLoading ? "…" : overviewStats.products}
                  </strong>
                  <small>Products listed</small>
                </div>

                <div className="stat-card">
                  <span>WhatsApp status (optional)</span>
                  <strong className="status-text">
                    {statsLoading
                      ? "Checking..."
                      : overviewStats.whatsappConnected
                        ? "Connected"
                        : "Not connected"}
                  </strong>
                  <small>
                    {overviewStats.whatsappConnected
                      ? "Connected; not required for Sabi sales"
                      : "Your AI shop assistant works without it"}
                  </small>
                </div>
              </div>

              <div className="content-grid">
                <div className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Get started with Sabi</h2>
                      <p>Set up your merchant workspace.</p>
                    </div>
                  </div>

                  <div className="setup-list">
                    <div className="setup-item">
                      <span className="setup-number">1</span>
                      <div>
                        <strong>Add and publish your products</strong>
                        <p>Use accurate descriptions, prices and stock. Your AI shop assistant learns from this catalogue.</p>
                      </div>
                      <span className="setup-state">{overviewStats.products > 0 ? "Started" : "Pending"}</span>
                    </div>

                    <div className="setup-item">
                      <span className="setup-number">2</span>
                      <div>
                        <strong>Introduce customers to your AI shop assistant</strong>
                        <p>Let customers ask questions, understand products and get recommendations before ordering.</p>
                      </div>
                      <span className="setup-state">{overviewStats.products > 0 ? "Ready" : "After products"}</span>
                    </div>

                    <div className="setup-item">
                      <span className="setup-number">3</span>
                      <div>
                        <strong>Receive your first order</strong>
                        <p>Manage customer orders in one place.</p>
                      </div>
                      <span className="setup-state">{overviewStats.orders > 0 ? "Received" : "Pending"}</span>
                    </div>
                  </div>
                </div>

                <div className="panel quick-panel">
                  <h2>Quick actions</h2>
                  <p>Common merchant tasks.</p>

                  <button onClick={() => setActivePage("Products")}>
                    <Package size={18} />
                    Add a product
                  </button>

                  <button onClick={() => setActivePage("Orders")}>
                    <ShoppingCart size={18} />
                    View orders
                  </button>
                  {merchantStoreSlug && <a href={`https://ai.sabibyxtop.com.ng/?shop=${encodeURIComponent(merchantStoreSlug)}`} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", boxSizing: "border-box", padding: "12px 14px", marginTop: 8, borderRadius: 10, background: "#edf5e9", color: "#245d39", fontWeight: 700, textDecoration: "none" }}>
                    <Bot size={18} /> Preview my AI shop assistant
                  </a>}
                  <a href="https://discover.sabibyxtop.com.ng" target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", boxSizing: "border-box", padding: "12px 14px", marginTop: 8, borderRadius: 10, background: "#e8f4ee", color: "#145c3b", fontWeight: 700, textDecoration: "none" }}>
                    <Store size={18} /> Open Sabi Discover <span style={{ marginLeft: "auto" }}>↗</span>
                  </a>
                </div>
              </div>
            </>
          ) : (
            <div className="panel placeholder-panel">
              <div className="placeholder-icon">
                {activePage === "Customer Service" && <MessageSquare size={28} />}
                {activePage === "Analytics" && <BarChart3 size={28} />}
              </div>

              <h2>{activePage}</h2>

              <p>
                This section is part of the Sabi merchant dashboard build.
                We will connect it to your Supabase backend.
              </p>

              <span className="coming-soon">Under development</span>
            </div>
          )}
        </section>
      </main>
      <SupportChat tenantId={tenantId} />
    </div>
  );
}


function SupportChat({ tenantId }: { tenantId: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Array<{ id?: string; sender_role: string; content: string; created_at?: string }>>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadHistory() {
    setLoading(true);
    setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-support", {
      body: { action: "history", tenant_id: tenantId }
    });
    if (invokeError || !data?.success) {
      setError(data?.error || invokeError?.message || "Unable to open Sabi Support.");
    } else {
      setMessages(data.messages || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (open && tenantId) loadHistory();
  }, [open, tenantId]);

  async function sendMessage() {
    const message = draft.trim();
    if (!message || loading) return;
    setDraft("");
    setLoading(true);
    setError("");
    setMessages((current) => [...current, { sender_role: "merchant", content: message }]);
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-support", {
      body: { action: "send", tenant_id: tenantId, message }
    });
    if (invokeError || !data?.success) {
      setError(data?.error || invokeError?.message || "Message could not be sent.");
    } else if (data.reply) {
      setMessages((current) => [...current, data.reply]);
    }
    setLoading(false);
  }

  return (
    <>
      {open && (
        <section style={{ position: "fixed", zIndex: 10000, right: 18, bottom: 88, width: "min(370px, calc(100vw - 28px))", height: "min(540px, calc(100vh - 120px))", background: "#fff", border: "1px solid #e5e7eb", borderRadius: 18, boxShadow: "0 18px 55px rgba(15,23,42,.22)", display: "flex", flexDirection: "column", overflow: "hidden", color: "#172033" }} aria-label="Sabi Help and Support">
          <header style={{ padding: "14px 16px", background: "#123d32", color: "#fff", display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 36, height: 36, borderRadius: 12, background: "rgba(255,255,255,.15)", display: "grid", placeItems: "center" }}><Bot size={21} /></span>
            <div style={{ flex: 1 }}>
              <strong style={{ display: "block", fontSize: 14 }}>Sabi Help &amp; Support</strong>
              <small style={{ opacity: .82 }}>AI assistant · Platform support</small>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close support" style={{ border: 0, background: "transparent", color: "#fff", padding: 6 }}><X size={20} /></button>
          </header>
          <div style={{ padding: 14, background: "#f8fafc", flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ alignSelf: "flex-start", maxWidth: "92%", background: "#fff", border: "1px solid #e5e7eb", borderRadius: "4px 14px 14px 14px", padding: "10px 12px", fontSize: 13, lineHeight: 1.5 }}>
              Hello! I’m Sabi Support. Ask me about your merchant dashboard, products, orders, WhatsApp setup or payments. I’ll use your workspace information where available.
            </div>
            {messages.map((item, index) => (
              <div key={item.id || index} style={{ alignSelf: item.sender_role === "merchant" ? "flex-end" : "flex-start", maxWidth: "92%", background: item.sender_role === "merchant" ? "#dff4e9" : "#fff", border: "1px solid #e5e7eb", borderRadius: item.sender_role === "merchant" ? "14px 4px 14px 14px" : "4px 14px 14px 14px", padding: "10px 12px", fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {item.content.replace(/\\s+(?=\\d+\\.\\s)/g, "\
").split("\
").map((line, lineIndex, allLines) => (
                  <span key={lineIndex}>
                    {line}
                    {lineIndex < allLines.length - 1 && <br />}
                  </span>
                ))}
              </div>
            ))}
            {loading && <small style={{ color: "#64748b" }}>Sabi Support is working…</small>}
            {error && <div role="alert" style={{ color: "#b42318", fontSize: 12 }}>{error}</div>}
          </div>
          <form onSubmit={(event) => { event.preventDefault(); sendMessage(); }} style={{ display: "flex", gap: 8, padding: 12, borderTop: "1px solid #e5e7eb", background: "#fff" }}>
            <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Type your message…" maxLength={3000} aria-label="Message Sabi Support" style={{ minWidth: 0, flex: 1, border: "1px solid #d1d5db", borderRadius: 12, padding: "11px 12px", fontSize: 13, outline: "none" }} />
            <button type="submit" disabled={!draft.trim() || loading} aria-label="Send message" style={{ width: 42, border: 0, borderRadius: 12, background: "#123d32", color: "#fff", display: "grid", placeItems: "center", opacity: !draft.trim() || loading ? .5 : 1 }}><Send size={17} /></button>
          </form>
        </section>
      )}
      <button onClick={() => setOpen((value) => !value)} aria-label="Open Sabi Help and Support" title="Sabi Help & Support" style={{ position: "fixed", zIndex: 10001, right: 20, bottom: 20, width: 58, height: 58, borderRadius: 50, border: 0, background: "#123d32", color: "#fff", boxShadow: "0 8px 24px rgba(15,23,42,.25)", display: "grid", placeItems: "center", cursor: "pointer" }}>
        {open ? <X size={24} /> : <Headset size={25} />}
      </button>
    </>
  );
}


function DiscoverPaused() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f5f7f6", color: "#183329", fontFamily: "Inter, Arial, sans-serif" }}>
      <section style={{ width: "100%", maxWidth: 520, padding: 30, borderRadius: 18, background: "#fff", border: "1px solid #e2ebe5", textAlign: "center", boxShadow: "0 14px 40px rgba(16,43,35,.08)" }}>
        <img src={LOGO_URL} alt="Sabi by XTOP" style={{ width: 64, height: 64, objectFit: "contain", marginBottom: 14 }} />
        <p style={{ color: "#176b4b", fontWeight: 800, letterSpacing: 1.3, fontSize: 11 }}>SABI BY XTOP</p>
        <h1 style={{ fontSize: 25, margin: "10px 0" }}>Discover is temporarily on hold</h1>
        <p style={{ color: "#64756c", lineHeight: 1.7, fontSize: 14 }}>We are focusing on helping each merchant build and manage their own business website, online storefront and AI assistant. Existing merchant stores remain accessible through their individual store links.</p>
        <a href="https://app.sabibyxtop.com.ng" style={{ display: "inline-flex", marginTop: 20, padding: "12px 18px", borderRadius: 10, background: "#145c3b", color: "#fff", fontWeight: 700, textDecoration: "none" }}>Open Sabi Merchant</a>
      </section>
    </main>
  );
}
