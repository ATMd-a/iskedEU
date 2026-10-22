// Formats a backend error response into one readable line. FastAPI sends
// two different shapes depending on what rejected the request: a plain
// string `detail` from an HTTPException (e.g. "Block already exists"), or
// an ARRAY of per-field objects from Pydantic validation (a 422, e.g.
// `[{"loc": ["body", "students"], "msg": "Input should be greater than 0"}]`).
// Showing the array shape directly in an alert/toast renders as unreadable
// raw JSON -- this picks out the field name and message from each entry
// instead.
export function getErrorMessage(err, fallback = 'Something went wrong.') {
  const detail = err?.response?.data?.detail
  if (!detail) return fallback
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const lines = detail.map(d => {
      const field = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : null
      return field ? `${field}: ${d.msg}` : d.msg
    }).filter(Boolean)
    return lines.length ? lines.join(' · ') : fallback
  }
  return fallback
}
