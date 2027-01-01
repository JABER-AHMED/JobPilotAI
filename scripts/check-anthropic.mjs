// Confirm model access using metadata only. Never submit prompts, CVs or application data.
const model = process.env.ANTHROPIC_MODEL?.trim();
const key = process.env.ANTHROPIC_API_KEY?.trim();
if (!model || !key || !/^[a-zA-Z0-9._-]+$/.test(model)) {
  console.error("Set ANTHROPIC_MODEL and ANTHROPIC_API_KEY in .env.local.");
  process.exitCode = 1;
} else {
  try {
    const response = await fetch("https://api.anthropic.com/v1/models/" + encodeURIComponent(model), {
      headers: { "anthropic-version":"2023-06-01", "x-api-key":key },
      signal:AbortSignal.timeout(15000), redirect:"error",
    });
    if (response.ok && (await response.json()).type === "model") console.log("Model metadata accessible. No generation requested.");
    else {
      console.error("Model access unconfirmed. HTTP", response.status);
      process.exitCode = 1;
    }
  } catch {
    console.error("Model metadata request failed. Check network access.");
    process.exitCode = 1;
  }
}
