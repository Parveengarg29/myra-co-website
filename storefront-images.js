// Load the supplied, optimized MYRA & CO. campaign images from AVIF chunks.
async function loadStorefrontImage(prefix, partCount, mimeType = 'image/avif') {
  const parts = await Promise.all(
    Array.from({ length: partCount }, async (_, index) => {
      const response = await fetch(`./assets/${prefix}-${index + 1}.txt`, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`Could not load ${prefix} image part ${index + 1}`);
      return response.text();
    })
  );

  const encoded = parts.join('').replace(/\s/g, '');
  const binary = window.atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

(async function applyStorefrontImages() {
  try {
    const [heroUrl, accessoriesUrl] = await Promise.all([
      loadStorefrontImage('hero-hd', 8, 'image/webp'),
      loadStorefrontImage('clutch-avif', 3)
    ]);

    const hero = document.querySelector('.hero-image');
    if (hero) {
      const image = document.createElement('img');
      image.className = 'hero-campaign-photo';
      image.src = heroUrl;
      image.alt = 'MYRA & CO. knitwear collection in several colours, styled with a model in a matching set';
      image.decoding = 'async';
      image.fetchPriority = 'high';
      hero.replaceChildren(image);
    }

    const accessories = document.querySelector('.accessories-coming-soon img.accessories-full-photo');
    if (accessories) {
      accessories.src = accessoriesUrl;
      accessories.alt = 'Full view of embroidered evening clutches in black, blush, burgundy and ivory';
      accessories.decoding = 'async';
    }
  } catch (error) {
    console.error('MYRA & CO. campaign images could not be loaded:', error);
  }
})();
