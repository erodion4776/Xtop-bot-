import { useEffect, useMemo, useState } from "react";
import { BookOpen, Save, Trash2, RefreshCw, Power, Sparkles } from "lucide-react";
import { supabase } from "./lib/supabase";

type TrainingItem = {
  id: string;
  tenant_id: string;
  question: string;
  answer: string;
  display_order: number;
  is_active: boolean;
  created_at: string;
};

type MemoryItem = {
  id: string;
  tenant_id: string;
  memory_key: string;
  memory_value: string;
  category: string;
  is_active: boolean;
  created_at: string;
};

const blank = { question: "", answer: "", is_active: true };

export default function SabiTraining({ tenantId }: { tenantId: string }) {
  const [items, setItems] = useState<TrainingItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [savingMemory, setSavingMemory] = useState(false);
  const [busyMemoryId, setBusyMemoryId] = useState("");
  const [draft, setDraft] = useState(blank);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const activeCount = useMemo(() => items.filter(item => item.is_active).length, [items]);

  async function loadItems() {
    setLoading(true);
    setError("");
    const [faqResult, memoryResult] = await Promise.all([
      supabase.from("tenant_faqs")
        .select("id, tenant_id, question, answer, display_order, is_active, created_at")
        .eq("tenant_id", tenantId)
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase.from("tenant_ai_memories")
        .select("id, tenant_id, memory_key, memory_value, category, is_active, created_at")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
    ]);
    if (faqResult.error) {
      setError(faqResult.error.message);
      setItems([]);
    } else {
      setItems((faqResult.data || []) as TrainingItem[]);
    }
    if (memoryResult.error) {
      setError(current => current || "Could not load persistent business memory: " + memoryResult.error.message);
      setMemories([]);
    } else {
      setMemories((memoryResult.data || []) as MemoryItem[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadItems();
  }, [tenantId]);

  function resetForm() {
    setDraft(blank);
    setEditingId("");
  }

  function editItem(item: TrainingItem) {
    setEditingId(item.id);
    setDraft({ question: item.question, answer: item.answer, is_active: item.is_active });
    setError("");
    setSuccess("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const question = draft.question.trim();
    const answer = draft.answer.trim();
    if (question.length < 4 || question.length > 300) {
      setError("Write a question between 4 and 300 characters.");
      return;
    }
    if (answer.length < 2 || answer.length > 1200) {
      setError("Write an answer between 2 and 1,200 characters.");
      return;
    }
    if (draft.is_active && !editingId && activeCount >= 20) {
      setError("Sabi currently reads up to 20 active training notes. Deactivate one before adding another active note.");
      return;
    }
    if (draft.is_active && editingId && !items.find(item => item.id === editingId)?.is_active && activeCount >= 20) {
      setError("Sabi currently reads up to 20 active training notes. Deactivate one before activating another.");
      return;
    }

    setSaving(true);
    const payload = { question, answer, is_active: draft.is_active };
    const result = editingId
      ? await supabase.from("tenant_faqs").update(payload).eq("tenant_id", tenantId).eq("id", editingId)
      : await supabase.from("tenant_faqs").insert({
          ...payload,
          tenant_id: tenantId,
          display_order: items.length ? Math.max(...items.map(item => item.display_order || 0)) + 1 : 1
        });
    if (result.error) {
      setError(result.error.message);
    } else {
      setSuccess(editingId ? "Training note updated." : "Training note added. Sabi can now use it when answering customers.");
      resetForm();
      await loadItems();
    }
    setSaving(false);
  }

  async function saveMemory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = memoryDraft.trim().replace(/\\s+/g, " ");
    setError("");
    setSuccess("");
    if (value.length < 3 || value.length > 1200) {
      setError("Business memory must be between 3 and 1,200 characters.");
      return;
    }
    if (/\\b(password|passcode|otp|one[- ]time code|pin|cvv|card number|bank account|api key|access token|secret key|private key)\\b/i.test(value)) {
      setError("Do not save passwords, PINs, OTPs, card or bank details, or security keys.");
      return;
    }
    const memoryKey = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);
    if (!memoryKey) {
      setError("Please enter a business fact using readable text.");
      return;
    }
    const category = /\\b(delivery|shipping|dispatch|pickup|collection|fulfilment)\\b/i.test(value) ? "fulfilment"
      : /\\b(opening|closing|hours|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\\b/i.test(value) ? "hours"
      : /\\b(refund|return|exchange|warranty|policy|guarantee)\\b/i.test(value) ? "policies"
      : /\\b(tone|voice|brand|greeting|slogan|style)\\b/i.test(value) ? "brand_voice"
      : /\\b(customer|support|complaint|service)\\b/i.test(value) ? "customer_service"
      : /\\b(marketing|promotion|campaign|advertis)\\b/i.test(value) ? "marketing"
      : "general";
    setSavingMemory(true);
    const { error: saveError } = await supabase.from("tenant_ai_memories").upsert({
      tenant_id: tenantId,
      memory_key: memoryKey,
      memory_value: value,
      category,
      is_active: true,
    }, { onConflict: "tenant_id,memory_key" });
    if (saveError) {
      setError(saveError.message);
    } else {
      setMemoryDraft("");
      setSuccess("Business memory saved. Sabi AI will use it in future conversations for this store.");
      await loadItems();
    }
    setSavingMemory(false);
  }

  async function deleteMemory(item: MemoryItem) {
    if (!window.confirm("Remove this saved business memory from this store's Sabi AI?")) return;
    setBusyMemoryId(item.id);
    setError("");
    setSuccess("");
    const { error: deleteError } = await supabase.from("tenant_ai_memories")
      .delete().eq("tenant_id", tenantId).eq("id", item.id);
    if (deleteError) setError(deleteError.message);
    else {
      setMemories(current => current.filter(memory => memory.id !== item.id));
      setSuccess("Saved business memory removed.");
    }
    setBusyMemoryId("");
  }

  async function toggleItem(item: TrainingItem) {
    setBusyId(item.id);
    setError("");
    setSuccess("");
    if (!item.is_active && activeCount >= 20) {
      setError("Sabi currently reads up to 20 active training notes. Deactivate one first.");
      setBusyId("");
      return;
    }
    const { error: updateError } = await supabase.from("tenant_faqs")
      .update({ is_active: !item.is_active })
      .eq("tenant_id", tenantId)
      .eq("id", item.id);
    if (updateError) setError(updateError.message);
    else {
      setSuccess(item.is_active ? "Training note paused." : "Training note activated.");
      await loadItems();
    }
    setBusyId("");
  }

  async function deleteItem(item: TrainingItem) {
    if (!window.confirm("Delete this training note? This will not delete products, customers or orders.")) return;
    setBusyId(item.id);
    setError("");
    setSuccess("");
    const { error: deleteError } = await supabase.from("tenant_faqs")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("id", item.id);
    if (deleteError) setError(deleteError.message);
    else {
      setItems(current => current.filter(row => row.id !== item.id));
      if (editingId === item.id) resetForm();
      setSuccess("Training note deleted.");
    }
    setBusyId("");
  }

  const card: React.CSSProperties = {
    background: "#fff",
    border: "1px solid #e5e7eb",
    borderRadius: 14,
    padding: 20,
    marginBottom: 16
  };
  const field: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    marginTop: 7,
    padding: 12,
    border: "1px solid #cbd5e1",
    borderRadius: 9,
    fontSize: 15,
    background: "#fff"
  };
  const primaryButton: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "11px 16px",
    border: 0,
    borderRadius: 9,
    background: "#145c3b",
    color: "#fff",
    fontWeight: 700,
    cursor: saving ? "wait" : "pointer"
  };

  return (
    <div style={{ maxWidth: 980, margin: "0 auto", color: "#172033" }}>
      <section style={{ ...card, background: "linear-gradient(135deg,#f0fdf4,#f8fafc)" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ width: 46, height: 46, borderRadius: 14, display: "grid", placeItems: "center", background: "#145c3b", color: "#fff" }}><Sparkles size={23} /></span>
          <div>
            <h2 style={{ margin: 0 }}>Train your Sabi WhatsApp assistant</h2>
            <p style={{ margin: "5px 0 0", color: "#475569" }}>Teach Sabi your store policies, product guidance, delivery information and answers to common customer questions.</p>
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
          <span style={{ background: "#fff", border: "1px solid #d1fae5", borderRadius: 30, padding: "6px 11px", fontSize: 13, fontWeight: 700 }}>{activeCount}/20 active training notes</span>
          <span style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 30, padding: "6px 11px", fontSize: 13 }}>Only this store's assistant can read these notes</span>
        </div>
      </section>

      <section style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 14 }}>
          <BookOpen size={21} color="#145c3b" />
          <h3 style={{ margin: 0 }}>{editingId ? "Edit training note" : "Add a training note"}</h3>
        </div>
        <form onSubmit={saveItem}>
          <label htmlFor="sabi-training-question"><strong>Customer question or topic</strong></label>
          <input id="sabi-training-question" value={draft.question} onChange={event => setDraft(current => ({ ...current, question: event.target.value }))} maxLength={300} placeholder="Example: How long does delivery take?" style={field} required />
          <label htmlFor="sabi-training-answer" style={{ display: "block", marginTop: 15 }}><strong>Approved answer from your business</strong></label>
          <textarea id="sabi-training-answer" value={draft.answer} onChange={event => setDraft(current => ({ ...current, answer: event.target.value }))} maxLength={1200} rows={5} placeholder="Example: Delivery within Benin City usually takes 1–2 working days. Confirm the final delivery fee at checkout." style={{ ...field, resize: "vertical", lineHeight: 1.5 }} required />
          <label style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 14 }}>
            <input type="checkbox" checked={draft.is_active} onChange={event => setDraft(current => ({ ...current, is_active: event.target.checked }))} />
            <span>Make this answer active for Sabi</span>
          </label>
          {error && <div role="alert" style={{ marginTop: 13, padding: 11, borderRadius: 8, background: "#fef2f2", color: "#b91c1c" }}>{error}</div>}
          {success && <div role="status" style={{ marginTop: 13, padding: 11, borderRadius: 8, background: "#ecfdf5", color: "#047857" }}>{success}</div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginTop: 16 }}>
            <button type="submit" disabled={saving} style={{ ...primaryButton, opacity: saving ? .65 : 1 }}>
              {saving ? <RefreshCw size={16} /> : <Save size={16} />}{saving ? "Saving..." : editingId ? "Save changes" : "Add training note"}
            </button>
            {editingId && <button type="button" onClick={resetForm} style={{ ...primaryButton, background: "#e2e8f0", color: "#334155" }}>Cancel edit</button>}
          </div>
        </form>
      </section>

      <section style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
          <Sparkles size={21} color="#145c3b" />
          <h3 style={{ margin: 0 }}>Sabi's persistent business memory</h3>
        </div>
        <p style={{ color: "#475569", lineHeight: 1.55, marginTop: 0 }}>
          Save stable facts Sabi should remember across conversations: your brand voice, opening hours, delivery and pickup rules, customer-service approach and store procedures. Live prices, stock, orders and payment status always come from your actual store records.
        </p>
        <form onSubmit={saveMemory}>
          <label htmlFor="sabi-business-memory"><strong>What should Sabi remember about this business?</strong></label>
          <textarea id="sabi-business-memory" value={memoryDraft} onChange={event => setMemoryDraft(event.target.value)} maxLength={1200} rows={3} placeholder="Example: Our store opens Monday to Saturday, 8am–6pm. We do not dispatch on Sundays." style={{ ...field, resize: "vertical", lineHeight: 1.5 }} />
          <button type="submit" disabled={savingMemory || memoryDraft.trim().length < 3} style={{ ...primaryButton, marginTop: 10, opacity: savingMemory ? .65 : 1 }}>
            {savingMemory ? <RefreshCw size={16} /> : <Save size={16} />}{savingMemory ? "Saving memory..." : "Save business memory"}
          </button>
        </form>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 18, marginBottom: 10 }}>
          <strong>Saved memories</strong>
          <span style={{ fontSize: 12, color: "#64748b" }}>{memories.length} active</span>
        </div>
        {memories.length === 0 ? (
          <p style={{ color: "#64748b", marginBottom: 0 }}>No persistent business memories yet. You can also teach Sabi from its AI chat by saying “remember that…”</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {memories.map(item => (
              <article key={item.id} style={{ display: "flex", alignItems: "flex-start", gap: 12, justifyContent: "space-between", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: "inline-block", fontSize: 11, textTransform: "uppercase", color: "#145c3b", fontWeight: 700, marginBottom: 5 }}>{item.category.replace(/_/g, " ")}</span>
                  <p style={{ margin: 0, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{item.memory_value}</p>
                </div>
                <button type="button" onClick={() => deleteMemory(item)} disabled={busyMemoryId === item.id} aria-label="Delete saved memory" style={{ border: "1px solid #fecaca", borderRadius: 8, background: "#fff", color: "#b91c1c", padding: 8, flexShrink: 0 }}>
                  <Trash2 size={16} />
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <div><h3 style={{ margin: 0 }}>Your store's training library</h3><p style={{ color: "#64748b", margin: "5px 0 0", fontSize: 13 }}>Sabi uses active notes as approved guidance. It will say when it cannot confirm something.</p></div>
          <button type="button" onClick={loadItems} disabled={loading} aria-label="Refresh training notes" style={{ border: "1px solid #cbd5e1", background: "#fff", borderRadius: 9, padding: 9 }}><RefreshCw size={17} /></button>
        </div>
        {loading ? <p>Loading your training notes...</p> : items.length === 0 ? (
          <div style={{ textAlign: "center", padding: 28, color: "#64748b" }}><BookOpen size={30} /><p>No training notes yet. Add your first approved answer above.</p></div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {items.map(item => (
              <article key={item.id} style={{ border: "1px solid #e2e8f0", borderRadius: 11, padding: 14, background: "#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <strong>{item.question}</strong>
                      <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 20, padding: "4px 8px", color: item.is_active ? "#047857" : "#64748b", background: item.is_active ? "#ecfdf5" : "#f1f5f9" }}>{item.is_active ? "ACTIVE" : "PAUSED"}</span>
                    </div>
                    <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.55, margin: "8px 0 0", color: "#475569" }}>{item.answer}</p>
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                  <button type="button" onClick={() => editItem(item)} style={{ border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", padding: "8px 11px", fontWeight: 600 }}>Edit</button>
                  <button type="button" onClick={() => toggleItem(item)} disabled={busyId === item.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", padding: "8px 11px", fontWeight: 600 }}><Power size={14} />{item.is_active ? "Pause" : "Activate"}</button>
                  <button type="button" onClick={() => deleteItem(item)} disabled={busyId === item.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #fecaca", borderRadius: 8, background: "#fff", color: "#b91c1c", padding: "8px 11px", fontWeight: 600 }}><Trash2 size={14} />Delete</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
