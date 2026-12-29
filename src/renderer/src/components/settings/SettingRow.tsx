import type { ReactNode } from 'react'

export function SettingRow({ id, title, description, children }: {
  /** Identifica a linha para a busca de configurações. */
  id?: string
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return <div className="setting-row" data-setting={id}>
    <div className="setting-row__copy"><strong>{title}</strong>{description && <p>{description}</p>}</div>
    <div className="setting-row__control">{children}</div>
  </div>
}

export function SettingsHeading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="settings-heading"><div><h2>{title}</h2><p>{description}</p></div>{action}</div>
}

export function SettingsGroup({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) {
  return <section className="settings-group" data-setting={id}><header><h3>{title}</h3>{description && <p>{description}</p>}</header><div className="settings-group__body">{children}</div></section>
}
