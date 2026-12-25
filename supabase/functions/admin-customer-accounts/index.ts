import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const SERVICE_KEY = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ADMIN_USER_ID = "e85ed60b-a6bb-4847-bb72-5227bd2a4f63";
const ADMIN_EMAIL = "myra.thread@gmail.com";
const ALLOWED_ORIGINS = new Set(["https://myra-co.com","https://www.myra-co.com","https://myra-co-website.pages.dev"]);

function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type":"application/json",
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://myra-co.com",
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Vary":"Origin"
  }});
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", {headers:{
    "Access-Control-Allow-Origin":origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://myra-co.com",
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods":"POST, OPTIONS"
  }});
  if (req.method !== "POST") return reply({error:"Method not allowed."},405,origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({error:"Origin not allowed."},403,origin);
  if (!SUPABASE_URL || !SERVICE_KEY) return reply({error:"Customer account service is not configured."},500,origin);

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\\s+/i,"");
    if (!token || token === authorization) return reply({error:"Sign in as the store administrator."},401,origin);
    const admin = createClient(SUPABASE_URL,SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data: authData,error:authError} = await admin.auth.getUser(token);
    const caller = authData?.user;
    if (authError || !caller || caller.id !== ADMIN_USER_ID || caller.email?.toLowerCase() !== ADMIN_EMAIL) {
      return reply({error:"You are not authorised to manage customer accounts."},403,origin);
    }

    const body = await req.json().catch(()=>({}));
    const action = String(body?.action || "");
    if (action === "list") {
      const users: Array<{id:string,email?:string,created_at:string,last_sign_in_at?:string,user_metadata?:Record<string,unknown>,email_confirmed_at?:string}> = [];
      for (let page=1; page<=20; page++) {
        const {data,error} = await admin.auth.admin.listUsers({page,perPage:1000});
        if (error) throw error;
        const batch = data.users || [];
        users.push(...batch.filter(user => user.id !== ADMIN_USER_ID).map(user => ({
          id:user.id,
          email:user.email || "",
          created_at:user.created_at,
          last_sign_in_at:user.last_sign_in_at || "",
          user_metadata:user.user_metadata || {},
          email_confirmed_at:user.email_confirmed_at || ""
        })));
        if (batch.length < 1000) break;
      }
      return reply({success:true,users},200,origin);
    }

    if (action === "delete") {
      const userId = String(body?.userId || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
        return reply({error:"Choose a valid customer account."},400,origin);
      }
      if (userId === ADMIN_USER_ID) return reply({error:"The administrator account cannot be deleted here."},400,origin);
      const {data: targetData,error:targetError} = await admin.auth.admin.getUserById(userId);
      if (targetError || !targetData?.user) return reply({error:"This customer account could not be found. Refresh the list."},404,origin);
      const targetEmail = String(targetData.user.email || "").toLowerCase();
      if (targetEmail === ADMIN_EMAIL) return reply({error:"The store administrator account cannot be deleted here."},400,origin);

      // Keep paid order and accounting history, but detach it from the deleted login.
      const {error:orderError} = await admin.from("orders").update({customer_id:null}).eq("customer_id",userId);
      if (orderError) throw orderError;
      const {error:deleteError} = await admin.auth.admin.deleteUser(userId);
      if (deleteError) throw deleteError;
      return reply({success:true,deleted:true,email:targetEmail,message:"Customer login deleted. Existing order and payment records were preserved."},200,origin);
    }
    return reply({error:"Unsupported action."},400,origin);
  } catch (error) {
    console.error("Admin customer account operation failed:",error instanceof Error ? error.message : "Unknown error");
    return reply({error:error instanceof Error ? error.message : "Could not complete the account operation."},500,origin);
  }
});