import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import ConfirmDialog from './confirm-dialog'

export type ConfirmOptions = {
  title: string
  description?: string
  confirmLabel: string
  cancelLabel: string
  variant?: 'default' | 'danger'
}

type ConfirmContextValue = { confirm: (options: ConfirmOptions) => Promise<boolean> }
const ConfirmContext = createContext<ConfirmContextValue | null>(null)

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null)
  const confirm = useCallback((nextOptions: ConfirmOptions) => new Promise<boolean>((resolve) => {
    resolveRef.current?.(false)
    resolveRef.current = resolve
    setOptions(nextOptions)
  }), [])
  const finish = (confirmed: boolean) => {
    resolveRef.current?.(confirmed)
    resolveRef.current = null
    setOptions(null)
  }

  return <ConfirmContext.Provider value={{ confirm }}>
    {children}
    {options && <ConfirmDialog
      open
      title={options.title}
      description={options.description}
      confirmLabel={options.confirmLabel}
      cancelLabel={options.cancelLabel}
      variant={options.variant ?? 'danger'}
      onOpenChange={(open) => { if (!open) finish(false) }}
      onConfirm={() => finish(true)}
    />}
  </ConfirmContext.Provider>
}

export function useConfirmDialog() {
  const context = useContext(ConfirmContext)
  if (!context) throw new Error('useConfirmDialog must be used within ConfirmDialogProvider')
  return context.confirm
}
