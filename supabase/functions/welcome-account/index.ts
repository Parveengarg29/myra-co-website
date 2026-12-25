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

function reply(body: unknown, status: number, origin: string | null) {
  const allowedOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://myra-co.com";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    },
  });
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character] || character));
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: {
      "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://myra-co.com",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    }});
  }
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed." }, 403, origin);
  if (!SUPABASE_URL || !SERVICE_KEY) return reply({ error: "Welcome email service is not configured." }, 500, origin);

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token || token === authorization) return reply({ error: "Please sign in to continue." }, 401, origin);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData?.user) return reply({ error: "Your session could not be verified. Please sign in again." }, 401, origin);

    const user = authData.user;
    if (!user.email || !user.email_confirmed_at) {
      return reply({ error: "Please verify your email address before receiving your welcome email." }, 403, origin);
    }
    if (user.app_metadata?.myra_account_welcome_sent_at) {
      return reply({ success: true, alreadySent: true }, 200, origin);
    }

    const resendKey = Deno.env.get("RESEND_API_KEY") || "";
    if (!resendKey) return reply({ error: "Welcome email delivery is not configured yet." }, 503, origin);

    const firstName = String(user.user_metadata?.full_name || "").trim().split(/\s+/)[0] || "there";
    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + resendKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "myra-account-welcome-" + user.id,
      },
      body: JSON.stringify({
        from: "MYRA & CO. <offers@mail.myra-co.com>",
        to: [user.email],
        reply_to: "myra.thread@gmail.com",
        subject: "Welcome to MYRA & CO.",
        html: `<!doctype html><html><body style="margin:0;background:#f7f2ed;padding:32px 12px;font-family:Arial,sans-serif;color:#38271f"><div style="max-width:560px;margin:0 auto;background:#fffaf6;border:1px solid #eadfd6;padding:38px 28px;text-align:center"><p style="letter-spacing:3px;font-size:12px;color:#8a6d5b">MYRA &amp; CO.</p><h1 style="font-family:Georgia,serif;font-size:28px;font-weight:400">Welcome, ${escapeHtml(firstName)}.</h1><p style="font-size:15px;line-height:1.8">Thank you for creating an account with MYRA &amp; CO. We’re delighted to have you with us.</p><p style="font-size:14px;line-height:1.8">Your account makes it easy to keep your orders together and follow your delivery or pickup updates.</p><p style="margin:30px 0"><a href="https://myra-co.com" style="display:inline-block;background:#4b3529;color:#fff;text-decoration:none;padding:14px 28px;letter-spacing:1px;font-size:12px">EXPLORE THE COLLECTION</a></p><p style="font-size:12px;line-height:1.7;color:#806c5d">Questions? Reply to this email or contact <a href="mailto:myra.thread@gmail.com" style="color:#4b3529">myra.thread@gmail.com</a>.</p><p style="margin-top:28px;font-size:10px;letter-spacing:2px;color:#9b8b80">CLOTHING · JEWELLERY · ACCESSORIES</p></div></body></html>`,
        text: "Welcome to MYRA & CO., " + firstName + ". Thank you for creating an account. You can now keep your orders together and follow delivery or pickup updates. Explore the collection at https://myra-co.com. Questions? myra.thread@gmail.com",
      }),
    });

    if (!emailResponse.ok) {
      const detail = await emailResponse.text();
      console.error("Welcome email delivery failed:", emailResponse.status, detail.slice(0, 400));
      return reply({ error: "Your account is ready, but the welcome email could not be sent just yet." }, 502, origin);
    }

    const sentAt = new Date().toISOString();
    const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
      app_metadata: { ...(user.app_metadata || {}), myra_account_welcome_sent_at: sentAt },
    });
    if (updateError) {
      console.error("Could not record welcome email status:", updateError.message);
      // The Resend idempotency key prevents duplicate delivery on a retry.
    }
    return reply({ success: true, sent: true }, 200, origin);
  } catch (error) {
    console.error("Welcome account function error:", error instanceof Error ? error.message : "Unknown error");
    return reply({ error: "We could not send your welcome email. Please try again later." }, 500, origin);
  }
});
