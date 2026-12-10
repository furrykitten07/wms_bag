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

    const targetUrl = String(body.url || "").trim();
    const authType = String(body.authType || "NONE").toUpperCase();
    const authHeader = String(body.authHeader || "X-API-KEY").trim();
    const authValue = String(body.authValue || "").trim();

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
      headers[authHeader || "X-API-KEY"] = authValue;
    } else if (authType === "BEARER" && authValue) {
      headers["Authorization"] = `Bearer ${authValue}`;
    } else if (authType === "BASIC" && authValue) {
      headers["Authorization"] = authValue.toLowerCase().startsWith("basic ")
        ? authValue
        : `Basic ${Buffer.from(authValue).toString("base64")}`;
    }

    const startTime = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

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
