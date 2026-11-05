import { useState, useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'

/**
 * A real modal replacing window.confirm()/window.prompt() for destructive
 * actions — "Delete X? This cannot be undone" and "type the department
 * code to confirm" both go through this, instead of the browser's native
 * dialog (which can't be styled, and reads as jarring/unpolished next to
 * the rest of the app).
 *
 * Usage: keep `const [confirmState, setConfirmState] = useState(null)` in
 * the component, render `<ConfirmDialog open={!!confirmState} {...confirmState}
 * onCancel={() => setConfirmState(null)} />` once near the top of its JSX,
 * and trigger it with `setConfirmState({ title, message, requireText,
 * confirmLabel, onConfirm: () => { setConfirmState(null); ...do the thing... } })`
 * — the caller's onConfirm is responsible for closing the dialog itself
 * (usually immediately, before the async action it kicks off).
 *
 * `requireText` turns this into the type-to-confirm variant (e.g. the
 * department code, or "RESET") — Confirm stays disabled until it matches
 * exactly; omit it for a plain Confirm/Cancel dialog.
 */
function ConfirmDialog({ open, title, message, requireText, confirmLabel = 'Delete', danger = true, onConfirm, onCancel }) {
  const [typed, setTyped] = useState('')

  useEffect(() => {
    if (open) setTyped('')
  }, [open])

  if (!open) return null

  const canConfirm = !requireText || typed.trim().toUpperCase() === requireText.trim().toUpperCase()

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4 animate-in fade-in duration-150"
      onClick={onCancel}
    >
      <div
        className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-xl border border-gray-200 dark:border-[#333] max-w-sm w-full p-6"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 mb-4">
          {danger && <AlertTriangle className="w-6 h-6 text-maroon-600 dark:text-maroon-400 shrink-0 mt-0.5" />}
          <div>
            <h3 className="font-bold text-gray-900 dark:text-white">{title}</h3>
            {message && <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{message}</p>}
          </div>
        </div>

        {requireText && (
          <input
            autoFocus
            type="text"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && canConfirm) onConfirm(typed) }}
            placeholder={`Type "${requireText}" to confirm`}
            className="w-full mb-4 px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg bg-gray-50 dark:bg-[#111] dark:text-white focus:ring-2 focus:ring-maroon-500 outline-none"
          />
        )}

        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#222] rounded-lg transition"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(typed)}
            disabled={!canConfirm}
            className={`px-4 py-2 text-sm font-bold rounded-lg transition shadow-sm disabled:opacity-40 disabled:cursor-not-allowed ${
              danger
                ? 'bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-600 dark:hover:bg-maroon-700 text-white'
                : 'bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 text-white'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ConfirmDialog
