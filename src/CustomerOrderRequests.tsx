import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ClipboardList, CheckCircle2, XCircle, Clock3 } from "lucide-react";
import { supabase } from "./lib/supabase";

type RequestRow = {
  id: string;
  order_id: string;
  customer_email: string;
  request_type: "CANCELLATION" | "RETURN" | "REFUND" | "SUPPORT";
  reason: string;
  status: "PENDING" | "UNDER_REVIEW" | "APPROVED" | "DECLINED" | "COMPLETED";
  resolution_note: string | null;
  created_at: string;
  order: { order_number: string; status: string; payment_status: string; total: number | string } | null;
};

const money = (value: number | string) => new Intl.NumberFormat("en-NG", {
  style: "currency", currency: "NGN", maximumFractionDigits: 2,
}).format(Number(value || 0));

const label = (value: string) => value.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());

export default function CustomerOrderRequests({ tenantId }: { tenantId: string }) {
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRequests = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-ai-core", {
      body: { action: "merchant_order_requests", tenant_id: tenantId },
    });
    if (invokeError || data?.error) {
      setError(data?.error || invokeError?.message || "Could not load customer order requests.");
      setRequests([]);
    } else {
      setRequests(Array.isArray(data?.requests) ? data.requests as RequestRow[] : []);
    }
    setLoading(false);
  }, [tenantId]);

  useEffect(() => { void loadRequests(); }, [loadRequests]);

  async function updateRequest(request: RequestRow, status: RequestRow["status"]) {
    if (status === "COMPLETED" && !window.confirm("Mark this request completed only after the required action has actually been carried out?")) return;
    const note = window.prompt("Add a short note for the customer (optional):", request.resolution_note || "");
    if (note === null) return;
    setBusyId(request.id);
    setError("");
    setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("sabi-ai-core", {
      body: {
        action: "merchant_update_order_request",
        tenant_id: tenantId,
        request_id: request.id,
        status,
        resolution_note: note.trim(),
      },
    });
    if (invokeError || data?.error || !data?.success) {
      setError(data?.error || invokeError?.message || "The request could not be updated.");
    } else {
      setNotice(data.message || "Customer request updated.");
      await loadRequests();
    }
    setBusyId("");
  }

  return (
    <section style={{ margin: "0 0 22px", padding: 18, border: "1px solid #e5e7eb", borderRadius: 14, background: "#fff" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <ClipboardList size={19} />
          <div><h3 style={{ margin: 0, fontSize: 16 }}>Customer order requests</h3><small style={{ color: "#777" }}>Cancellations, returns, refunds and support</small></div>
        </div>
        <button type="button" className="orders-refresh" onClick={() => void loadRequests()} disabled={loading}><RefreshCw size={15}/>{loading ? "Refreshing…" : "Refresh requests"}</button>
      </div>
      <p style={{ margin: "8px 0 14px", color: "#777", fontSize: 12, lineHeight: 1.5 }}>
        Approving a request records your decision only. It does not automatically cancel an order or send a Paystack refund. Complete those actions through their authorised workflows before marking a request completed.
      </p>
      {error && <div className="orders-alert orders-alert-error">{error}</div>}
      {notice && <div className="orders-alert orders-alert-success">{notice}</div>}
      {loading ? <p style={{ color: "#777", fontSize: 13 }}>Loading customer requests…</p> :
        requests.length === 0 ? <div style={{ padding: "20px 10px", textAlign: "center", color: "#888" }}><ClipboardList size={25}/><p style={{ margin: "7px 0 0" }}>No customer order requests yet.</p></div> :
        <div style={{ display: "grid", gap: 12 }}>
          {requests.map(request => (
            <article key={request.id} style={{ padding: 14, border: "1px solid #ececec", borderRadius: 11, background: "#fcfcfc" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 13 }}>{label(request.request_type)} request</strong>
                  <div style={{ marginTop: 4, color: "#666", fontSize: 11 }}>{request.order?.order_number ? "Order " + request.order.order_number : "Order"} · {request.customer_email}</div>
                </div>
                <span style={{ padding: "5px 9px", borderRadius: 20, background: request.status === "COMPLETED" ? "#e8f5eb" : request.status === "DECLINED" ? "#fff0ee" : "#f1f3f2", color: request.status === "COMPLETED" ? "#236b3b" : request.status === "DECLINED" ? "#a33b2c" : "#555", fontSize: 10, fontWeight: 700 }}>{label(request.status)}</span>
              </div>
              <p style={{ margin: "10px 0 7px", color: "#333", fontSize: 13, lineHeight: 1.6 }}>{request.reason}</p>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", color: "#777", fontSize: 10 }}>
                <span>{dateLabel(request.created_at)}</span>
                {request.order && <span>Order status: {label(request.order.status)} · Payment: {label(request.order.payment_status)}</span>}
                {request.order && <strong>{money(request.order.total)}</strong>}
              </div>
              {request.resolution_note && <p style={{ margin: "8px 0 0", color: "#52665a", fontSize: 11 }}>Review note: {request.resolution_note}</p>}
              {request.status !== "COMPLETED" && request.status !== "DECLINED" && (
                <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 12 }}>
                  {request.status === "PENDING" && <button type="button" className="orders-refresh" disabled={busyId === request.id} onClick={() => void updateRequest(request, "UNDER_REVIEW")}><Clock3 size={14}/>Start review</button>}
                  {request.status !== "APPROVED" && <button type="button" className="orders-refresh" disabled={busyId === request.id} onClick={() => void updateRequest(request, "APPROVED")}><CheckCircle2 size={14}/>Approve</button>}
                  <button type="button" className="orders-refresh" disabled={busyId === request.id} onClick={() => void updateRequest(request, "DECLINED")}><XCircle size={14}/>Decline</button>
                  <button type="button" className="orders-refresh" disabled={busyId === request.id} onClick={() => void updateRequest(request, "COMPLETED")}>Mark completed</button>
                </div>
              )}
              {busyId === request.id && <small style={{ display: "block", marginTop: 7, color: "#777" }}>Updating request…</small>}
            </article>
          ))}
        </div>
      }
    </section>
  );
}

function dateLabel(value: string) {
  return new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}
