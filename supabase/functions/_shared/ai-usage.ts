type UsageRecordInput = {
  tenantId: string | null;
  requestId: string | null;
  model: string;
  source: "WHATSAPP" | "DASHBOARD";
  usage: Record<string, any> | null | undefined;
};

function numeric(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function tokenCount(value: unknown): number | null {
  const parsed = numeric(value);
  return parsed === null ? null : Math.trunc(parsed);
}

export async function recordSabiAIUsage(admin: any, input: UsageRecordInput): Promise<void> {
  try {
    const usage = input.usage && typeof input.usage === "object" ? input.usage : {};
    const inputTokens = tokenCount(usage.prompt_tokens ?? usage.input_tokens);
    const outputTokens = tokenCount(usage.completion_tokens ?? usage.output_tokens);
    const cachedInputTokens = tokenCount(
      usage.prompt_tokens_details?.cached_tokens ??
      usage.input_tokens_details?.cached_tokens ??
      usage.cached_input_tokens
    );
    const totalTokens = tokenCount(usage.total_tokens) ??
      (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null);

    let estimatedCostUsd: number | null = numeric(usage.cost);
    let pricingStatus = estimatedCostUsd !== null ? "PROVIDER_REPORTED" : "UNPRICED";
    const { data: rates, error: rateError } = await admin
      .from("sabi_ai_model_pricing")
      .select("input_usd_per_million,cached_input_usd_per_million,output_usd_per_million")
      .eq("provider", "arena")
      .eq("model", input.model)
      .lte("effective_from", new Date().toISOString())
      .or("effective_to.is.null,effective_to.gt." + new Date().toISOString())
      .order("effective_from", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (estimatedCostUsd === null && !rateError && rates && inputTokens !== null && outputTokens !== null &&
      rates.input_usd_per_million !== null &&
      rates.output_usd_per_million !== null) {
      const cached = Math.min(cachedInputTokens ?? 0, inputTokens);
      const cachedRate = rates.cached_input_usd_per_million;
      if (cached === 0 || cachedRate !== null) {
        const uncached = inputTokens - cached;
        estimatedCostUsd = (
          uncached * Number(rates.input_usd_per_million) +
          cached * Number(cachedRate ?? rates.input_usd_per_million) +
          outputTokens * Number(rates.output_usd_per_million)
        ) / 1_000_000;
        pricingStatus = "ESTIMATED";
      }
    }

    const { error } = await admin.from("sabi_ai_usage_events").insert({
      tenant_id: input.tenantId,
      request_id: input.requestId,
      provider: "arena",
      model: input.model,
      source: input.source,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cached_input_tokens: cachedInputTokens,
      total_tokens: totalTokens,
      estimated_cost_usd: estimatedCostUsd,
      pricing_status: pricingStatus,
      provider_usage: usage,
    });
    if (error) console.error("[SABI_AI_USAGE] Could not save token usage:", error.message);
  } catch (error) {
    console.error("[SABI_AI_USAGE] Usage recording failed:", error instanceof Error ? error.message : "unknown error");
  }
}
