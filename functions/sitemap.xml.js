const SUPABASE_URL = "https://kbiydvatzjndkcjoivah.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_59sPUj1L4Yz6Tax9ITl6sQ_ih7eJ7ww";
const SITE = "https://myra-co.com";

function xmlEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  }[character]));
}

export async function onRequestGet() {
  const pages = [
    { url: SITE + "/", priority: "1.0" },
    { url: SITE + "/help.html", priority: "0.7" },
    { url: SITE + "/size-guide.html", priority: "0.7" },
    { url: SITE + "/privacy.html", priority: "0.3" }
  ];
  let products = [];
  try {
    const endpoint = new URL(SUPABASE_URL + "/rest/v1/products");
    endpoint.searchParams.set("select", "id,image_url");
    endpoint.searchParams.set("is_active", "eq.true");
    endpoint.searchParams.set("order", "created_at.desc");
    endpoint.searchParams.set("limit", "5000");
    const response = await fetch(endpoint.toString(), {
      headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Accept": "application/json" }
    });
    if (response.ok) {
      const rows = await response.json();
      products = Array.isArray(rows) ? rows : [];
    }
  } catch (_error) {
    // Keep the core-page sitemap available if the products API is temporarily down.
  }

  const urls = pages.map(page =>
    "<url><loc>" + xmlEscape(page.url) + "</loc><priority>" + page.priority + "</priority></url>"
  );
  for (const product of products) {
    const loc = SITE + "/product.html?id=" + encodeURIComponent(String(product.id));
    const image = String(product.image_url || "");
    const imageTag = /^https:\/\//i.test(image)
      ? "<image:image><image:loc>" + xmlEscape(image) + "</image:loc></image:image>"
      : "";
    urls.push("<url><loc>" + xmlEscape(loc) + "</loc><priority>0.8</priority>" + imageTag + "</url>");
  }

  const xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" +
    "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\" xmlns:image=\"http://www.google.com/schemas/sitemap-image/1.1\">" +
    urls.join("") + "</urlset>";
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=1800",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
