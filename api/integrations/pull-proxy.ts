interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

const DEFAULT_DET_SPK_URL = "https://sertifikasibag.com/logistik_home/api/det_spk.php";

function isBlockedLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower.endsWith(".local") ||
    lower.startsWith("169.254.") ||
    lower.startsWith("10.") ||
    lower.startsWith("192.168.")
  ) {
    return true;
  }
  return false;
}

function cleanParam(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Gunakan POST untuk proxy tarik API." });
    return;
  }

  try {
    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : (req.body as Record<string, unknown>) || {};

    const action = cleanParam(body.action).toUpperCase();
    const serverBaseUrl = (process.env.DET_SPK_API_URL || DEFAULT_DET_SPK_URL).trim();
    const serverApiKey = (process.env.DET_SPK_API_KEY || "").trim();

    // 1. Check whether DET_SPK_API_KEY is configured in Vercel Environment Variables (never returns the secret!)
    if (action === "CHECK_ENV_STATUS") {
      let host = "";
      try {
        host = new URL(serverBaseUrl).hostname;
      } catch {
        host = serverBaseUrl;
      }
      res.status(200).json({
        ok: true,
        env_configured: Boolean(serverApiKey),
        base_url: serverBaseUrl,
        base_host: host
      });
      return;
    }

    // 2. Official Server-Side Paginated Pull from det_spk.php (reads DET_SPK_API_KEY from Vercel Env!)
    const mode = cleanParam(body.mode).toUpperCase();
    if (mode === "SERVER_ENV_SMS" || action === "PULL_DET_SPK") {
      if (!serverApiKey) {
        res.status(503).json({
          ok: false,
          code: "ENV_KEY_MISSING",
          error:
            "Environment Variable DET_SPK_API_KEY belum dipasang di Vercel. Buka Vercel Dashboard -> Settings -> Environment Variables, tambahkan DET_SPK_API_KEY lalu Redeploy."
        });
        return;
      }

      const filters = (body.filters as Record<string, unknown>) || {};
      const perPage = Math.max(5, Math.min(500, Number(filters.per_page) || 500));
      const maxPages = Math.max(1, Math.min(10, Number(filters.max_pages) || 6));
      const useAfterNo = Boolean(filters.after_no && Number(filters.after_no) > 0);
      const sortMode =
        cleanParam(filters.sort) || (useAfterNo ? "no_asc" : "no_asc");

      const allRows: unknown[] = [];
      let currentPage = Math.max(1, Number(filters.page) || 1);
      let currentAfterNo = useAfterNo ? Number(filters.after_no) : 0;
      let pagesFetched = 0;
      let hasMore = false;
      let lastNo = currentAfterNo;
      let lastHttpStatus = 200;
      const startTime = Date.now();

      while (pagesFetched < maxPages) {
        const targetUrl = new URL(serverBaseUrl);
        targetUrl.searchParams.set("per_page", String(perPage));
        targetUrl.searchParams.set("sort", sortMode);
        targetUrl.searchParams.set("include_total", "0");

        if (useAfterNo) {
          targetUrl.searchParams.set("after_no", String(currentAfterNo));
          targetUrl.searchParams.set("page", "1");
        } else {
          targetUrl.searchParams.set("page", String(currentPage));
        }

        const noSpk = cleanParam(filters.no_spk);
        if (noSpk) {
          targetUrl.searchParams.set("no_spk", noSpk);
          if (cleanParam(filters.match) === "partial") {
            targetUrl.searchParams.set("match", "partial");
          }
        }
        const kapal = cleanParam(filters.kapal);
        if (kapal) targetUrl.searchParams.set("kapal", kapal);

        const q = cleanParam(filters.q);
        if (q) targetUrl.searchParams.set("q", q);

        const spkDateFrom = cleanParam(filters.spk_date_from);
        if (spkDateFrom) targetUrl.searchParams.set("spk_date_from", spkDateFrom);

        const spkDateTo = cleanParam(filters.spk_date_to);
        if (spkDateTo) targetUrl.searchParams.set("spk_date_to", spkDateTo);

        const dateFrom = cleanParam(filters.date_from);
        if (dateFrom) targetUrl.searchParams.set("date_from", dateFrom);

        const dateTo = cleanParam(filters.date_to);
        if (dateTo) targetUrl.searchParams.set("date_to", dateTo);

        if (filters.received_only) {
          targetUrl.searchParams.set("received_only", "1");
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14000);
        const upstreamRes = await fetch(targetUrl.toString(), {
          method: "GET",
          headers: {
            Accept: "application/json",
            "X-API-Key": serverApiKey
          },
          signal: controller.signal
        });
        clearTimeout(timer);

        lastHttpStatus = upstreamRes.status;
        const textBody = await upstreamRes.text();
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(textBody) as Record<string, unknown>;
        } catch {
          parsed = null;
        }

        if (!upstreamRes.ok || !parsed || parsed.ok === false) {
          const errDetail =
            (parsed && (parsed.error || parsed.message)) ||
            textBody.slice(0, 260) ||
            `HTTP ${upstreamRes.status}`;
          res.status(200).json({
            ok: false,
            http_status: upstreamRes.status,
            error: String(errDetail)
          });
          return;
        }

        const pageRows = Array.isArray(parsed.data) ? parsed.data : [];
        allRows.push(...pageRows);
        pagesFetched += 1;

        const meta = (parsed.meta as Record<string, unknown>) || {};
        const metaLastNo = Number(meta.last_no || 0);
        if (metaLastNo > lastNo) lastNo = metaLastNo;
        hasMore = Boolean(meta.has_more);

        if (!hasMore || pageRows.length === 0) {
          break;
        }

        if (useAfterNo) {
          if (metaLastNo <= currentAfterNo) break;
          currentAfterNo = metaLastNo;
        } else {
          currentPage += 1;
        }

        // Guard total execution time inside Vercel serverless limits
        if (Date.now() - startTime > 9500) {
          break;
        }
      }

      res.status(200).json({
        ok: true,
        http_status: lastHttpStatus,
        elapsed_ms: Date.now() - startTime,
        pages_fetched: pagesFetched,
        total_rows: allRows.length,
        has_more: hasMore,
        last_no: lastNo,
        data: allRows
      });
      return;
    }

    // 3. Fallback Custom URL Proxy Mode (for testing other HTTPS endpoints)
    const targetUrl = cleanParam(body.url);
    const authType = cleanParam(body.authType || "NONE").toUpperCase();
    const authHeader = cleanParam(body.authHeader || "X-API-Key");
    const authValue = cleanParam(body.authValue);

    if (!targetUrl) {
      res.status(400).json({ ok: false, error: "URL API tujuan wajib diisi." });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      res.status(400).json({ ok: false, error: "Format URL tidak valid. Gunakan https://..." });
      return;
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      res.status(400).json({ ok: false, error: "Hanya protokol HTTP/HTTPS yang didukung." });
      return;
    }

    if (isBlockedLocalHost(parsedUrl.hostname)) {
      res.status(400).json({
        ok: false,
        error: "Host jaringan lokal/private tidak dapat dijangkau dari server cloud Vercel."
      });
      return;
    }

    const headers: Record<string, string> = {
      Accept: "application/json"
    };
    if (authType === "API_KEY" && authValue) {
      headers[authHeader || "X-API-Key"] = authValue;
    } else if (authType === "BEARER" && authValue) {
      headers["Authorization"] = `Bearer ${authValue}`;
    } else if (authType === "BASIC" && authValue) {
      headers["Authorization"] = authValue.toLowerCase().startsWith("basic ")
        ? authValue
        : `Basic ${Buffer.from(authValue).toString("base64")}`;
    }

    const startTime = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);

    const upstreamRes = await fetch(parsedUrl.toString(), {
      method: "GET",
      headers,
      signal: controller.signal
    });
    clearTimeout(timer);

    const elapsedMs = Date.now() - startTime;
    const textBody = await upstreamRes.text();
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(textBody);
    } catch {
      parsedJson = null;
    }

    res.status(200).json({
      ok: upstreamRes.ok,
      http_status: upstreamRes.status,
      elapsed_ms: elapsedMs,
      is_json: parsedJson !== null,
      data: parsedJson,
      raw_preview: parsedJson === null ? textBody.slice(0, 600) : undefined
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal menghubungi server tujuan.";
    res.status(502).json({ ok: false, error: message });
  }
}
