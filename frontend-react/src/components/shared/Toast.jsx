import { useEffect } from 'react'
import { AlertCircle, CheckCircle, X } from 'lucide-react'

/**
 * A dismissible, auto-expiring banner for showing a backend error or
 * success message inline, instead of a jarring browser alert(). Drop
 * `<Toast toast={toast} onClose={() => setToast(null)} />` once near the
 * top of a component that holds `const [toast, setToast] = useState(null)`,
 * then set it with `setToast({ type: 'error'|'success', message: '...' })`
 * — pair with getErrorMessage() (utils/errorMessage.js) to turn a caught
 * API error into a real, readable message first.
 */
function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(onClose, 6000)
    return () => clearTimeout(t)
  }, [toast, onClose])

  if (!toast) return null

  const isError = toast.type !== 'success'
  return (
    <div
      className={`fixed bottom-6 right-6 z-[100] flex items-start gap-3 max-w-sm p-4 rounded-xl shadow-lg border animate-in fade-in slide-in-from-bottom-4 duration-200 ${
        isError
          ? 'bg-maroon-50 dark:bg-maroon-900/20 border-maroon-200 dark:border-maroon-800 text-maroon-800 dark:text-maroon-300'
          : 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
      }`}
    >
      {isError
        ? <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
        : <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />}
      <p className="text-sm font-medium flex-1">{toast.message}</p>
      <button onClick={onClose} className="text-current opacity-60 hover:opacity-100 transition shrink-0">
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}

export default Toast
