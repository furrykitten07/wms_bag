import { createClient } from "@supabase/supabase-js";
import fs from "fs";

const SUPABASE_URL = "https://dribyqyzaacwwwlmyzpu.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRyaWJ5cXl6YWFjd3d3bG15enB1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAyMzMwNzUsImV4cCI6MjEwNTgwOTA3NX0.V2j_cWhUM9Aq-CEDY1xb8EBsikByY-TmN-k-eHioVgo";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const VALID_MR_COLUMNS = new Set([
  "id", "request_number", "tug5_number", "tug6_number",
  "vessel_name", "warehouse_name", "request_date", "requester_name",
  "work_order_ref", "account_code", "function_code", "delivery_address",
  "status", "items", "remarks",
  "aldi_signed", "aldi_signed_at", "aldi_signature_url",
  "alfin_signed", "alfin_signed_at", "alfin_signature_url",
  "emir_signed", "emir_signed_at", "emir_signature_url",
  "sumbono_signed", "sumbono_signed_at", "sumbono_signature_url",
  "created_at", "updated_at"
]);

function sanitize(record) {
  const clean = {};
  for (const [k, v] of Object.entries(record)) {
    if (VALID_MR_COLUMNS.has(k)) {
      clean[k] = v;
    }
  }
  return clean;
}

async function fetchAllExistingRequests() {
  const allRows = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("material_requests")
      .select("id, request_number, tug5_number, work_order_ref")
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error(`Failed to fetch existing requests: ${error.message}`);
    }
    if (!Array.isArray(data) || data.length === 0) {
      break;
    }
    allRows.push(...data);
    if (data.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return allRows;
}

async function run() {
  console.log("Loading scratch/november_tug5_generated.json...");
  const rawData = JSON.parse(fs.readFileSync("scratch/november_tug5_generated.json", "utf-8"));
  console.log(`Loaded ${rawData.length} November TUG 5 requests.`);

  const sanitizedRows = rawData.map(sanitize);

  const { count: initialCount } = await supabase
    .from("material_requests")
    .select("*", { count: "exact", head: true });
  console.log(`Initial Supabase material_requests count: ${initialCount}`);

  const existingRows = await fetchAllExistingRequests();
  const existingNonNovSpks = new Set();

  for (const row of existingRows) {
    const id = String(row.id || "");
    const reqNum = String(row.request_number || "");
    const isTug6 = reqNum.startsWith("MR6-");
    const isPrevNov = id.startsWith("mr-november-");
    if (isTug6 || isPrevNov) {
      continue;
    }
    const spk = String(row.work_order_ref || "").trim().toUpperCase();
    if (spk) {
      existingNonNovSpks.add(spk);
    }
  }

  const toUpsert = [];
  const skipped = [];

  for (const row of sanitizedRows) {
    const spk = String(row.work_order_ref || "").trim().toUpperCase();
    if (spk && existingNonNovSpks.has(spk)) {
      skipped.push(row.work_order_ref);
    } else {
      toUpsert.push(row);
    }
  }

  console.log(`Skipped ${skipped.length} SPKs already entered manually in Supabase: ${skipped.join(", ")}`);
  console.log(`Upserting ${toUpsert.length} new November TUG 5 requests...`);

  const batchSize = 25;
  let successCount = 0;
  for (let i = 0; i < toUpsert.length; i += batchSize) {
    const chunk = toUpsert.slice(i, i + batchSize);
    const { error } = await supabase
      .from("material_requests")
      .upsert(chunk, { onConflict: "id" });

    if (error) {
      console.error(`Error upserting chunk ${i + 1} - ${i + chunk.length}:`, error.message);
      throw error;
    }
    successCount += chunk.length;
    console.log(`✓ Successfully upserted ${i + 1} - ${i + chunk.length} (${successCount}/${toUpsert.length})`);
  }

  const { count: finalCount } = await supabase
    .from("material_requests")
    .select("*", { count: "exact", head: true });

  const { data: novData, error: novErr } = await supabase
    .from("material_requests")
    .select("id, request_number, tug5_number")
    .gte("request_date", "2026-11-01")
    .lte("request_date", "2026-11-30");

  if (novErr) {
    throw new Error(`Failed counting November rows: ${novErr.message}`);
  }

  const novTug5Count = (novData || []).filter(
    r => !String(r.request_number || "").startsWith("MR6-") && !(!r.tug5_number)
  ).length;

  console.log(`Final Supabase material_requests count: ${finalCount}`);
  console.log(`Final November 2026 TUG 5 count in Supabase: ${novTug5Count}`);
  console.log("Seeding November TUG 5 to Supabase completed successfully!");
}

run().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
