import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const SUPABASE_SERVICE_KEY =
  secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const SQUARE_API_VERSION = "2026-12-16";
const SQUARE_ENVIRONMENT = (Deno.env.get("SQUARE_ENVIRONMENT") || "sandbox").trim().toLowerCase();
const SQUARE_ACCESS_TOKEN = SQUARE_ENVIRONMENT === "production"
  ? (Deno.env.get("SQUARE_PRODUCTION_ACCESS_TOKEN") || "")
  : (Deno.env.get("SQUARE_ACCESS_TOKEN") || "");
const SQUARE_LOCATION_ID = SQUARE_ENVIRONMENT === "production"
  ? (Deno.env.get("SQUARE_PRODUCTION_LOCATION_ID") || "")
  : (Deno.env.get("SQUARE_LOCATION_ID") || "LCC3BQCYVJ09V");
if (!["sandbox", "production"].includes(SQUARE_ENVIRONMENT)) {
  throw new Error("SQUARE_ENVIRONMENT must be either sandbox or production.");
}
const SQUARE_BASE_URL = SQUARE_ENVIRONMENT === "production"
  ? "https://connect.squareup.com"
  : "https://connect.squareupsandbox.com";
const SHIPPING_FEE_CENTS = 1200; // $12.00 CAD flat Canada-wide shipping

const ALLOWED_ORIGINS = new Set([
  "https://myra-co.com",
  "https://www.myra-co.com",
  "https://myra-co-website.pages.dev",
]);

const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://myra-co.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json({ error: "Origin not allowed." }, 403, origin);
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, origin);
  }

  if (!SUPABASE_SERVICE_KEY) {
    return json({ error: "Store order service is not configured." }, 500, origin);
  }
  if (!SQUARE_ACCESS_TOKEN) {
    return json({ error: "Square " + SQUARE_ENVIRONMENT + " access token is not configured yet." }, 503, origin);
  }
  if (!SQUARE_LOCATION_ID) {
    return json({ error: "Square " + SQUARE_ENVIRONMENT + " location ID is not configured yet." }, 503, origin);
  }

  try {
    const body = await req.json();
    const rawItems = body?.items;
    const fulfillmentMethod = body?.fulfillmentMethod === "pickup" ? "pickup" : "shipping";
    const taxRates: Record<string, number> = {
      AB: 5, BC: 5, MB: 5, NB: 15, NL: 15, NS: 14, ON: 13,
      PE: 15, QC: 5, SK: 5, NT: 5, NU: 5, YT: 5,
    };
    const rawShippingAddress = body?.shippingAddress && typeof body.shippingAddress === "object"
      ? body.shippingAddress
      : {};
    const shippingAddress = {
      addressLine1: String(rawShippingAddress.addressLine1 || "").trim(),
      addressLine2: String(rawShippingAddress.addressLine2 || "").trim(),
      city: String(rawShippingAddress.city || "").trim(),
      province: String(rawShippingAddress.province || "").trim().toUpperCase(),
      postalCode: String(rawShippingAddress.postalCode || "").trim().toUpperCase().replace(/\s+/g, " "),
    };
    if (fulfillmentMethod === "shipping") {
      const validPostalCode = /^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/.test(shippingAddress.postalCode);
      if (shippingAddress.addressLine1.length < 3 || shippingAddress.addressLine1.length > 100 ||
          shippingAddress.addressLine2.length > 100 ||
          shippingAddress.city.length < 2 || shippingAddress.city.length > 70 ||
          shippingAddress.postalCode.length > 7 || !validPostalCode ||
          !Object.prototype.hasOwnProperty.call(taxRates, shippingAddress.province)) {
        return json({ error: "Please enter a complete Canadian shipping address, including city, province and a valid postal code." }, 400, origin);
      }
    }
    const taxProvince = fulfillmentMethod === "pickup" ? "ON" : shippingAddress.province;
    const gstHstRate = taxRates[taxProvince];
    if (!gstHstRate) {
      return json({ error: "We could not determine GST/HST for this delivery address. Please check the province and try again." }, 400, origin);
    }
    const gstHstName = gstHstRate > 5 ? "HST" : "GST";
    const welcomeCode = String(body?.welcomeCode || "").trim().toUpperCase();

    if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 20) {
      return json({ error: "Your cart must contain between 1 and 20 different products." }, 400, origin);
    }

    const selectionsById = new Map<number, Array<{ quantity: number; size: string; colour: string }>>();
    for (const item of rawItems) {
      const id = Number(item?.id);
      const quantity = Number(item?.quantity);
      const size = String(item?.size || "").trim();
      const colour = String(item?.colour || "").trim();
      if (!Number.isSafeInteger(id) || id <= 0 ||
          !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20 ||
          size.length > 40 || colour.length > 40) {
        return json({ error: "One of the cart items is invalid." }, 400, origin);
      }
      const selections = selectionsById.get(id) || [];
      selections.push({ quantity, size, colour });
      selectionsById.set(id, selections);
    }

    const ids = [...selectionsById.keys()];
    const totalQuantity = [...selectionsById.values()].flat().reduce((sum, item) => sum + item.quantity, 0);
    if (totalQuantity > 40) {
      return json({ error: "The maximum quantity per checkout is 40 items." }, 400, origin);
    }

    

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: products, error: productsError } = await supabaseAdmin
      .from("products")
      .select("id,name,price,stock,is_active,sizes,colours,out_of_stock_colours")
      .in("id", ids)
      .eq("is_active", true);

    if (productsError) {
      console.error("Product lookup failed:", productsError.message);
      return json({ error: "We could not verify your cart. Please try again." }, 500, origin);
    }

    if (!products || products.length !== ids.length) {
      return json({ error: "One or more products are no longer available." }, 400, origin);
    }

    const lineItems = [];
    const orderSnapshot = [];
    let subtotalCents = 0;

    for (const product of products) {
      const selections = selectionsById.get(Number(product.id)) || [];
      const productQuantity = selections.reduce((sum, item) => sum + item.quantity, 0);
      const stock = Number(product.stock ?? 0);
      const price = Number(product.price);
      if (!Number.isInteger(stock) || stock < productQuantity) {
        return json({ error: product.name + " does not have enough stock available." }, 409, origin);
      }
      if (!Number.isFinite(price) || price < 0) {
        return json({ error: "A product has an invalid price. Please contact the store." }, 500, origin);
      }
      const availableSizes = String(product.sizes || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
      const availableColours = String(product.colours || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
      const unavailableColours = Array.isArray(product.out_of_stock_colours)
        ? product.out_of_stock_colours.map((value: unknown) => String(value || "").trim().toLowerCase())
        : [];
      const unitPriceCents = Math.round(price * 100);
      if (unitPriceCents <= 0) {
        return json({ error: product.name + " has an invalid price." }, 500, origin);
      }

      for (const selection of selections) {
        if (availableSizes.length && !availableSizes.includes(selection.size.toLowerCase())) {
          return json({ error: "Please choose a valid size for " + product.name + "." }, 400, origin);
        }
        if (availableColours.length && !availableColours.includes(selection.colour.toLowerCase())) {
          return json({ error: "Please choose a valid colour for " + product.name + "." }, 400, origin);
        }
        if (selection.colour && unavailableColours.includes(selection.colour.toLowerCase())) {
          return json({
            error: product.name + " in " + selection.colour + " is currently out of stock. Please remove it from your bag or choose another colour."
          }, 409, origin);
        }
        const optionNote = [
          selection.size ? "Size: " + selection.size : "",
          selection.colour ? "Colour: " + selection.colour : "",
        ].filter(Boolean).join(" · ");
        const lineName = String(product.name || "MYRA & CO. item").slice(0, 512);
        subtotalCents += unitPriceCents * selection.quantity;
        lineItems.push({
          name: lineName,
          quantity: String(selection.quantity),
          base_price_money: { amount: unitPriceCents, currency: "CAD" },
          item_type: "ITEM",
          ...(optionNote ? { note: optionNote.slice(0, 500) } : {}),
        });
        orderSnapshot.push({
          product_id: product.id,
          name: product.name,
          quantity: selection.quantity,
          size: selection.size || null,
          colour: selection.colour || null,
          unit_price_cents: unitPriceCents,
        });
      }
    }

    if (subtotalCents > 10_000_000) {
      return json({ error: "This cart exceeds the maximum checkout amount. Please contact us." }, 400, origin);
    }

    // Canada-wide shipping is free when merchandise subtotal reaches $120 CAD.
    const shippingFeeCents = fulfillmentMethod === "shipping" && subtotalCents < 12_000 ? SHIPPING_FEE_CENTS : 0;
    let welcomeSignup: { id: string } | null = null;
    let reservationToken: string | null = null;
    let discountAmountCents = 0;

    if (welcomeCode) {
      const { data: signup, error: signupError } = await supabaseAdmin
        .from("welcome_signups")
        .select("id,promo_code,redeemed_at,reserved_until,reservation_token")
        .eq("promo_code", welcomeCode)
        .maybeSingle();

      if (signupError) {
        console.error("Welcome code lookup failed:", signupError.message);
        return json({ error: "We could not verify your welcome offer. Please try again." }, 500, origin);
      }
      if (!signup || signup.redeemed_at) {
        return json({ error: "This welcome code is invalid or has already been used." }, 400, origin);
      }

      reservationToken = crypto.randomUUID();
      const reservationExpiry = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const nowIso = new Date().toISOString();
      const { data: reservation, error: reserveError } = await supabaseAdmin
        .from("welcome_signups")
        .update({
          reservation_token: reservationToken,
          reserved_until: reservationExpiry,
          reserved_order_id: null,
        })
        .eq("id", signup.id)
        .is("redeemed_at", null)
        .or("reserved_until.is.null,reserved_until.lt." + nowIso)
        .select("id")
        .maybeSingle();

      if (reserveError || !reservation) {
        return json({ error: "This welcome offer is currently being used or has already been redeemed. Please try again later." }, 409, origin);
      }

      welcomeSignup = { id: signup.id };
      discountAmountCents = Math.round(subtotalCents * 0.10);
    }

    const idempotencyKey = crypto.randomUUID();
    const squareBody: Record<string, unknown> = {
      idempotency_key: idempotencyKey,
      description: "MYRA & CO. online store order",
      order: {
        location_id: SQUARE_LOCATION_ID,
        line_items: lineItems,
        taxes: [{
          uid: "myra_gst_hst",
          name: gstHstName + " " + gstHstRate + "%",
          percentage: String(gstHstRate),
          scope: "ORDER",
        }],
        ...(welcomeSignup ? {
          discounts: [{
            uid: "myra_welcome10",
            name: "MYRA & CO. Welcome 10% discount",
            type: "FIXED_PERCENTAGE",
            percentage: "10",
            scope: "ORDER",
          }],
        } : {}),
      },
      checkout_options: {
        redirect_url: "https://myra-co.com/order-confirmation.html",
        merchant_support_email: "myra.thread@gmail.com",
        ask_for_shipping_address: fulfillmentMethod === "shipping",
        ...(shippingFeeCents > 0 ? {
          shipping_fee: {
            name: "Canada-wide shipping",
            charge: { amount: shippingFeeCents, currency: "CAD" },
          },
        } : {}),
        phone_collection: "OPTIONAL",
      },
      ...(fulfillmentMethod === "shipping" ? {
        pre_populated_data: {
          buyer_address: {
            address_line_1: shippingAddress.addressLine1,
            ...(shippingAddress.addressLine2 ? { address_line_2: shippingAddress.addressLine2 } : {}),
            locality: shippingAddress.city,
            administrative_district_level_1: taxProvince,
            postal_code: shippingAddress.postalCode,
            country: "CA",
          },
        },
      } : {}),
      payment_note: fulfillmentMethod === "shipping"
        ? "MYRA & CO. online order - Canada-wide shipping"
        : "MYRA & CO. online order - Brampton pickup",
    };

    const squareResponse = await fetch(
      SQUARE_BASE_URL + "/v2/online-checkout/payment-links",
      {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + SQUARE_ACCESS_TOKEN,
          "Square-Version": SQUARE_API_VERSION,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(squareBody),
      },
    );

    const squareResult = await squareResponse.json();
    if (!squareResponse.ok || !squareResult?.payment_link?.url) {
      console.error("Square checkout error:", JSON.stringify(squareResult?.errors || squareResult));
      if (welcomeSignup && reservationToken) {
        await supabaseAdmin.from("welcome_signups").update({
          reservation_token: null, reserved_until: null, reserved_order_id: null
        }).eq("id", welcomeSignup.id).eq("reservation_token", reservationToken);
      }
      return json({ error: "Square could not create checkout. Please try again or contact the store." }, 502, origin);
    }

    const paymentLink = squareResult.payment_link;
    const squareCreatedOrder = (squareResult.related_resources?.orders || []).find(
      (item: any) => item.id === paymentLink.order_id
    ) || squareResult.related_resources?.orders?.[0] || null;
    const fallbackSubtotalAfterDiscount = subtotalCents - discountAmountCents + (shippingFeeCents || 0);
    const fallbackTaxCents = Math.round(fallbackSubtotalAfterDiscount * gstHstRate / 100);
    const taxAmountCents = Number(squareCreatedOrder?.total_tax_money?.amount ?? fallbackTaxCents);
    const fallbackTotal = fallbackSubtotalAfterDiscount + taxAmountCents;
    const totalAmountCents = Number(squareCreatedOrder?.total_money?.amount ?? fallbackTotal);
    const { error: orderInsertError } = await supabaseAdmin.from("orders").insert({
      square_payment_link_id: paymentLink.id,
      square_order_id: paymentLink.order_id || null,
      checkout_url: paymentLink.url,
      status: "pending",
      items: orderSnapshot,
      total_amount_cents: totalAmountCents,
      currency: "CAD",
      fulfillment_method: fulfillmentMethod,
      tax_province: taxProvince,
      gst_hst_rate: gstHstRate,
      tax_amount_cents: taxAmountCents,
      welcome_signup_id: welcomeSignup?.id || null,
      promo_code: welcomeCode || null,
      discount_amount_cents: discountAmountCents,
    });

    if (orderInsertError) {
      console.error("Order record insert failed:", orderInsertError.message);
      if (welcomeSignup && reservationToken) {
        await supabaseAdmin.from("welcome_signups").update({
          reservation_token: null, reserved_until: null, reserved_order_id: null
        }).eq("id", welcomeSignup.id).eq("reservation_token", reservationToken);
      }
      try {
        await fetch(SQUARE_BASE_URL + "/v2/online-checkout/payment-links/" + paymentLink.id, {
          method: "DELETE",
          headers: {
            "Authorization": "Bearer " + SQUARE_ACCESS_TOKEN,
            "Square-Version": SQUARE_API_VERSION,
          },
        });
      } catch (_) {
        // The orphaned link will not be returned to the customer.
      }
      return json({ error: "We could not save your order. Please try again." }, 500, origin);
    }

    if (welcomeSignup && reservationToken) {
      await supabaseAdmin.from("welcome_signups").update({
        reserved_order_id: paymentLink.order_id || null,
      }).eq("id", welcomeSignup.id).eq("reservation_token", reservationToken);
    }

    return json({
      checkoutUrl: paymentLink.url,
      orderId: paymentLink.order_id,
      paymentLinkId: paymentLink.id,
      currency: "CAD",
      totalAmountCents,
      discountAmountCents,
      promoCode: welcomeCode || null,
      shippingFeeCents,
      taxProvince,
      gstHstRate,
      taxAmountCents,
      freeShipping: fulfillmentMethod === "shipping" && shippingFeeCents === 0,
    }, 200, origin);
  } catch (error) {
    console.error("Checkout error:", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "Checkout could not be started. Please try again." }, 500, origin);
  }
});
