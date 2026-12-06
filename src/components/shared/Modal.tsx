import type { ReactNode } from 'react'

export function Modal({
  open,
  title,
  children,
  footer,
  wide,
  className,
  onClose,
  dismissOnOverlay = true,
}: {
  open: boolean
  title: string
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  className?: string
  onClose: () => void
  dismissOnOverlay?: boolean
}) {
  if (!open) {
    return null
  }
  return (
    <div className="modal-overlay" onMouseDown={dismissOnOverlay ? onClose : undefined}>
      <div
        className={`modal-card${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-title">{title}</div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  )
}
