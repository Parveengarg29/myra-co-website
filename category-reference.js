// Load the exact MYRA & CO. category-banner artwork supplied by the store owner.
(async function loadCategoryReferenceBanner() {
  const image = document.getElementById('categoryReferenceImage');
  if (!image) return;
  try {
    const files = Array.from({ length: 16 }, (_, index) =>
      './assets/myra-category-' + String(index + 1).padStart(2, '0') + '.txt'
    );
    const parts = await Promise.all(files.map(async (path) => {
      const response = await fetch(path, { cache: 'force-cache' });
      if (!response.ok) throw new Error('Unable to load banner asset: ' + path);
      return response.text();
    }));
    const encoded = parts.join('').replace(/\s/g, '');
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    const imageUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/avif' }));
    image.src = imageUrl;
    document.querySelectorAll('.category-mobile-panel').forEach((panel) => {
      panel.style.setProperty('--banner-source', 'url("' + imageUrl + '")');
    });
  } catch (error) {
    console.error('MYRA & CO. category banner failed to load:', error);
  }
})();
