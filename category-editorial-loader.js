(() => {
  "use strict";
  const artwork = document.getElementById("categoryEditorialArtwork");
  if (!artwork) return;
  const files = [
    "./assets/myra-approved-triptych-01.txt",
    "./assets/myra-approved-triptych-02.txt",
    "./assets/myra-approved-triptych-03.txt",
    "./assets/myra-approved-triptych-04.txt",
    "./assets/myra-approved-triptych-05.txt",
    "./assets/myra-approved-triptych-06.txt",
    "./assets/myra-approved-triptych-07.txt",
    "./assets/myra-approved-triptych-08a.txt",
    "./assets/myra-approved-triptych-08b.txt",
    "./assets/myra-approved-triptych-09.txt"
  ];
  Promise.all(files.map(async (path) => {
    const response = await fetch(path, { cache: "force-cache" });
    if (!response.ok) throw new Error("Unable to load category artwork segment: " + path);
    return response.text();
  })).then((segments) => {
    const encoded = segments.join("");
    if (encoded.length !== 59720) throw new Error("Category artwork length check failed.");
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    if (bytes.length !== 44790) throw new Error("Category artwork byte check failed.");
    const objectUrl = URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
    artwork.style.backgroundImage = 'url("' + objectUrl + '")';
    artwork.classList.add("category-editorial-artwork-ready");
    window.addEventListener("pagehide", () => URL.revokeObjectURL(objectUrl), { once: true });
  }).catch((error) => {
    console.error("MYRA & CO. category artwork failed to load:", error);
    artwork.classList.add("category-editorial-artwork-failed");
  });
})();