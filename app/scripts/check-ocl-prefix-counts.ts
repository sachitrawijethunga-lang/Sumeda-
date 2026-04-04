import "dotenv/config";

const OCL_BASE = "https://api.openconceptlab.org/orgs/CIEL/sources/CIEL/concepts/";
const OCL_VERSION_ID = String(process.env.OCL_VERSION_ID || "").trim();
const REQUEST_TIMEOUT_MS = 30000;

const checkPrefixCount = async (oclClass: string, prefix: string): Promise<number> => {
  const params = new URLSearchParams({
    source: "CIEL",
    concept_class: oclClass,
    q: `${prefix}*`,
    retired: "false",
    verbose: "false",
    limit: "1",
    page: "1",
  });

  if (OCL_VERSION_ID) {
    params.set("version", OCL_VERSION_ID);
  }

  const url = `${OCL_BASE}?${params.toString()}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      console.error(`HTTP ${response.status} for ${oclClass} prefix ${prefix}`);
      return 0;
    }

    const bodyText = await response.text();
    const payload = JSON.parse(bodyText) as unknown;

    // Try different response formats
    if (payload && typeof payload === "object") {
      const count = (payload as Record<string, unknown>).count;
      if (typeof count === "number") {
        return count;
      }
      
      const head_count = (payload as Record<string, unknown>).head_count;
      if (typeof head_count === "number") {
        return head_count;
      }

      // Check if it's a results wrapper
      const results = (payload as Record<string, unknown>).results;
      if (Array.isArray(results)) {
        // If we only got 1 result, the count should be available in the response somehow
        return results.length; // fallback: at least we got this many
      }
    }

    return 0;
  } catch (error) {
    console.error(`Error checking ${oclClass} prefix ${prefix}:`, error instanceof Error ? error.message : error);
    return 0;
  }
};

const main = async () => {
  if (!OCL_VERSION_ID) {
    console.error("OCL_VERSION_ID environment variable is required");
    process.exit(1);
  }

  console.log(`[Checking] OCL Version: ${OCL_VERSION_ID}\n`);

  const classes = ["Diagnosis", "Drug"];
  const prefixes = ["a", "d"];

  for (const oclClass of classes) {
    console.log(`\n=== ${oclClass} ===`);
    for (const prefix of prefixes) {
      const count = await checkPrefixCount(oclClass, prefix);
      console.log(`Prefix "${prefix}": ${count} concepts`);
      
      if (count > 10000) {
        console.log(`  ⚠️  EXCEEDS 10,000 - will need 2-letter prefixes`);
      }
    }
  }
};

main().catch((error) => {
  console.error("Failed:", error);
  process.exit(1);
});
