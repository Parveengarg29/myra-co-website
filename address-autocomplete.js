import { GOOGLE_MAPS_API_KEY } from "./google-maps-config.js";

const status = document.getElementById("googleAddressStatus");
const mount = document.getElementById("googleAddressAutocomplete");

const field = id => document.getElementById(id);
const setField = (id, value) => {
  const input = field(id);
  if (!input || !value) return;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

function setStatus(message) {
  if (status) status.textContent = message;
}

function loadGoogleMaps(apiKey) {
  return new Promise((resolve, reject) => {
    if (window.google?.maps?.importLibrary) {
      resolve(window.google.maps);
      return;
    }

    const existing = document.querySelector('script[data-myra-google-maps="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google.maps), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google Maps could not be loaded.")), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.dataset.myraGoogleMaps = "true";
    script.async = true;
    script.src = "https://maps.googleapis.com/maps/api/js?key=" +
      encodeURIComponent(apiKey) + "&v=weekly&loading=async";
    script.onload = () => {
      if (window.google?.maps?.importLibrary) resolve(window.google.maps);
      else reject(new Error("Google Maps loaded without the Places library."));
    };
    script.onerror = () => reject(new Error("Google Maps could not be loaded."));
    document.head.appendChild(script);
  });
}

function componentValue(components, type, part = "longText") {
  const match = components.find(component => component.types?.includes(type));
  return match?.[part] || "";
}

async function startAutocomplete() {
  if (!mount) return;

  if (!GOOGLE_MAPS_API_KEY.trim()) {
    setStatus("Google address suggestions will appear here once the store’s Google Maps API key is connected. You can enter your address manually below.");
    return;
  }

  try {
    const maps = await loadGoogleMaps(GOOGLE_MAPS_API_KEY.trim());
    const { PlaceAutocompleteElement } = await maps.importLibrary("places");

    const autocomplete = new PlaceAutocompleteElement({
      includedPrimaryTypes: ["street_address"]
    });
    autocomplete.includedRegionCodes = ["ca"];
    autocomplete.placeholder = "Start typing your house number and street…";
    autocomplete.setAttribute("aria-label", "Search Canadian street address");
    mount.appendChild(autocomplete);

    autocomplete.addEventListener("gmp-select", async event => {
      try {
        const prediction = event.placePrediction;
        if (!prediction) return;

        const place = prediction.toPlace();
        await place.fetchFields({ fields: ["addressComponents"] });

        const components = place.addressComponents || [];
        const streetNumber = componentValue(components, "street_number");
        const route = componentValue(components, "route", "shortText");
        const premise = componentValue(components, "premise");
        const street = [streetNumber, route].filter(Boolean).join(" ") || premise;

        const unit = componentValue(components, "subpremise");
        const city = componentValue(components, "locality") ||
          componentValue(components, "postal_town") ||
          componentValue(components, "sublocality_level_1");
        const province = componentValue(components, "administrative_area_level_1", "shortText");
        const postalCode = componentValue(components, "postal_code");
        const country = componentValue(components, "country", "shortText");

        if (country && country.toUpperCase() !== "CA") {
          setStatus("Please choose a Canadian shipping address. You can also enter the details manually below.");
          return;
        }

        setField("shippingAddressLine1", street);
        if (unit) setField("shippingAddressLine2", unit);
        setField("shippingCity", city);
        setField("shippingProvince", province);
        setField("shippingPostalCode", postalCode.replace(/\s+/g, " ").toUpperCase());

        setStatus("Address selected. Please check the street, city, province and postal code before continuing.");
        field("shippingAddressLine2")?.focus();
      } catch (error) {
        console.error("Google address selection failed:", error);
        setStatus("We could not fill this address. Please enter the details manually below.");
      }
    });

    setStatus("Search for a Canadian street address above, then select a suggestion to fill the form automatically.");
  } catch (error) {
    console.error("Google Places could not start:", error);
    setStatus("Google address suggestions are temporarily unavailable. Please enter your address manually below.");
  }
}

startAutocomplete();
