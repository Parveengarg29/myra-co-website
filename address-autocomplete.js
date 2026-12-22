import { GEOAPIFY_API_KEY } from "./geoapify-config.js";

const mount = document.getElementById("geoapifyAddressAutocomplete");
const status = document.getElementById("geoapifyAddressStatus");
const field = id => document.getElementById(id);
const provinceCodes = {
  "Alberta":"AB", "British Columbia":"BC", "Manitoba":"MB",
  "New Brunswick":"NB", "Newfoundland and Labrador":"NL",
  "Nova Scotia":"NS", "Ontario":"ON", "Prince Edward Island":"PE",
  "Quebec":"QC", "Québec":"QC", "Saskatchewan":"SK",
  "Northwest Territories":"NT", "Nunavut":"NU", "Yukon":"YT"
};

let input = null;
let debounceTimer = null;
let activeController = null;
let activeItems = [];
let activeIndex = -1;
const cache = new Map();

function setStatus(message) {
  if (status) status.textContent = message;
}

function fillField(id, value) {
  const inputField = field(id);
  if (!inputField) return;
  inputField.value = String(value || "");
  inputField.dispatchEvent(new Event("input", { bubbles: true }));
  inputField.dispatchEvent(new Event("change", { bubbles: true }));
}

function getProvinceCode(properties) {
  const shortCode = String(properties.state_code || "").trim().toUpperCase();
  if (/^(AB|BC|MB|NB|NL|NS|ON|PE|QC|SK|NT|NU|YT)$/.test(shortCode)) return shortCode;
  return provinceCodes[String(properties.state || "").trim()] || "";
}

function addressFromResult(result) {
  const p = result?.properties || result || {};
  if (String(p.country_code || "").toLowerCase() !== "ca") return null;

  const number = String(p.housenumber || "").trim();
  const street = String(p.street || "").trim();
  const line1 = String(p.address_line1 || "").trim() ||
    [number, street].filter(Boolean).join(" ");
  const city = String(p.city || p.town || p.village || p.municipality || p.suburb || "").trim();
  const province = getProvinceCode(p);
  const postalCode = String(p.postcode || "").trim().toUpperCase().replace(/\s+/g, " ");
  const formatted = String(p.formatted || [line1, city, province, postalCode].filter(Boolean).join(", ")).trim();

  if (!line1 || !street || !city || !province || !postalCode) return null;
  return { line1, city, province, postalCode, formatted };
}

function closeSuggestions() {
  const list = mount?.querySelector(".geoapify-suggestions");
  if (list) list.remove();
  activeItems = [];
  activeIndex = -1;
  input?.setAttribute("aria-expanded", "false");
}

function showSuggestions(results) {
  closeSuggestions();
  const list = document.createElement("div");
  list.className = "geoapify-suggestions";
  list.id = "geoapifyAddressSuggestions";
  list.setAttribute("role", "listbox");
  input.setAttribute("aria-controls", list.id);

  results.forEach((item, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "geoapify-suggestion";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", "false");
    button.textContent = item.formatted;
    button.addEventListener("mousedown", event => event.preventDefault());
    button.addEventListener("click", () => selectAddress(item));
    list.appendChild(button);
  });

  mount.appendChild(list);
  activeItems = results;
  input.setAttribute("aria-expanded", "true");
}

function setActiveSuggestion(nextIndex) {
  const options = [...(mount?.querySelectorAll(".geoapify-suggestion") || [])];
  if (!options.length) return;
  activeIndex = (nextIndex + options.length) % options.length;
  options.forEach((option, index) => {
    const selected = index === activeIndex;
    option.setAttribute("aria-selected", String(selected));
    if (selected) option.scrollIntoView({ block: "nearest" });
  });
}

function selectAddress(item) {
  closeSuggestions();
  fillField("shippingAddressLine1", item.line1);
  fillField("shippingAddressLine2", "");
  fillField("shippingCity", item.city);
  fillField("shippingProvince", item.province);
  fillField("shippingPostalCode", item.postalCode);
  input.value = item.formatted;
  setStatus("Address selected. Please check the details and add an apartment or unit number if needed.");
  field("shippingAddressLine2")?.focus();
}

async function requestSuggestions(query) {
  const cached = cache.get(query.toLowerCase());
  if (cached) {
    if (cached.length) showSuggestions(cached);
    setStatus(cached.length
      ? "Choose your address from the suggestions."
      : "No matching Canadian street addresses found. Please enter your address manually below.");
    return;
  }

  if (activeController) activeController.abort();
  activeController = new AbortController();

  const params = new URLSearchParams({
    text: query,
    filter: "countrycode:ca",
    format: "json",
    limit: "6",
    lang: "en",
    apiKey: GEOAPIFY_API_KEY
  });

  try {
    setStatus("Searching Canadian addresses…");
    const response = await fetch("https://api.geoapify.com/v1/geocode/autocomplete?" + params.toString(), {
      method: "GET",
      signal: activeController.signal,
      headers: { "Accept": "application/json" }
    });

    if (!response.ok) {
      let reason = "Address search is temporarily unavailable.";
      try {
        const errorBody = await response.json();
        if (response.status === 401 || response.status === 403) reason = "Geoapify rejected the API key. Please check its website-origin restrictions.";
        else if (response.status === 429) reason = "Address search has reached its current request limit. Please enter your address manually.";
        else if (errorBody?.message) reason = String(errorBody.message);
      } catch {}
      throw new Error(reason);
    }

    const body = await response.json();
    const results = Array.isArray(body.results) ? body.results : [];
    const suggestions = results.map(addressFromResult).filter(Boolean);
    cache.set(query.toLowerCase(), suggestions);
    while (cache.size > 30) cache.delete(cache.keys().next().value);

    if (query !== input.value.trim()) return;
    if (suggestions.length) {
      showSuggestions(suggestions);
      setStatus("Choose your address from the suggestions.");
    } else {
      closeSuggestions();
      setStatus("No matching Canadian street addresses found. Please enter your address manually below.");
    }
  } catch (error) {
    if (error.name === "AbortError") return;
    console.error("Geoapify address search failed:", error);
    closeSuggestions();
    setStatus(error.message || "Address search is temporarily unavailable. Please enter your address manually.");
  }
}

if (mount) {
  if (!GEOAPIFY_API_KEY.trim()) {
    setStatus("Address suggestions are not configured yet. Please enter your address manually below.");
  } else {
    input = document.createElement("input");
    input.type = "search";
    input.id = "geoapifyAddressInput";
    input.placeholder = "Start typing your house number and street…";
    input.autocomplete = "off";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-label", "Search Canadian street address");
    mount.appendChild(input);

    const attribution = document.createElement("small");
    attribution.className = "geoapify-attribution";
    attribution.innerHTML = 'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a>';
    mount.appendChild(attribution);

    input.addEventListener("input", () => {
      const query = input.value.trim();
      if (debounceTimer) window.clearTimeout(debounceTimer);
      closeSuggestions();
      if (activeController) activeController.abort();

      if (query.length < 4) {
        setStatus("Type at least 4 characters to search Canadian addresses, or enter your address manually below.");
        return;
      }

      setStatus("Preparing address suggestions…");
      debounceTimer = window.setTimeout(() => requestSuggestions(query), 350);
    });

    input.addEventListener("keydown", event => {
      const options = mount.querySelectorAll(".geoapify-suggestion");
      if (event.key === "ArrowDown" && options.length) {
        event.preventDefault();
        setActiveSuggestion(activeIndex + 1);
      } else if (event.key === "ArrowUp" && options.length) {
        event.preventDefault();
        setActiveSuggestion(activeIndex < 0 ? options.length - 1 : activeIndex - 1);
      } else if (event.key === "Enter" && activeIndex >= 0 && activeItems[activeIndex]) {
        event.preventDefault();
        selectAddress(activeItems[activeIndex]);
      } else if (event.key === "Escape") {
        closeSuggestions();
      }
    });

    document.addEventListener("click", event => {
      if (!mount.contains(event.target)) closeSuggestions();
    });

    setStatus("Type your house number and street name, then choose an address to fill the form automatically.");
  }
}
