import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { supabase } from "./lib/supabase";

type AICreditUsage = {
  included: number;
  used: number;
  remaining: number;
  period_start: string;
};

function formatDate(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not available";
  return date.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}

export default function AICreditOverview({
  tenantId,
  onViewPlan
}: {
  tenantId: string;
  onViewPlan: () => void;
}) {
  const [usage, setUsage] = useState<AICreditUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const loadUsage = useCallback(async () => {
    if (!tenantId) return;
    setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "usage", tenant_id: tenantId }
    });
    if (invokeError || !data?.ai_credits) {
      setError("Your live AI credit balance could not be loaded. Please try again.");
      setUsage(null);
    } else {
      setUsage(data.ai_credits as AICreditUsage);
    }
    setLoading(false);
    setRefreshing(false);
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const { data, error: invokeError } = await supabase.functions.invoke("sabi-ai-core", {
        body: { action: "usage", tenant_id: tenantId }
      });
      if (!active) return;
      if (invokeError || !data?.ai_credits) {
        setError("Your live AI credit balance could not be loaded. Please try again.");
        setUsage(null);
      } else {
        setError("");
        setUsage(data.ai_credits as AICreditUsage);
      }
      setLoading(false);
    }
    if (tenantId) void load();
    return () => { active = false; };
  }, [tenantId]);

  const included = Math.max(0, Number(usage?.included || 0));
  const used = Math.max(0, Number(usage?.used || 0));
  const remaining = Math.max(0, Number(usage?.remaining || 0));
  const percentage = included > 0 ? Math.min(100, Math.round((used / included) * 100)) : 0;
  const exhausted = Boolean(usage) && remaining <= 0;
  const low = Boolean(usage) && percentage >= 80 && !exhausted;
  const nextReset = usage?.period_start ? (() => {
    const date = new Date(usage.period_start);
    date.setMonth(date.getMonth() + 1);
    return date;
  })() : null;

  return (
    <section className="panel" aria-labelledby="sabi-ai-usage-title" style={{ marginBottom: 20, border: "1px solid #cfe5d8", background: "linear-gradient(135deg, #f0faf4 0%, #ffffff 75%)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <p className="eyebrow" style={{ margin: "0 0 7px", color: "#145c3b" }}>YOUR MONTHLY AI ALLOWANCE</p>
          <h2 id="sabi-ai-usage-title" style={{ display: "flex", alignItems: "center", gap: 9, margin: 0, fontSize: 20 }}>
            <Sparkles size={21} color="#145c3b" /> AI credit usage
          </h2>
          <p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 13 }}>Track the AI credits used by your Sabi assistant this billing month.</p>
        </div>
        <button type="button" onClick={() => { setRefreshing(true); void loadUsage(); }} disabled={loading || refreshing} aria-label="Refresh AI credit usage" style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #b8d8c5", borderRadius: 9, padding: "9px 12px", background: "#fff", color: "#145c3b", fontWeight: 700, cursor: "pointer" }}>
          <RefreshCw size={15} className={refreshing ? "sabi-spin" : ""} /> Refresh
        </button>
      </div>

      {loading ? (
        <p role="status" style={{ margin: "20px 0 4px", color: "#64748b" }}>Loading your live AI credit balance…</p>
      ) : error ? (
        <div role="alert" style={{ marginTop: 16, padding: 13, borderRadius: 10, background: "#fff7ed", color: "#9a3412", fontSize: 13 }}>
          {error}
          <button type="button" onClick={() => { setRefreshing(true); void loadUsage(); }} style={{ marginLeft: 8, border: 0, background: "transparent", color: "#9a3412", textDecoration: "underline", fontWeight: 700, cursor: "pointer" }}>Retry</button>
        </div>
      ) : usage ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12, marginTop: 20 }}>
            <div style={{ background: "#fff", border: "1px solid #e2eee6", borderRadius: 11, padding: 14 }}>
              <span style={{ display: "block", color: "#64748b", fontSize: 12 }}>Credits remaining</span>
              <strong style={{ display: "block", marginTop: 5, color: exhausted ? "#b42318" : "#145c3b", fontSize: 27, lineHeight: 1.2 }}>{remaining.toLocaleString("en-NG")}</strong>
            </div>
            <div style={{ background: "#fff", border: "1px solid #e2eee6", borderRadius: 11, padding: 14 }}>
              <span style={{ display: "block", color: "#64748b", fontSize: 12 }}>Credits used</span>
              <strong style={{ display: "block", marginTop: 5, color: "#172033", fontSize: 27, lineHeight: 1.2 }}>{used.toLocaleString("en-NG")}</strong>
            </div>
            <div style={{ background: "#fff", border: "1px solid #e2eee6", borderRadius: 11, padding: 14 }}>
              <span style={{ display: "block", color: "#64748b", fontSize: 12 }}>Monthly allowance</span>
              <strong style={{ display: "block", marginTop: 5, color: "#172033", fontSize: 27, lineHeight: 1.2 }}>{included.toLocaleString("en-NG")}</strong>
            </div>
          </div>

          <div style={{ marginTop: 17 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 7, color: "#475569", fontSize: 12 }}>
              <span>{percentage}% of monthly credits used</span>
              <strong>{used.toLocaleString("en-NG")} / {included.toLocaleString("en-NG")}</strong>
            </div>
            <div role="progressbar" aria-label="Monthly AI credits used" aria-valuemin={0} aria-valuemax={Math.max(1, included)} aria-valuenow={Math.min(used, included)} style={{ height: 11, overflow: "hidden", borderRadius: 20, background: "#e5eee8" }}>
              <span style={{ display: "block", width: percentage + "%", height: "100%", borderRadius: 20, background: exhausted ? "#dc2626" : low ? "#d97706" : "#16834b", transition: "width .25s ease" }} />
            </div>
          </div>

          {exhausted ? (
            <div role="alert" style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 14, padding: 12, borderRadius: 10, background: "#fef2f2", color: "#991b1b", fontSize: 13 }}>
              <AlertTriangle size={18} />
              <div><strong>Monthly AI credits used up.</strong><br />Your AI assistant will resume when your allowance resets or after you upgrade. Your normal product browsing and order management remain available.</div>
            </div>
          ) : low ? (
            <div role="status" style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 14, padding: 12, borderRadius: 10, background: "#fff7ed", color: "#9a3412", fontSize: 13 }}>
              <AlertTriangle size={18} />
              <div><strong>You have used at least 80% of your AI credits.</strong><br />Consider upgrading before your remaining {remaining.toLocaleString("en-NG")} credits run out.</div>
            </div>
          ) : (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, color: "#166534", fontSize: 13 }}>
              <CheckCircle2 size={17} /> Your AI credit balance is available.
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginTop: 15, paddingTop: 13, borderTop: "1px solid #e2eee6", color: "#64748b", fontSize: 12 }}>
            <span>Billing period started: <strong style={{ color: "#334155" }}>{formatDate(usage.period_start)}</strong></span>
            <span>Next reset: <strong style={{ color: "#334155" }}>{nextReset ? formatDate(nextReset) : "Shown when available"}</strong></span>
          </div>
          <p style={{ margin: "10px 0 0", color: "#64748b", fontSize: 11 }}>One AI-generated assistant response uses one credit. WhatsApp / Meta messaging charges are separate.</p>
          <button type="button" onClick={onViewPlan} style={{ marginTop: 14, border: 0, borderRadius: 9, padding: "10px 14px", background: "#145c3b", color: "#fff", fontWeight: 700, cursor: "pointer" }}>View plan and upgrade options</button>
        </>
      ) : null}
    </section>
  );
}
