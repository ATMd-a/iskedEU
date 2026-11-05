// Formats a backend error response (string detail, or Pydantic's per-field array) into one readable line.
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
