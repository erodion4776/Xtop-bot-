import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (value: unknown, max = 500) => typeof value === "string" ? value.trim().slice(0, max) : "";
const defaultPage = (business: Record<string, unknown>) => ({
  theme: { primary: /^#[0-9a-f]{6}$/i.test(clean(business.brand_color)) ? clean(business.brand_color) : "#176b4b", background: "#ffffff", style: "modern" },
  hero: { eyebrow: clean(business.industry, 80) || "WELCOME", title: clean(business.business_name, 100) || "Welcome to our business", subtitle: clean(business.welcome_greeting, 350) || "Discover our products and services. We are here to help.", button_text: "Explore our shop" },
  sections: [
    { type: "about", title: "About our business", body: "We are committed to helping our customers find the right products and services." },
    { type: "features", title: "Why choose us", body: "A friendly, reliable experience from enquiry to purchase.", items: ["Quality products", "Helpful customer support", "Easy ordering"] },
    { type: "cta", title: "Ready to get started?", body: "Explore our catalogue or chat with our AI assistant.", button_text: "Shop now" }
  ],
  footer: { tagline: clean(business.business_name, 100), contact_label: "Contact us" }
});
function normalisePage(value: any, fallback: any) {
  const theme = value?.theme || {};
  const hero = value?.hero || {};
  const sections = Array.isArray(value?.sections) ? value.sections.slice(0, 6) : fallback.sections;
  const allowed = new Set(["about", "features", "testimonials", "cta", "services"]);
  return {
    theme: { primary: /^#[0-9a-f]{6}$/i.test(clean(theme.primary, 7)) ? clean(theme.primary, 7) : fallback.theme.primary, background: /^#[0-9a-f]{6}$/i.test(clean(theme.background, 7)) ? clean(theme.background, 7) : "#ffffff", style: clean(theme.style, 30) || "modern" },
    hero: { eyebrow: clean(hero.eyebrow, 80) || fallback.hero.eyebrow, title: clean(hero.title, 120) || fallback.hero.title, subtitle: clean(hero.subtitle, 500) || fallback.hero.subtitle, button_text: clean(hero.button_text, 40) || "Explore our shop" },
    sections: sections.filter((s: any) => s && allowed.has(clean(s.type, 30))).map((s: any) => ({ type: clean(s.type,30), title: clean(s.title,120), body: clean(s.body,700), items: Array.isArray(s.items) ? s.items.slice(0,6).map((x: unknown)=>clean(x,120)).filter(Boolean) : [], button_text: clean(s.button_text,40) })),
    footer: { tagline: clean(value?.footer?.tagline,160) || fallback.footer.tagline, contact_label: clean(value?.footer?.contact_label,60) || "Contact us" }
  };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Please sign in again." }, 401);
  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const arenaKey = Deno.env.get("ARENA_API_KEY") || "";
  if (!url || !serviceKey) return json({ error: "Website builder is not configured." }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(auth.slice(7));
  if (authError || !authData.user) return json({ error: "Your session has expired. Please sign in again." }, 401);
  const body = await req.json().catch(() => ({}));
  const action = clean(body.action, 20) || "get";
  const { data: membership } = await admin.from("tenant_members").select("tenant_id,role").eq("user_id", authData.user.id).eq("is_active", true).in("role", ["OWNER","ADMIN"]).limit(1).maybeSingle();
  if (!membership?.tenant_id) return json({ error: "Only a business owner or administrator can edit this website." }, 403);
  const tenantId = membership.tenant_id;
  const { data: business, error: businessError } = await admin.from("tenants").select("business_name,name,industry,logo_url,brand_color,welcome_greeting,contact_phone,slug").eq("id", tenantId).single();
  if (businessError || !business) return json({ error: "Could not load your business profile." }, 500);
  const { data: current } = await admin.from("sabi_merchant_website_pages").select("*").eq("tenant_id", tenantId).maybeSingle();
  if (action === "get") {
    const { data: paid } = await admin.from("sabi_subscription_payments").select("id,expires_at").eq("tenant_id", tenantId).eq("status","PAID").gt("expires_at",new Date().toISOString()).order("paid_at",{ascending:false}).limit(1).maybeSingle();
    const paidActive = !!paid;
    const now = new Date(); const month = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString().slice(0,10);
    const remaining = paidActive ? (current?.paid_edit_period_start === month ? current.paid_edits_remaining : 40) : (current?.free_edits_remaining ?? 10);
    return json({ page: current?.page_data || null, is_published: current?.is_published ?? false, has_unpublished_changes: !!current?.page_data && JSON.stringify(current.page_data) !== JSON.stringify(current.published_page_data), edits_remaining: remaining, edit_limit: paidActive ? 40 : 10, plan: paidActive ? "PAID" : "FREE", has_paid_subscription: paidActive, revisions: [] });
  }
  if (action === "history") {
    const { data } = await admin.from("sabi_merchant_website_revisions").select("id,prompt,change_type,created_at").eq("tenant_id",tenantId).order("created_at",{ascending:false}).limit(20);
    return json({ revisions: data || [] });
  }
  if (action === "publish") {
    const published = body.published === true;
    const update = published ? { is_published: true, published_page_data: current?.page_data || null, updated_at: new Date().toISOString() } : { is_published: false, updated_at: new Date().toISOString() };
    const { error } = await admin.from("sabi_merchant_website_pages").update(update).eq("tenant_id",tenantId);
    if (error) return json({ error: "Could not update your website publishing status." },500);
    return json({ success: true, is_published: published });
  }
  if (action === "restore") {
    const revisionId = clean(body.revision_id, 80);
    const { data: revision } = await admin.from("sabi_merchant_website_revisions").select("page_data").eq("id",revisionId).eq("tenant_id",tenantId).maybeSingle();
    if (!revision) return json({ error: "That website version could not be found." },404);
    const { data: allowance, error: allowanceError } = await admin.rpc("sabi_consume_website_edit",{p_tenant_id:tenantId});
    if (allowanceError || !allowance?.allowed) return json({ error: allowance?.message || "No AI website edits remain. Subscribe to continue." },402);
    const { error } = await admin.from("sabi_merchant_website_pages").update({page_data:revision.page_data,updated_at:new Date().toISOString()}).eq("tenant_id",tenantId);
    if (error) { await admin.rpc("sabi_refund_website_edit",{p_tenant_id:tenantId,p_plan:allowance.plan}); return json({error:"Could not restore this website version."},500); }
    await admin.from("sabi_merchant_website_revisions").insert({tenant_id:tenantId,page_data:revision.page_data,prompt:"Restored previous version",change_type:"RESTORE"});
    return json({success:true,page:revision.page_data,edits_remaining:allowance.remaining});
  }
  if (action !== "generate" && action !== "edit") return json({ error: "Unknown website builder action." }, 400);
  if (!arenaKey) return json({ error: "Sabi AI website generation is temporarily unavailable. Please try again later." }, 503);
  if (action === "generate" && current?.page_data && Object.keys(current.page_data).length > 0) return json({ success:true,page:current.page_data,already_generated:true });
  const prompt = clean(body.prompt, 1200);
  if (action === "edit" && !prompt) return json({ error: "Tell the AI what you want changed." }, 400);
  const fallback = defaultPage(business);
  const { data: products } = await admin.from("products").select("name,description,category,price,image_url,stock_quantity").eq("tenant_id",tenantId).eq("status","ACTIVE").eq("is_active",true).order("updated_at",{ascending:false}).limit(24);
  let allowance: any = null;
  if (action === "edit") {
    const { data, error } = await admin.rpc("sabi_consume_website_edit",{p_tenant_id:tenantId});
    allowance = data;
    if (error || !data?.allowed) return json({ error: data?.message || "No AI website edits remain. Subscribe to continue.", edits_remaining: 0 },402);
  }
  const instruction = action === "generate"
    ? "Create the first polished, mobile-first website landing page for this business."
    : "Edit the existing landing page according to the merchant's request. Preserve unrelated content and keep all business facts accurate.";
  const messages = [
    { role:"system",content:"You are the creative director of a premium digital commerce studio designing distinctive, high-converting merchant storefronts. Return ONLY valid JSON, no markdown. Schema: {theme:{primary:'#RRGGBB',background:'#RRGGBB',style:'editorial|minimal|bold|luxury|playful|modern'},hero:{eyebrow,title,subtitle,button_text},sections:[{type:'about|features|services|testimonials|cta',title,body,items:[],button_text}],footer:{tagline,contact_label}}. Design and write for THIS merchant's actual industry and products, not a generic small-business template. The hero must have a compelling specific headline, a concise customer-benefit subheading and a strong shopping action. Use 3-5 purposeful sections with specific, useful headings and concise persuasive copy. Prefer product discovery, category guidance, buying confidence and real merchant differentiators. Use only facts supplied in the context. Never write filler such as 'quality products', 'we are committed', 'great prices', 'new online store', 'handpicked essentials' or generic claims. Never invent awards, testimonials, addresses, guarantees, prices, delivery promises, certifications, business history, stock or customer numbers. Do not create testimonial sections unless real testimonials are supplied. If a fact is unknown, omit it rather than guessing. Do not repeat the business name in every heading. Preserve the existing page's identity during edits. Choose a visual style that suits the brand. Do not include scripts, HTML, CSS, URLs or executable code." },
    { role:"user",content:JSON.stringify({instruction,merchant_request:prompt,current_page:action==="edit"?(current?.page_data||fallback):null,business:{name:business.business_name||business.name,industry:business.industry,logo:business.logo_url,brand_color:business.brand_color,welcome:business.welcome_greeting,phone:business.contact_phone},published_products:products||[]}) }
  ];
  try {
    const response = await fetch("https://api.arena.ai/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+arenaKey,"Content-Type":"application/json"},body:JSON.stringify({model:(Deno.env.get("ARENA_MODEL")?.trim() || "claude-haiku-5-5"),messages})});
    if (!response.ok) throw new Error("AI provider returned "+response.status);
    const result = await response.json();
    let raw = result?.choices?.[0]?.message?.content;
    if (typeof raw !== "string") throw new Error("AI returned no page content");
    raw = raw.trim().replace(/^`{3}(?:json)?/i,"").replace(/`{3}$/,"").trim();
    const parsed = JSON.parse(raw);
    const page = normalisePage(parsed,fallback);
    if (!page.hero.title || !page.sections.length) throw new Error("AI returned an incomplete website");
    const savePayload: Record<string, unknown> = { tenant_id: tenantId, page_data: page, updated_at: new Date().toISOString() };
    if (action === "generate") { savePayload.is_published = false; savePayload.published_page_data = null; }
    const { error: saveError } = await admin.from("sabi_merchant_website_pages").upsert(savePayload,{onConflict:"tenant_id"});
    if (saveError) throw saveError;
    await admin.from("sabi_merchant_website_revisions").insert({tenant_id:tenantId,page_data:page,prompt:action==="generate"?"Initial AI website generation":prompt,change_type:action==="generate"?"INITIAL_GENERATION":"AI_EDIT"});
    return json({success:true,page,edits_remaining:allowance?.remaining ?? null,plan:allowance?.plan ?? "FREE"});
  } catch (error) {
    if (allowance?.allowed) await admin.rpc("sabi_refund_website_edit",{p_tenant_id:tenantId,p_plan:allowance.plan});
    console.error("Sabi website builder failed:",error instanceof Error?error.message:"unknown");
    return json({error:"Sabi could not complete that website change. Your edit credit has been returned. Please try a simpler instruction."},502);
  }
});
