import { useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Download, FileText, Printer, X } from 'lucide-react'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ResultTable } from '@/features/simulation/ResultTable'
import type { CityTopology, DailySimulationState } from '@/types/dengue'
import './DailyReport.css'

export function inlineText(line: string): ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*|`[^`]*`|\*[^*]+\*)/g).map((part, index) => {
    if (part.startsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>
    if (part.startsWith('`')) return <span key={index}>{part.slice(1, -1)}</span>
    return part
  })
}

export function reportParagraphs(lines: string[]) {
  const blocks: { kind: 'heading' | 'paragraph' | 'list'; lines: string[] }[] = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line === '---') continue
    const previous = blocks.at(-1)
    if (line.startsWith('- ') && previous?.kind === 'list') {
      previous.lines.push(line.slice(2))
    } else if (line.startsWith('- ')) {
      blocks.push({ kind: 'list', lines: [line.slice(2)] })
    } else if (/^\*\*[^*]+\*\*$/.test(line)) {
      blocks.push({ kind: 'heading', lines: [line.slice(2, -2)] })
    } else {
      blocks.push({ kind: 'paragraph', lines: [line] })
    }
  }

  return blocks.map((block, index) => {
    if (block.kind === 'heading') return <h4 key={index}>{block.lines[0]}</h4>
    if (block.kind === 'list') {
      return <ul key={index}>{block.lines.map((line, i) => <li key={i}>{inlineText(line)}</li>)}</ul>
    }
    return <p key={index}>{inlineText(block.lines[0])}</p>
  })
}

type ReportState = Pick<DailySimulationState, 'day' | 'sitrep' | 'zones' | 'weather_mode'> & { weather_regime?: string }

function WardSurveillance({ state, topology }: { state: ReportState; topology: CityTopology }) {
  return (
    <section aria-label="Ward surveillance">
      <h3>Ward surveillance</h3>
      <ResultTable label="Ward surveillance table" columns={['Ward', 'Alert', 'Confirmed', 'Estimated']}
        rows={Object.values(state.zones).map((zone) => ({
          id: zone.zone_id,
          cells: [topology.zones.find(({ zone_id }) => zone_id === zone.zone_id)?.zone_name ?? zone.zone_id,
            <Badge key="alert" variant={alertVariant(zone.alert_level)} className="daily-report-alert">{zone.alert_level}</Badge>,
            zone.report_missing ? 'Missing' : zone.confirmed_cases,
            zone.report_missing ? '—' : zone.estimated_true_cases],
        }))} />
    </section>
  )
}

interface DailyReportProps {
  state: ReportState
  topology: CityTopology
  isOverride: boolean
  onOpen?: () => void
  triggerLabel?: string
}

export function DailyReport({ state, topology, isOverride, onOpen, triggerLabel = 'Daily report' }: DailyReportProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const dialogId = useId()
  const [copyStatus, setCopyStatus] = useState('')
  const day = String(state.day).padStart(2, '0')
  const weather = isOverride ? state.weather_mode : state.weather_regime
  const [intro, ...sections] = state.sitrep.trim().split(/^### /m)

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(state.sitrep)
      setCopyStatus('Markdown copied.')
    } catch {
      setCopyStatus('Could not copy. Use Download Markdown instead.')
    }
  }

  function downloadReport() {
    const url = URL.createObjectURL(new Blob([state.sitrep], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `sitrep_day_${day}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <Button variant="outline" aria-haspopup="dialog" aria-controls={dialogId} onClick={() => {
        setCopyStatus('')
        onOpen?.()
        dialog.current?.showModal()
      }}>
        <FileText aria-hidden="true" className="size-4" /> {triggerLabel}
      </Button>
      {createPortal(
        <dialog ref={dialog} id={dialogId} className="daily-report-dialog" aria-labelledby={titleId}>
          <div className="daily-report-toolbar">
            <div className="flex items-center justify-between gap-3">
              <span className="text-control font-heading">Daily report</span>
              <Button size="icon" variant="ghost" aria-label="Close report" autoFocus onClick={() => dialog.current?.close()}>
                <X aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Print / Save PDF</Button>
              <Button size="sm" variant="outline" aria-label="Download Markdown" onClick={downloadReport}><Download aria-hidden="true" className="size-4" /> Download .md</Button>
              <Button size="sm" variant="ghost" aria-label="Copy Markdown" onClick={() => void copyReport()}><Copy aria-hidden="true" className="size-4" /> Copy</Button>
            </div>
            <div role="status" className="mt-1 text-caption text-muted-foreground">{copyStatus}</div>
          </div>
          <div className="daily-report-scroll">
            <article className="daily-report-page">
              <header className="daily-report-heading">
                <p>Urban Municipal Corporation</p>
                <h2 id={titleId}>Dengue situation report</h2>
                <p>Day {day}{weather && ` · ${weather}`} · {isOverride ? 'Custom simulation' : 'Baseline simulation'}</p>
              </header>
              {reportParagraphs(intro.split('\n').filter((line) => !line.startsWith('# ')))}
              {sections.map((section, index) => {
                const [heading, ...lines] = section.trim().split('\n')
                const rows = index === 0
                  ? lines.flatMap((line) => {
                    const row = /^- \*\*(.+?):\*\* (.+)$/.exec(line.trim())
                    return row ? [{ label: row[1], value: row[2] }] : []
                  })
                  : []
                return (
                  <section key={heading}>
                    <h3>{heading.replace(/^\d+\.\s*/, '')}</h3>
                    {rows.length > 0 ? (
                      <div className="daily-report-table">
                        <table aria-label="Citywide epidemiological summary">
                          <thead><tr><th scope="col">Indicator</th><th scope="col">Day {day} result</th></tr></thead>
                          <tbody>
                            {rows.map(({ label, value }) => <tr key={label}><th scope="row">{label}</th><td className="tabular-nums">{inlineText(value)}</td></tr>)}
                          </tbody>
                        </table>
                      </div>
                    ) : reportParagraphs(lines)}
                    {index === 0 && <WardSurveillance state={state} topology={topology} />}
                  </section>
                )
              })}
            </article>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
