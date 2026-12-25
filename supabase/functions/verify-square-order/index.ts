import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const SERVICE_KEY = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const ALLOWED_ORIGINS = new Set([
  "https://myra-co.com",
  "https://www.myra-co.com",
  "https://myra-co-website.pages.dev",
]);

function json(body: unknown, status = 200, origin: string | null = null) {
  const allowedOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://myra-co.com";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://myra-co.com",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed." }, 403, origin);
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, origin);
  if (!SUPABASE_URL || !SERVICE_KEY) return json({ error: "Order verification is not configured." }, 503, origin);

  try {
    const body = await req.json();
    const orderId = String(body?.orderId || "").trim();
    if (!orderId || orderId.length > 100 || /\\s/.test(orderId)) {
      return json({ error: "A valid Square order reference is required." }, 400, origin);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: order, error } = await admin
      .from("orders")
      .select("status,paid_at,items,promo_code")
      .eq("square_order_id", orderId)
      .maybeSingle();

    if (error) {
      console.error("Order verification lookup failed:", error.message);
      return json({ error: "Could not verify this order yet." }, 500, origin);
    }
    if (!order) return json({ found: false, paid: false }, 200, origin);

    const paid = order.status === "paid" || Boolean(order.paid_at);
    const items = paid && Array.isArray(order.items)
      ? order.items.map((item: any) => ({
          product_id: Number(item?.product_id),
          quantity: Number(item?.quantity),
          size: String(item?.size || ""),
          colour: String(item?.colour || ""),
        })).filter((item: any) =>
          Number.isSafeInteger(item.product_id) && item.product_id > 0 &&
          Number.isSafeInteger(item.quantity) && item.quantity > 0
        )
      : [];

    return json({
      found: true,
      paid,
      status: paid ? "paid" : String(order.status || "pending"),
      items,
      promoCode: paid ? String(order.promo_code || "") : "",
    }, 200, origin);
  } catch (error) {
    console.error("Order verification failed:", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "Could not verify this order yet." }, 500, origin);
  }
});
