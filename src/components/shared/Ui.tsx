import type { ReactNode } from 'react'

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <label>{label}</label>
      <div>{children}</div>
    </div>
  )
}

export function Fieldset({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      {children}
    </fieldset>
  )
}

export function Hint({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return <div className={`hint${warn ? ' warn' : ''}`}>{children}</div>
}

export function InfoBanner({ children, warn }: { children: ReactNode; warn?: boolean }) {
  return <div className={`info-banner${warn ? ' warn' : ''}`}>{children}</div>
}

export function LoadingMark() {
  return (
    <div className="loading-stage" role="status" aria-label="正在载入">
      <span className="loading-ring" />
    </div>
  )
}
