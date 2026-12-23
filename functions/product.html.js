const SUPABASE_URL = "https://kbiydvatzjndkcjoivah.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_59sPUj1L4Yz6Tax9ITl6sQ_ih7eJ7ww";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[character]));
}
function safeImage(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}
function sendHtml(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=900",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin"
    }
  });
}

export async function onRequest(context) {
  const request = context.request;
  if (request.method !== "GET" && request.method !== "HEAD") return context.next();
  const userAgent = request.headers.get("user-agent") || "";
  const isCrawler = /facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp|pinterestbot|googlebot|google-inspectiontool|bingbot|applebot/i.test(userAgent);
  if (!isCrawler) return context.next();

  const requestUrl = new URL(request.url);
  const rawId = requestUrl.searchParams.get("id") || "";
  if (!/^\d+$/.test(rawId)) return context.next();

  try {
    const apiUrl = new URL(SUPABASE_URL + "/rest/v1/products");
    apiUrl.searchParams.set("select", "id,name,description,price,category,stock,image_url,gallery_images,colour_images,colours,material,fit");
    apiUrl.searchParams.set("id", "eq." + rawId);
    apiUrl.searchParams.set("is_active", "eq.true");
    apiUrl.searchParams.set("limit", "1");
    const response = await fetch(apiUrl.toString(), {
      headers: {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Accept": "application/json"
      }
    });
    if (!response.ok) return sendHtml("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>MYRA &amp; CO.</title><meta name=\"robots\" content=\"noindex\"></head><body><h1>Product temporarily unavailable</h1></body></html>", 503);

    const rows = await response.json();
    const product = Array.isArray(rows) ? rows[0] : null;
    if (!product) return sendHtml("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Product not found · MYRA &amp; CO.</title><meta name=\"robots\" content=\"noindex\"></head><body><h1>Product not found</h1><a href=\"/\">Return to MYRA &amp; CO.</a></body></html>", 404);

    const name = String(product.name || "MYRA & CO. product").trim();
    const category = String(product.category || "Women's collection").trim();
    const detail = String(product.description || "").replace(/\s+/g, " ").trim();
    const description = (detail || "Discover " + name + " from MYRA & CO. Shop thoughtfully selected women's clothing and accessories online across Canada.").slice(0, 300);
    const canonical = "https://myra-co.com/product.html?id=" + encodeURIComponent(String(product.id));
    const images = [...new Set([
      safeImage(product.image_url),
      ...(Array.isArray(product.gallery_images) ? product.gallery_images.map(safeImage) : []),
      ...Object.values(product.colour_images || {}).map(safeImage)
    ].filter(Boolean))];
    const image = images[0] || "https://myra-co.com/assets/myra-winter-hero.webp";
    const price = Number(product.price);
    const hasPrice = Number.isFinite(price) && price > 0;
    const availability = Number(product.stock || 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
    const schema = {
      "@context": "https://schema.org",
      "@type": "Product",
      name,
      description,
      image: images.length ? images : [image],
      category,
      brand: { "@type": "Brand", name: "MYRA & CO." },
      ...(product.colours ? { color: String(product.colours) } : {}),
      ...(hasPrice ? {
        offers: {
          "@type": "Offer",
          url: canonical,
          priceCurrency: "CAD",
          price: price.toFixed(2),
          availability,
          itemCondition: "https://schema.org/NewCondition"
        }
      } : {})
    };
    const jsonLd = JSON.stringify(schema).replace(/</g, "\\u003c");
    const title = name + " | " + category + " | MYRA & CO.";
    const safeName = escapeHtml(name);
    const safeCategory = escapeHtml(category);
    const safeDescription = escapeHtml(description);
    const safeCanonical = escapeHtml(canonical);
    const safeImageUrl = escapeHtml(image);
    const priceText = hasPrice ? new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(price) : "";

    const html =
      "<!doctype html><html lang=\"en-CA\"><head>" +
      "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<meta name=\"robots\" content=\"index,follow,max-image-preview:large\">" +
      "<title>" + escapeHtml(title) + "</title>" +
      "<meta name=\"description\" content=\"" + safeDescription + "\">" +
      "<link rel=\"canonical\" href=\"" + safeCanonical + "\">" +
      "<meta property=\"og:locale\" content=\"en_CA\"><meta property=\"og:type\" content=\"website\">" +
      "<meta property=\"og:site_name\" content=\"MYRA &amp; CO.\">" +
      "<meta property=\"og:title\" content=\"" + escapeHtml(title) + "\">" +
      "<meta property=\"og:description\" content=\"" + safeDescription + "\">" +
      "<meta property=\"og:url\" content=\"" + safeCanonical + "\">" +
      "<meta property=\"og:image\" content=\"" + safeImageUrl + "\">" +
      "<meta property=\"og:image:secure_url\" content=\"" + safeImageUrl + "\">" +
      "<meta property=\"og:image:alt\" content=\"" + safeName + " from MYRA &amp; CO.\">" +
      "<meta name=\"twitter:card\" content=\"summary_large_image\">" +
      "<meta name=\"twitter:title\" content=\"" + escapeHtml(title) + "\">" +
      "<meta name=\"twitter:description\" content=\"" + safeDescription + "\">" +
      "<meta name=\"twitter:image\" content=\"" + safeImageUrl + "\">" +
      "<script type=\"application/ld+json\">" + jsonLd + "</scr" + "ipt>" +
      "<style>body{margin:0;background:#fffdf9;color:#241a15;font:16px/1.7 Arial,sans-serif}main{max-width:980px;margin:0 auto;padding:32px 20px}.brand{font:25px Georgia,serif;letter-spacing:3px;color:#4b3529;text-decoration:none}.product{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,.8fr);gap:38px;align-items:center;margin-top:28px}img{width:100%;height:auto;max-height:740px;object-fit:contain;background:#f7f3ed}h1{font:normal 38px/1.2 Georgia,serif;margin:12px 0;color:#4b3529}.category{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#806c5d}.price{font-size:20px;font-weight:600}a.button{display:inline-block;margin-top:16px;padding:13px 22px;background:#4b3529;color:white;text-decoration:none;font-size:12px;letter-spacing:1px}@media(max-width:680px){.product{grid-template-columns:1fr;gap:18px}main{padding:22px 16px}h1{font-size:30px}}</style>" +
      "</head><body><main><a class=\"brand\" href=\"https://myra-co.com/\">MYRA &amp; CO.</a>" +
      "<article class=\"product\"><img src=\"" + safeImageUrl + "\" alt=\"" + safeName + " from MYRA &amp; CO.\">" +
      "<div><div class=\"category\">" + safeCategory + "</div><h1>" + safeName + "</h1>" +
      (priceText ? "<p class=\"price\">" + escapeHtml(priceText) + "</p>" : "") +
      "<p>" + safeDescription + "</p>" +
      (product.material ? "<p><strong>Material:</strong> " + escapeHtml(product.material) + "</p>" : "") +
      (product.fit ? "<p><strong>Fit:</strong> " + escapeHtml(product.fit) + "</p>" : "") +
      "<a class=\"button\" href=\"" + safeCanonical + "\">View product at MYRA &amp; CO.</a></div></article></main></body></html>";
    return sendHtml(html);
  } catch (_error) {
    return sendHtml("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>MYRA &amp; CO.</title><meta name=\"robots\" content=\"noindex\"></head><body><h1>MYRA &amp; CO.</h1></body></html>", 503);
  }
}
