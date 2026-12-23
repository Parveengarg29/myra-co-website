(() => {
  "use strict";
  const image = document.getElementById("homepageHeroPhoto");
  if (!image) return;

  const files = [
    "./assets/hero-hd-1.txt",
    "./assets/hero-hd-2.txt",
    "./assets/hero-hd-3.txt",
    "./assets/hero-hd-4.txt",
    "./assets/hero-hd-5.txt",
    "./assets/hero-hd-6.txt",
    "./assets/hero-hd-7.txt",
    "./assets/hero-hd-8.txt"
  ];

  Promise.all(files.map(async (path) => {
    const response = await fetch(path, { cache: "force-cache" });
    if (!response.ok) throw new Error("Unable to load winter hero image segment: " + path);
    return (await response.text()).trim();
  })).then((segments) => {
    const encoded = segments.join("");
    if (encoded.length !== 37416) throw new Error("Winter hero image length check failed.");
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const objectUrl = URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
    image.src = objectUrl;
    image.classList.add("homepage-hero-photo-ready");
    window.addEventListener("pagehide", () => URL.revokeObjectURL(objectUrl), { once: true });
  }).catch((error) => {
    console.error("MYRA & CO. winter hero image failed to load:", error);
  });
})();