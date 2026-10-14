// Downloads an array of flat objects as a CSV file in the browser.
// columns: [{ key, label }] controls column order/headers; cell values are
// read via `row[key]`, with arrays joined by "; " so tag/spec lists stay readable.
export function exportToCsv(filename, columns, rows) {
  const escape = (val) => {
    if (val === null || val === undefined) return ''
    const str = Array.isArray(val) ? val.join('; ') : String(val)
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
  }

  const header = columns.map(c => escape(c.label)).join(',')
  const lines = rows.map(row => columns.map(c => escape(row[c.key])).join(','))
  const csv = [header, ...lines].join('\n')

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
