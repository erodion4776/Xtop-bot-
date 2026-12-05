// Sabi by XTOP — Secure Dashboard API
// Merchant Inbox, WhatsApp replies and bot controls.
// Super Admin global handoff remains separate.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

interface AuthenticatedUser {
  id: string;
  email?: string;
}

interface MerchantContext {
  userId: string;
  tenantId: string;
  role: string;
}

// =====================================================
// MAIN HANDLER
// =====================================================

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
      return jsonResponse(
        { error: "Server configuration is incomplete" },
        500,
      );
    }

    const url = new URL(req.url);
    const action = url.searchParams.get("action") || "";

    // Verify the actual Supabase access token.
    const auth = await authenticateUser(req);

    if (!auth.success || !auth.user) {
      return jsonResponse(
        { error: auth.error || "Authentication required" },
        auth.status,
      );
    }

    const user = auth.user;

    // =================================================
    // SUPER ADMIN GLOBAL HANDOFF
    // This is NOT the merchant pause control.
    // =================================================

    if (action === "get-handoff") {
      if (!isSuperAdmin(user.id)) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }

      const { data, error } = await sb
        .from("system_settings")
        .select("value")
        .eq("key", "sabi_global_handoff")
        .maybeSingle();

      if (error) {
        return jsonResponse({ error: error.message }, 500);
      }

      return jsonResponse({
        enabled: data?.value?.enabled === true,
      });
    }

    if (action === "toggle-handoff" && req.method === "POST") {
      // Retired legacy mutation path. Global Sabi handoff must be changed
      // through sabi-super-admin so expected state, reason and audit rollback
      // are enforced in one trusted operation.
      if (!isSuperAdmin(user.id)) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }
      return jsonResponse({
        error: "This control has moved. Use the Sabi Super Admin Platform Controls page.",
        code: "USE_SABI_SUPER_ADMIN",
      }, 410);
    }

    // All remaining actions require an active merchant membership.
    const merchantResult = await resolveMerchant(user.id);

    if (!merchantResult.success || !merchantResult.context) {
      return jsonResponse(
        { error: merchantResult.error },
        merchantResult.status,
      );
    }

    const merchant = merchantResult.context;

    // =================================================
    // MERCHANT BUSINESS PROFILE
    // Customer-facing business name; workspace identity is preserved.
    // =================================================
    if (action === "merchant-profile" && req.method === "GET") {
      const { data: tenant, error } = await sb
        .from("tenants")
        .select("business_name,name,logo_url,slug,brand_color,welcome_greeting,contact_phone")
        .eq("id", merchant.tenantId)
        .maybeSingle();

      if (error || !tenant) {
        return jsonResponse({ error: "Could not load this merchant profile." }, 500);
      }

      return jsonResponse({
        business_name: tenant.business_name || tenant.name || "",
        logo_url: tenant.logo_url || "",
        slug: tenant.slug || "", brand_color: tenant.brand_color || "#176b4b", welcome_greeting: tenant.welcome_greeting || "", contact_phone: tenant.contact_phone || "",
      });
    }

    if (action === "merchant-profile" && req.method === "POST") {
      if (merchant.role !== "OWNER" && merchant.role !== "ADMIN") {
        return jsonResponse({ error: "Only the workspace owner or administrator can edit the business name." }, 403);
      }

      const body = await readJson(req);
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (Object.prototype.hasOwnProperty.call(body || {}, "business_name")) {
        const businessName = String(body?.business_name || "").trim();
        if (!businessName || businessName.length > 80) {
          return jsonResponse({ error: "Enter a business name between 1 and 80 characters." }, 400);
        }
        updates.business_name = businessName;
      }
      if (Object.prototype.hasOwnProperty.call(body || {}, "logo_url")) {
        const logoUrl = body.logo_url;
        if (logoUrl !== null && (typeof logoUrl !== "string" ||
          !logoUrl.startsWith(`${SUPABASE_URL}/storage/v1/object/public/sabi-product-images/${merchant.tenantId}/business-logo/`))) {
          return jsonResponse({ error: "Business image must be uploaded to this merchant's Sabi image folder." }, 400);
        }
        updates.logo_url = logoUrl;
      }
      if (Object.prototype.hasOwnProperty.call(body || {}, "brand_color")) { const color=String(body.brand_color||"").trim(); if(!/^#[0-9a-fA-F]{6}$/.test(color)) return jsonResponse({error:"Choose a valid six-digit brand colour."},400); updates.brand_color=color; }
      if (Object.prototype.hasOwnProperty.call(body || {}, "welcome_greeting")) { const greeting=String(body.welcome_greeting||"").trim(); if(greeting.length>500) return jsonResponse({error:"Welcome message must be 500 characters or fewer."},400); updates.welcome_greeting=greeting||null; }
      if (Object.prototype.hasOwnProperty.call(body || {}, "contact_phone")) { const phone=String(body.contact_phone||"").trim(); if(phone.length>30) return jsonResponse({error:"Contact phone must be 30 characters or fewer."},400); updates.contact_phone=phone||null; }
      if (Object.keys(updates).length === 1) {
        return jsonResponse({ error: "No business profile changes were supplied." }, 400);
      }

      const { data: updated, error } = await sb
        .from("tenants")
        .update(updates)
        .eq("id", merchant.tenantId)
        .select("business_name,logo_url,slug,brand_color,welcome_greeting,contact_phone")
        .maybeSingle();

      if (error || !updated) {
        return jsonResponse({ error: "Could not save the business profile. Please try again." }, 500);
      }

      return jsonResponse({
        success: true,
        business_name: updated.business_name,
        logo_url: updated.logo_url || "",
        slug: updated.slug || "", brand_color: updated.brand_color || "#176b4b", welcome_greeting: updated.welcome_greeting || "", contact_phone: updated.contact_phone || "",
      });
    }

    // =====================================================
    // UPDATE THE CONNECTED MERCHANT'S OFFICIAL WHATSAPP PHOTO
    // The image is read only from this tenant's saved Sabi logo.
    // =====================================================
    if (action === "whatsapp-profile-picture" && req.method === "POST") {
      if (merchant.role !== "OWNER" && merchant.role !== "ADMIN") {
        return jsonResponse({ error: "Only the workspace owner or administrator can update the WhatsApp profile photo." }, 403);
      }

      const { data: tenant, error: tenantError } = await sb
        .from("tenants")
        .select("logo_url")
        .eq("id", merchant.tenantId)
        .maybeSingle();

      if (tenantError || !tenant?.logo_url) {
        return jsonResponse({ error: "Upload and save a business logo first." }, 400);
      }

      const expectedPrefix = `${SUPABASE_URL}/storage/v1/object/public/sabi-product-images/${merchant.tenantId}/business-logo/`;
      if (!String(tenant.logo_url).startsWith(expectedPrefix)) {
        return jsonResponse({ error: "The saved logo is not in this merchant's approved image folder." }, 400);
      }

      const { data: account, error: accountError } = await sb
        .from("tenant_whatsapp_accounts")
        .select("phone_number_id, encrypted_access_token, display_phone_number")
        .eq("tenant_id", merchant.tenantId)
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (accountError || !account?.phone_number_id || !account?.encrypted_access_token) {
        return jsonResponse({ error: "Connect an active WhatsApp number before updating its profile photo." }, 409);
      }

      const appId = Deno.env.get("META_APP_ID") || Deno.env.get("FACEBOOK_APP_ID") || Deno.env.get("WHATSAPP_APP_ID") || "1947931015867084";
      const graphVersion = (Deno.env.get("META_GRAPH_API_VERSION") || "v26.0").replace(/^v/, "");
      if (!/^\d+$/.test(appId)) {
        return jsonResponse({ error: "The Meta App ID is not configured for profile-photo uploads. Sabi support must configure META_APP_ID." }, 503);
      }

      let accessToken: string;
      try {
        accessToken = await decryptToken(account.encrypted_access_token);
      } catch {
        return jsonResponse({ error: "Sabi could not securely access this merchant's WhatsApp credentials." }, 500);
      }

      try {
        const imageResponse = await fetch(tenant.logo_url);
        if (!imageResponse.ok) {
          return jsonResponse({ error: "Sabi could not retrieve the saved business logo." }, 502);
        }
        const contentType = (imageResponse.headers.get("content-type") || "").split(";")[0].toLowerCase();
        if (!["image/jpeg", "image/png"].includes(contentType)) {
          return jsonResponse({ error: "WhatsApp profile photos must be JPG or PNG. Please upload a JPG or PNG logo." }, 415);
        }
        const imageBytes = new Uint8Array(await imageResponse.arrayBuffer());
        if (!imageBytes.length || imageBytes.length > 5 * 1024 * 1024) {
          return jsonResponse({ error: "The WhatsApp profile photo must be no larger than 5 MB." }, 413);
        }

        const extension = contentType === "image/png" ? "png" : "jpg";
        const fileName = `sabi-business-logo.${extension}`;
        const sessionUrl = new URL(`https://graph.facebook.com/v${graphVersion}/${appId}/uploads`);
        sessionUrl.searchParams.set("file_name", fileName);
        sessionUrl.searchParams.set("file_length", String(imageBytes.length));
        sessionUrl.searchParams.set("file_type", contentType);

        const sessionResponse = await fetch(sessionUrl.toString(), {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const sessionResult = await sessionResponse.json().catch(() => ({}));
        if (!sessionResponse.ok || !sessionResult?.id) {
          console.error("Meta profile photo upload session failed:", sessionResponse.status, sessionResult?.error?.message || "unknown");
          return jsonResponse({ error: sessionResult?.error?.message || "Meta could not create a profile-photo upload session. Check WhatsApp management permissions." }, 502);
        }

        const uploadResponse = await fetch(`https://graph.facebook.com/v${graphVersion}/${sessionResult.id}`, {
          method: "POST",
          headers: {
            Authorization: `OAuth ${accessToken}`,
            "file_offset": "0",
            "Content-Type": "application/octet-stream",
          },
          body: imageBytes,
        });
        const uploadResult = await uploadResponse.json().catch(() => ({}));
        if (!uploadResponse.ok || !uploadResult?.h) {
          console.error("Meta profile photo binary upload failed:", uploadResponse.status, uploadResult?.error?.message || "unknown");
          return jsonResponse({ error: uploadResult?.error?.message || "Meta could not receive the profile photo." }, 502);
        }

        const profileResponse = await fetch(
          `https://graph.facebook.com/v${graphVersion}/${encodeURIComponent(account.phone_number_id)}/whatsapp_business_profile`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              profile_picture_handle: uploadResult.h,
            }),
          },
        );
        const profileResult = await profileResponse.json().catch(() => ({}));
        if (!profileResponse.ok || profileResult?.success !== true) {
          console.error("Meta WhatsApp profile photo update failed:", profileResponse.status, profileResult?.error?.message || "unknown");
          return jsonResponse({ error: profileResult?.error?.message || "Meta received the image but did not update the WhatsApp profile photo." }, 502);
        }

        return jsonResponse({
          success: true,
          phone: account.display_phone_number || "",
          message: "Meta confirmed that the WhatsApp Business profile photo was updated.",
        });
      } catch (error) {
        console.error("WhatsApp profile photo update failed:", error);
        return jsonResponse({ error: "Could not complete the WhatsApp profile-photo update. Please try again." }, 502);
      }
    }

    // =================================================
    // MERCHANT WHATSAPP CONNECTION
    // Session ownership comes only from authenticated membership.
    // =================================================

    if (action === "whatsapp-status" && (req.method === "GET" || req.method === "POST")) {
      const { data: account, error: accountError } = await sb
        .from("tenant_whatsapp_accounts")
        .select("display_phone_number, verified_name, is_active, updated_at")
        .eq("tenant_id", merchant.tenantId)
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (accountError) {
        return jsonResponse({ error: "Could not load WhatsApp connection status" }, 500);
      }

      return jsonResponse({
        connected: !!account,
        phone: account?.display_phone_number || "",
        verified_name: account?.verified_name || "",
      });
    }

    // =====================================================
    // REGISTER THE EXISTING MERCHANT WHATSAPP NUMBER
    // PIN is accepted only for this request and is never stored/logged.
    // =====================================================
    if (action === "whatsapp-register" && req.method === "POST") {
      if (merchant.role !== "OWNER" && merchant.role !== "ADMIN") {
        return jsonResponse({ error: "Only the workspace owner or administrator can register WhatsApp." }, 403);
      }

      const body = await readJson(req);
      const pin = String(body?.pin || "").trim();
      if (!/^\d{6}$/.test(pin)) {
        return jsonResponse({ error: "Enter a valid six-digit PIN." }, 400);
      }

      const { data: account, error: accountError } = await sb
        .from("tenant_whatsapp_accounts")
        .select("phone_number_id, encrypted_access_token, display_phone_number, verified_name")
        .eq("tenant_id", merchant.tenantId)
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (accountError || !account) {
        return jsonResponse({ error: "No active WhatsApp number is connected to this workspace." }, 404);
      }

      if (!account.phone_number_id || !account.encrypted_access_token) {
        return jsonResponse({ error: "The connected WhatsApp credentials are incomplete. Contact support." }, 409);
      }

      let accessToken: string;
      try {
        accessToken = await decryptToken(account.encrypted_access_token);
      } catch {
        return jsonResponse({ error: "Sabi could not securely access the connected WhatsApp credentials." }, 500);
      }

      let metaResponse: Response;
      try {
        metaResponse = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(account.phone_number_id)}/register`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ messaging_product: "whatsapp", pin }),
          },
        );
      } catch {
        return jsonResponse({ error: "Could not reach Meta. Please try again later." }, 502);
      }

      const metaResult = await metaResponse.json().catch(() => ({}));
      if (!metaResponse.ok || metaResult?.success !== true) {
        const code = Number(metaResult?.error?.code || 0);
        const message = code === 133005
          ? "Meta rejected that PIN. Check the six digits and try again."
          : code === 133006
          ? "Meta requires this number to be verified again. Do not disconnect it; contact support before repeating signup."
          : code === 133016 || code === 133015
          ? "Meta is temporarily limiting registration attempts. Wait before trying again."
          : code === 200
          ? "The connected Meta token lacks permission to register this number. Contact support."
          : code === 131031
          ? "Meta has locked this WhatsApp Business Account. Contact Meta support."
          : code === 133012
          ? "Meta reports this number is linked to a companion app. Contact support before changing anything."
          : "Meta could not register this number. Contact support with the time of this attempt.";
        return jsonResponse({ error: message, meta_error_code: code || null }, 502);
      }

      return jsonResponse({
        success: true,
        phone: account.display_phone_number || "",
        verified_name: account.verified_name || "",
        message: "Meta confirmed that the WhatsApp number is registered for Cloud API messaging.",
      });
    }

    if (action === "whatsapp-connect" && req.method === "POST") {
      const { data: existingAccount, error: existingError } = await sb
        .from("tenant_whatsapp_accounts")
        .select("display_phone_number")
        .eq("tenant_id", merchant.tenantId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();

      if (existingError) {
        return jsonResponse({ error: "Could not verify the current WhatsApp connection" }, 500);
      }

      if (existingAccount) {
        return jsonResponse({
          error: "A WhatsApp number is already connected. Contact support if you need to change it.",
        }, 409);
      }

      const sessionToken = crypto.randomUUID().replace(/-/g, "");
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      const { error: sessionError } = await sb
        .from("onboarding_sessions")
        .insert({
          tenant_id: merchant.tenantId,
          session_token: sessionToken,
          package_code: null,
          status: "PENDING",
          expires_at: expiresAt,
        });

      if (sessionError) {
        console.error("Dashboard WhatsApp session creation failed:", sessionError);
        return jsonResponse({ error: "Could not prepare WhatsApp registration. Please try again." }, 500);
      }

      const configuredBaseUrl = Deno.env.get("DASHBOARD_ONBOARDING_BASE_URL") || "https://xtopbot.netlify.app";
      const baseUrl = configuredBaseUrl.endsWith("/") ? configuredBaseUrl.slice(0, -1) : configuredBaseUrl;
      const connectUrl = baseUrl + "/connect-whatsapp.html?token=" + encodeURIComponent(sessionToken) + "&return_to=" + encodeURIComponent(baseUrl + "/");

      return jsonResponse({ success: true, connect_url: connectUrl, expires_at: expiresAt });
    }

    // =================================================
    // MERCHANT INBOX LIST
    // =================================================

    if (action === "inbox-list" && req.method === "GET") {
      const { data: contacts, error: contactsError } = await sb
        .from("contacts")
        .select(
          "id, phone, name, agent_mode, metadata, created_at, updated_at",
        )
        .eq("tenant_id", merchant.tenantId)
        .order("updated_at", { ascending: false })
        .limit(100);

      if (contactsError) {
        return jsonResponse(
          { error: contactsError.message },
          500,
        );
      }

      if (!contacts || contacts.length === 0) {
        return jsonResponse({ data: [] });
      }

      const contactIds = contacts.map((contact) => contact.id);

      const { data: messages, error: messagesError } = await sb
        .from("messages")
        .select(
          "id, contact_id, direction, message_type, body, message_text, created_at",
        )
        .eq("tenant_id", merchant.tenantId)
        .in("contact_id", contactIds)
        .order("created_at", { ascending: false })
        .limit(500);

      if (messagesError) {
        return jsonResponse(
          { error: messagesError.message },
          500,
        );
      }

      const latestMessages = new Map<string, any>();

      for (const message of messages || []) {
        if (
          message.contact_id &&
          !latestMessages.has(message.contact_id)
        ) {
          latestMessages.set(message.contact_id, message);
        }
      }

      const result = contacts.map((contact) => {
        const lastMessage = latestMessages.get(contact.id) || null;
        const metadata = contact.metadata && typeof contact.metadata === "object"
          ? contact.metadata
          : {};
        const resolvedAt = metadata.customer_service_resolved_at
          ? new Date(metadata.customer_service_resolved_at).getTime()
          : 0;
        const lastMessageAt = lastMessage?.created_at
          ? new Date(lastMessage.created_at).getTime()
          : 0;
        const readAt = metadata.customer_service_read_at
          ? new Date(metadata.customer_service_read_at).getTime()
          : 0;
        const unread = lastMessage?.direction === "INBOUND" && lastMessageAt > readAt;
        const isResolved = metadata.customer_service_status === "RESOLVED" &&
          resolvedAt > 0 &&
          (!lastMessageAt || lastMessageAt <= resolvedAt);
        const serviceStatus = isResolved
          ? "RESOLVED"
          : lastMessage?.direction === "INBOUND"
            ? "NEEDS_REPLY"
            : contact.agent_mode === true
              ? "HUMAN"
              : "OPEN";
        return { ...contact, last_message: lastMessage, service_status: serviceStatus, unread };
      });

      // Estimate recent first-response time from inbound messages followed by
      // the next outbound reply, using the latest message sample loaded above.
      const messagesByContact = new Map<string, any[]>();
      for (const message of messages || []) {
        if (!message.contact_id) continue;
        const list = messagesByContact.get(message.contact_id) || [];
        list.push(message);
        messagesByContact.set(message.contact_id, list);
      }
      const responseMinutes: number[] = [];
      for (const list of messagesByContact.values()) {
        list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        let waitingSince: number | null = null;
        for (const message of list) {
          const at = new Date(message.created_at).getTime();
          if (message.direction === "INBOUND") {
            if (waitingSince === null) waitingSince = at;
          } else if (message.direction === "OUTBOUND" && waitingSince !== null) {
            const minutes = (at - waitingSince) / 60000;
            if (minutes >= 0 && minutes <= 30 * 24 * 60) responseMinutes.push(minutes);
            waitingSince = null;
          }
        }
      }
      const averageResponseMinutes = responseMinutes.length
        ? Math.round(responseMinutes.reduce((sum, value) => sum + value, 0) / responseMinutes.length)
        : null;

      // Sort by actual message activity; contacts.updated_at is not changed
      // by inbound message inserts in the webhook storage helper.
      result.sort((a, b) => {
        const aTime = new Date(
          a.last_message?.created_at || a.updated_at || a.created_at,
        ).getTime();
        const bTime = new Date(
          b.last_message?.created_at || b.updated_at || b.created_at,
        ).getTime();
        return bTime - aTime;
      });

      return jsonResponse({
        data: result,
        response_metrics: {
          average_response_minutes: averageResponseMinutes,
          responses_measured: responseMinutes.length,
        },
      });
    }

    // =================================================
    // CUSTOMER CHAT HISTORY
    // =================================================

    if (action === "chat" && req.method === "GET") {
      const contactId =
        url.searchParams.get("contact_id") || "";

      if (!isUuid(contactId)) {
        return jsonResponse(
          { error: "A valid contact_id is required" },
          400,
        );
      }

      const { data: contact, error: contactError } = await sb
        .from("contacts")
        .select("id")
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId)
        .maybeSingle();

      if (contactError || !contact) {
        return jsonResponse(
          { error: "Customer not found" },
          404,
        );
      }

      const { data, error } = await sb
        .from("messages")
        .select("*")
        .eq("tenant_id", merchant.tenantId)
        .eq("contact_id", contactId)
        .order("created_at", { ascending: true })
        .limit(200);

      if (error) {
        return jsonResponse({ error: error.message }, 500);
      }

      // Mark only the messages actually loaded as read. Using the newest
      // loaded message timestamp avoids marking a newer arriving message read.
      const readThrough = data?.length
        ? data[data.length - 1].created_at
        : null;
      if (readThrough) {
        const { data: readContact } = await sb
          .from("contacts")
          .select("metadata")
          .eq("id", contactId)
          .eq("tenant_id", merchant.tenantId)
          .maybeSingle();
        if (readContact) {
          const readMetadata = readContact.metadata && typeof readContact.metadata === "object"
            ? { ...readContact.metadata }
            : {};
          readMetadata.customer_service_read_at = readThrough;
          await sb.from("contacts")
            .update({ metadata: readMetadata })
            .eq("id", contactId)
            .eq("tenant_id", merchant.tenantId);
        }
      }

      const { data: customer, error: customerError } = await sb
        .from("contacts")
        .select("id, phone, name, metadata, agent_mode")
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId)
        .maybeSingle();

      if (customerError || !customer) {
        return jsonResponse({ error: "Customer not found" }, 404);
      }

      const { data: orders, error: ordersError } = await sb
        .from("tenant_orders")
        .select("id, order_number, status, payment_status, subtotal, delivery_fee, total, created_at, delivery_address")
        .eq("tenant_id", merchant.tenantId)
        .eq("contact_id", contactId)
        .order("created_at", { ascending: false })
        .limit(5);

      if (ordersError) {
        console.error("Customer service order history lookup failed:", ordersError.message);
      }

      return jsonResponse({ data: data || [], customer, orders: orders || [] });
    }

    // =================================================
    // UPDATE CUSTOMER SERVICE STATUS
    // =================================================

    if (action === "customer-service-status" && req.method === "POST") {
      const body = await readJson(req);
      const contactId = String(body?.contact_id || "").trim();
      const status = String(body?.status || "").trim().toUpperCase();

      if (!isUuid(contactId) || !["OPEN", "RESOLVED"].includes(status)) {
        return jsonResponse({ error: "A valid customer and status are required." }, 400);
      }

      const { data: contact, error: readError } = await sb
        .from("contacts")
        .select("id, metadata")
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId)
        .maybeSingle();

      if (readError || !contact) {
        return jsonResponse({ error: "Customer not found." }, 404);
      }

      const metadata = contact.metadata && typeof contact.metadata === "object"
        ? { ...contact.metadata }
        : {};
      metadata.customer_service_status = status;
      if (status === "RESOLVED") {
        metadata.customer_service_resolved_at = new Date().toISOString();
      } else {
        delete metadata.customer_service_resolved_at;
      }

      const { error: updateError } = await sb
        .from("contacts")
        .update({ metadata, updated_at: new Date().toISOString() })
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId);

      if (updateError) {
        return jsonResponse({ error: "Could not update this conversation. Please try again." }, 500);
      }

      return jsonResponse({ success: true, status });
    }

    // =================================================
    // SEND WHATSAPP MESSAGE
    // Uses only this merchant's connected number.
    // =================================================

    if (action === "send-message" && req.method === "POST") {
      const body = await readJson(req);

      if (!body) {
        return jsonResponse({ error: "Invalid JSON body" }, 400);
      }

      const contactId = String(body.contact_id || "").trim();
      const message = String(body.message || "").trim();

      if (!isUuid(contactId) || !message) {
        return jsonResponse(
          {
            error: "A valid contact_id and message are required",
          },
          400,
        );
      }

      if (message.length > 4096) {
        return jsonResponse(
          { error: "Message cannot exceed 4096 characters" },
          400,
        );
      }

      // Verify that the customer belongs to this merchant.
      const { data: contact, error: contactError } = await sb
        .from("contacts")
        .select("id, phone")
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId)
        .maybeSingle();

      if (contactError || !contact) {
        return jsonResponse(
          { error: "Customer not found" },
          404,
        );
      }

      const cleanPhone = String(contact.phone || "")
        .replace(/[^0-9]/g, "");

      if (cleanPhone.length < 10) {
        return jsonResponse(
          { error: "Customer phone number is invalid" },
          400,
        );
      }

      // Retrieve this merchant's own active WhatsApp account.
      const { data: account, error: accountError } = await sb
        .from("tenant_whatsapp_accounts")
        .select(
          "phone_number_id, encrypted_access_token, is_active",
        )
        .eq("tenant_id", merchant.tenantId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();

      if (accountError || !account) {
        return jsonResponse(
          {
            error:
              "Connect your business WhatsApp number before replying",
          },
          400,
        );
      }

      // Decrypt the merchant's token on the server.
      let accessToken: string;

      try {
        accessToken = await decryptToken(
          account.encrypted_access_token,
        );
      } catch (error) {
        console.error(
          "Merchant WhatsApp token decryption failed:",
          error,
        );

        return jsonResponse(
          {
            error:
              "Could not access your WhatsApp connection",
          },
          500,
        );
      }

      // Explicit merchant credentials.
      // Never fall back to XTOP system credentials.
      const whatsappMessageId = await sendMerchantWhatsAppMessage(
        cleanPhone,
        message,
        account.phone_number_id,
        accessToken,
      );

      if (!whatsappMessageId) {
        return jsonResponse(
          {
            error:
              "WhatsApp could not confirm the message. Please try again.",
          },
          502,
        );
      }

      const now = new Date().toISOString();

      // A merchant reply from the dashboard is an explicit human takeover.
      // Pause automated replies for this customer so the bot and merchant
      // cannot answer the same incoming message at the same time.
      const { error: takeoverError } = await sb
        .from("contacts")
        .update({ agent_mode: true, updated_at: now })
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId);
      if (takeoverError) {
        console.error("Could not activate human takeover after merchant reply:", takeoverError.message);
      } else {
        const { data: conversation } = await sb
          .from("conversations")
          .select("id, context_json")
          .eq("tenant_id", merchant.tenantId)
          .eq("contact_id", contactId)
          .maybeSingle();
        if (conversation) {
          const context = conversation.context_json && typeof conversation.context_json === "object"
            ? conversation.context_json
            : {};
          const { error: conversationUpdateError } = await sb
            .from("conversations")
            .update({
              agent_mode: true,
              current_state: "AGENT_TAKEOVER",
              context_json: { ...context, agent_takeover: true, agent_mode: true },
              updated_at: now,
            })
            .eq("id", conversation.id)
            .eq("tenant_id", merchant.tenantId);
          if (conversationUpdateError) {
            console.error("Could not update human takeover conversation state:", conversationUpdateError.message);
          }
        }
      }

      const { data: savedMessage, error: saveError } = await sb
        .from("messages")
        .insert({
          tenant_id: merchant.tenantId,
          contact_id: contactId,
          phone_number: cleanPhone,
          direction: "OUTBOUND",
          message_type: "text",
          body: message,
          text: message,
          content: message,
          message_text: message,
          whatsapp_message_id: whatsappMessageId,
          created_at: now,
        })
        .select()
        .single();

      if (saveError) {
        console.error(
          "Could not save outbound message:",
          saveError,
        );

        return jsonResponse({
          success: true,
          stored: false,
          warning:
            "WhatsApp accepted the message, but its history could not be saved.",
          messageId: whatsappMessageId,
        });
      }

      await sb
        .from("contacts")
        .update({ updated_at: now })
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId);

      return jsonResponse({
        success: true,
        stored: true,
        agent_mode: true,
        message: savedMessage,
        messageId: whatsappMessageId,
      });
    }

    // =================================================
    // INDIVIDUAL CUSTOMER TAKEOVER
    // =================================================

    if (
      action === "toggle-customer-takeover" &&
      req.method === "POST"
    ) {
      const body = await readJson(req);
      if (!body || !isUuid(String(body.contact_id || "")) || typeof body.enabled !== "boolean") {
        return jsonResponse({ error: "A valid contact_id and boolean enabled value are required" }, 400);
      }

      const contactId = String(body.contact_id);
      const { data: contact, error: contactReadError } = await sb
        .from("contacts")
        .select("id")
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId)
        .maybeSingle();

      if (contactReadError || !contact) {
        return jsonResponse({ error: "Customer not found" }, 404);
      }

      const { data: conversation, error: conversationReadError } = await sb
        .from("conversations")
        .select("id, context_json")
        .eq("tenant_id", merchant.tenantId)
        .eq("contact_id", contactId)
        .maybeSingle();

      if (conversationReadError) {
        return jsonResponse({ error: "Could not update this conversation's bot state." }, 500);
      }

      const now = new Date().toISOString();
      if (conversation) {
        const context = conversation.context_json && typeof conversation.context_json === "object"
          ? { ...conversation.context_json }
          : {};
        if (body.enabled) {
          context.agent_takeover = true;
          context.agent_mode = true;
        } else {
          delete context.agent_takeover;
          delete context.agent_mode;
        }

        const { error: conversationUpdateError } = await sb
          .from("conversations")
          .update({
            agent_mode: body.enabled,
            current_state: body.enabled ? "AGENT_TAKEOVER" : "IDLE",
            context_json: context,
            updated_at: now,
          })
          .eq("id", conversation.id)
          .eq("tenant_id", merchant.tenantId);

        if (conversationUpdateError) {
          return jsonResponse({ error: "Could not update this conversation's bot state." }, 500);
        }
      }

      const { data, error } = await sb
        .from("contacts")
        .update({ agent_mode: body.enabled, updated_at: now })
        .eq("id", contactId)
        .eq("tenant_id", merchant.tenantId)
        .select("id, agent_mode")
        .maybeSingle();

      if (error || !data) {
        return jsonResponse({ error: error?.message || "Could not update customer bot state." }, 500);
      }

      return jsonResponse({ success: true, contact_id: data.id, agent_mode: data.agent_mode });
    }

    // =================================================
    // GET MERCHANT BOT PAUSE
    // =================================================

    if (
      action === "get-merchant-pause" &&
      req.method === "GET"
    ) {
      const { data, error } = await sb
        .from("tenants")
        .select("metadata")
        .eq("id", merchant.tenantId)
        .maybeSingle();

      if (error || !data) {
        return jsonResponse(
          {
            error:
              error?.message || "Merchant workspace not found",
          },
          404,
        );
      }

      return jsonResponse({
        paused: data.metadata?.sabi_paused === true,
      });
    }

    // =================================================
    // TOGGLE MERCHANT BOT PAUSE
    // Does not change Super Admin global handoff.
    // =================================================

    if (
      action === "toggle-merchant-pause" &&
      req.method === "POST"
    ) {
      if (
        merchant.role !== "OWNER" &&
        merchant.role !== "ADMIN"
      ) {
        return jsonResponse(
          { error: "Only an owner or administrator can pause the bot" },
          403,
        );
      }

      const body = await readJson(req);

      if (!body || typeof body.paused !== "boolean") {
        return jsonResponse(
          { error: "A boolean paused value is required" },
          400,
        );
      }

      const { data: tenant, error: readError } = await sb
        .from("tenants")
        .select("metadata")
        .eq("id", merchant.tenantId)
        .maybeSingle();

      if (readError || !tenant) {
        return jsonResponse(
          {
            error:
              readError?.message || "Merchant workspace not found",
          },
          404,
        );
      }

      // Preserve all existing tenant metadata.
      const metadata = {
        ...(tenant.metadata || {}),
        sabi_paused: body.paused,
      };

      const { error: updateError } = await sb
        .from("tenants")
        .update({
          metadata,
          updated_at: new Date().toISOString(),
        })
        .eq("id", merchant.tenantId);

      if (updateError) {
        return jsonResponse(
          { error: updateError.message },
          500,
        );
      }

      return jsonResponse({
        success: true,
        paused: body.paused,
      });
    }

    // =================================================
    // MERCHANT DASHBOARD STATISTICS
    // =================================================

    if (action === "analytics" && req.method === "GET") {
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - 29);
      since.setUTCHours(0, 0, 0, 0);

      const { data: orders, error } = await sb
        .from("tenant_orders")
        .select("created_at,total,payment_status,status")
        .eq("tenant_id", merchant.tenantId)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: true })
        .limit(5000);

      if (error) {
        return jsonResponse({ error: "Could not load business analytics" }, 500);
      }

      const days = new Map<string, { date: string; revenue: number; orders: number }>();
      for (let offset = 0; offset < 30; offset++) {
        const day = new Date(since);
        day.setUTCDate(since.getUTCDate() + offset);
        const key = day.toISOString().slice(0, 10);
        days.set(key, { date: key, revenue: 0, orders: 0 });
      }

      let revenue = 0;
      let paidOrders = 0;
      let pendingPayments = 0;

      for (const order of orders || []) {
        const key = new Date(order.created_at).toISOString().slice(0, 10);
        const day = days.get(key);
        if (day) day.orders += 1;

        if (order.payment_status === "PAID") {
          const amount = Number(order.total) || 0;
          revenue += amount;
          paidOrders += 1;
          if (day) day.revenue += amount;
        } else if (order.status !== "CANCELLED") {
          pendingPayments += 1;
        }
      }

      return jsonResponse({
        data: {
          totalOrders: (orders || []).length,
          paidOrders,
          pendingPayments,
          revenue,
          averageOrderValue: paidOrders ? revenue / paidOrders : 0,
          dailySales: Array.from(days.values()),
        },
      });
    }

    if (action === "stats" && req.method === "GET") {
      const today = new Date().toISOString().split("T")[0];

      const [
        totalContacts,
        todayMessages,
        totalOrders,
        openOrders,
      ] = await Promise.all([
        sb
          .from("contacts")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", merchant.tenantId),

        sb
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", merchant.tenantId)
          .gte("created_at", `${today}T00:00:00.000Z`),

        sb
          .from("tenant_orders")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", merchant.tenantId),

        sb
          .from("tenant_orders")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", merchant.tenantId)
          .neq("status", "COMPLETED"),
      ]);

      const queryErrors = [
        totalContacts.error,
        todayMessages.error,
        totalOrders.error,
        openOrders.error,
      ].filter(Boolean);

      if (queryErrors.length > 0) {
        return jsonResponse(
          {
            error: "Could not load merchant statistics",
          },
          500,
        );
      }

      return jsonResponse({
        data: {
          totalContacts: totalContacts.count || 0,
          todayMessages: todayMessages.count || 0,
          totalOrders: totalOrders.count || 0,
          openOrders: openOrders.count || 0,
        },
      });
    }

    return jsonResponse(
      { error: "Unknown action" },
      404,
    );
  } catch (error) {
    console.error("[Dashboard API Error]:", error);

    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : "Internal server error",
      },
      500,
    );
  }
});

// =====================================================
// AUTHENTICATION
// =====================================================

async function authenticateUser(
  req: Request,
): Promise<{
  success: boolean;
  status: number;
  error?: string;
  user?: AuthenticatedUser;
}> {
  const authorization =
    req.headers.get("Authorization") || "";

  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return {
      success: false,
      status: 401,
      error: "Authentication required",
    };
  }

  const accessToken = match[1];

  const {
    data: { user },
    error,
  } = await sb.auth.getUser(accessToken);

  if (error || !user) {
    return {
      success: false,
      status: 401,
      error: "Invalid or expired login session",
    };
  }

  return {
    success: true,
    status: 200,
    user: {
      id: user.id,
      email: user.email,
    },
  };
}

// =====================================================
// MERCHANT MEMBERSHIP
// Never accept tenant_id from the browser.
// =====================================================

async function resolveMerchant(
  userId: string,
): Promise<{
  success: boolean;
  status: number;
  error?: string;
  context?: MerchantContext;
}> {
  const { data: memberships, error } = await sb
    .from("tenant_members")
    .select("tenant_id, role")
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(2);

  if (error) {
    console.error("Membership lookup failed:", error);

    return {
      success: false,
      status: 500,
      error: "Could not verify merchant membership",
    };
  }

  if (!memberships || memberships.length === 0) {
    return {
      success: false,
      status: 403,
      error: "No active merchant membership found",
    };
  }

  if (memberships.length > 1) {
    return {
      success: false,
      status: 409,
      error:
        "Multiple merchant workspaces found. Workspace selection is required.",
    };
  }

  const membership = memberships[0];

  const { data: tenant, error: tenantError } = await sb
    .from("tenants")
    .select("id, is_active")
    .eq("id", membership.tenant_id)
    .maybeSingle();

  if (
    tenantError ||
    !tenant ||
    tenant.is_active === false
  ) {
    return {
      success: false,
      status: 403,
      error: "Merchant workspace is unavailable",
    };
  }

  return {
    success: true,
    status: 200,
    context: {
      userId,
      tenantId: membership.tenant_id,
      role: membership.role,
    },
  };
}

// =====================================================
// SUPER ADMIN AUTHORIZATION
//
// Configure SUPER_ADMIN_USER_IDS as a comma-separated
// list of trusted Supabase Auth user UUIDs.
// =====================================================

function isSuperAdmin(userId: string): boolean {
  const allowedIds = (
    Deno.env.get("SUPER_ADMIN_USER_IDS") || ""
  )
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return allowedIds.includes(userId);
}

// =====================================================
// AES-256-GCM TOKEN DECRYPTION
// Compatible with whatsapp-webhook/lib/encryption.ts
// =====================================================

function getEncryptionKey(): Uint8Array {
  const keyHex = Deno.env.get("ENCRYPTION_KEY") || "";

  if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error(
      "ENCRYPTION_KEY must contain exactly 64 hexadecimal characters",
    );
  }

  const bytes = new Uint8Array(32);

  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(
      keyHex.substring(i * 2, i * 2 + 2),
      16,
    );
  }

  return bytes;
}

async function decryptToken(
  cipherText: string,
): Promise<string> {
  if (!cipherText) {
    throw new Error("Encrypted WhatsApp token is missing");
  }

  const combined = Uint8Array.from(
    atob(cipherText),
    (character) => character.charCodeAt(0),
  );

  if (combined.length <= 12) {
    throw new Error("Encrypted WhatsApp token is invalid");
  }

  const iv = combined.slice(0, 12);
  const encryptedData = combined.slice(12);

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    getEncryptionKey(),
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    cryptoKey,
    encryptedData,
  );

  return new TextDecoder().decode(decrypted);
}

// =====================================================
// MERCHANT WHATSAPP SENDER
// No system credential fallback.
// =====================================================

async function sendMerchantWhatsAppMessage(
  recipient: string,
  message: string,
  phoneNumberId: string,
  accessToken: string,
): Promise<string | null> {
  if (!phoneNumberId?.trim() || !accessToken?.trim()) {
    console.error("Merchant WhatsApp credentials are incomplete");
    return null;
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "text",
          text: {
            preview_url: false,
            body: message,
          },
        }),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();

      console.error(
        "Merchant WhatsApp API rejected message:",
        response.status,
        errorText,
      );

      return null;
    }

    const result = await response.json();

    return result?.messages?.[0]?.id || null;
  } catch (error) {
    console.error("Merchant WhatsApp send failed:", error);
    return null;
  }
}

// =====================================================
// HELPERS
// =====================================================

async function readJson(
  req: Request,
): Promise<Record<string, any> | null> {
  try {
    const value = await req.json();

    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return null;
    }

    return value as Record<string, any>;
  } catch {
    return null;
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    .test(value);
}

function jsonResponse(
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}
