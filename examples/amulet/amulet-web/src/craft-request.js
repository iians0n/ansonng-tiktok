/** Convert the form values into the small contract expected by POST /api/craft. */
export function buildCraftRequest({ name, kind, materialId }) {
  return { name: name.trim(), kind, materialId };
}
