let snapshot;

export function loadCatalog() {
  // Only load the larger card file when the browser is opened.
  snapshot ??= fetch(import.meta.env.BASE_URL + 'catalog/v1.json')
    .then(response => {
      if (!response.ok) throw new Error('Catalog unavailable');
      return response.json();
    })
    .catch(error => {
      snapshot = null;
      throw error;
    });
  return snapshot;
}
