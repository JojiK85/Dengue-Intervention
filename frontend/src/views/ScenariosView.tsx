import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Download, FileText, Play, Printer, X } from 'lucide-react'
import { dengueApi } from '@/api/client'
import { inlineText, reportParagraphs } from '@/components/DailyReport'
import '@/components/DailyReport.css'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { ScenarioRow } from '@/types/dengue'

export function ScenariosView() {
  const result = useModuleResult(dengueApi.runScenarios)
  const scenarios = result.data?.scenarios ?? []
  const { loading } = result
  const [selected, setSelected] = useState<ScenarioRow | null>(null)
  const [copyStatus, setCopyStatus] = useState('')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (selected && !dialogRef.current?.open) {
      setCopyStatus('')
      dialogRef.current?.showModal()
    }
  }, [selected])

  function closeDialog() {
    dialogRef.current?.close()
    setSelected(null)
  }

  const sitrep = selected?.stress_sitrep ?? ''
  const [intro = '', ...sections] = sitrep ? sitrep.trim().split(/^### /m) : ['']
  const dayLabel = selected?.day ? String(selected.day).padStart(2, '0') : '—'

  async function copyReport() {
    if (!sitrep) return
    try {
      await navigator.clipboard.writeText(sitrep)
      setCopyStatus('Markdown copied.')
    } catch {
      setCopyStatus('Could not copy. Use Download .md instead.')
    }
  }

  function downloadReport() {
    if (!sitrep || !selected) return
    const url = URL.createObjectURL(new Blob([sitrep], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `scenario_${selected.scenario_id}_day_${dayLabel}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-gutter animate-panel-enter">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
          <div>
            <CardTitle className="text-base">{result.data ? `${result.data.total_scenarios} stress scenarios` : 'Stress scenarios'}</CardTitle>
            <CardDescription>
              Each stress run is compared with a baseline for the same day. Click any scenario to open its formatted report.
            </CardDescription>
          </div>
          <Button size="sm" onClick={result.retry} disabled={loading}>
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            {loading ? 'Running comparisons…' : 'Run comparisons again'}
          </Button>
        </CardHeader>

        <CardContent className="pt-4 space-y-4">
          {loading && <p role="status" className="text-control text-muted-foreground">Running stress scenarios…</p>}
          {result.failed && <p role="alert" className="text-control text-[var(--chart-red)]">Could not run the stress scenarios. Run the suite to retry.</p>}
          {result.data && scenarios.length === 0 && <p className="text-control text-muted-foreground">No scenario results were returned.</p>}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {scenarios.map((s) => (
              <button
                type="button"
                key={s.scenario_id}
                onClick={() => setSelected(s)}
                className="w-full rounded-xl border border-border bg-muted/20 p-4 text-left transition-colors hover:bg-muted/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-control font-emphasis font-heading">{s.name}</h3>
                  <Badge variant={s.system_status === 'PASS' ? 'green' : 'orange'}>
                    {s.system_status === 'PASS' ? 'Criterion met' : 'Needs review'}
                  </Badge>
                </div>

                <p className="mt-2 text-caption text-muted-foreground">{s.trigger}</p>
                <dl className="mt-3 grid grid-cols-2 gap-3 rounded-control bg-accent p-3 text-caption">
                  <div><dt className="text-muted-foreground">Baseline</dt><dd className="mt-1 font-heading wrap-anywhere">{s.baseline_metric}</dd></div>
                  <div><dt className="text-muted-foreground">Stress run</dt><dd className="mt-1 font-heading wrap-anywhere">{s.key_metric}</dd></div>
                </dl>
                <p className="mt-3 text-caption text-muted-foreground">{s.module_response}</p>
                <p className="mt-2 inline-flex items-center gap-1.5 text-caption font-heading text-foreground">
                  <FileText aria-hidden="true" className="size-3.5" /> Open scenario report
                </p>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {selected && createPortal(
        <dialog
          ref={dialogRef}
          className="daily-report-dialog"
          aria-labelledby={titleId}
          onClose={() => setSelected(null)}
        >
          <div className="daily-report-toolbar">
            <div className="flex items-center justify-between gap-3">
              <span className="text-control font-heading">Scenario report</span>
              <Button size="icon" variant="ghost" aria-label="Close report" autoFocus onClick={closeDialog}>
                <X aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Print / Save PDF</Button>
              <Button size="sm" variant="outline" onClick={downloadReport}><Download aria-hidden="true" className="size-4" /> Download .md</Button>
              <Button size="sm" variant="ghost" onClick={() => void copyReport()}><Copy aria-hidden="true" className="size-4" /> Copy</Button>
            </div>
            <div role="status" className="mt-1 text-caption text-muted-foreground">{copyStatus}</div>
          </div>
          <div className="daily-report-scroll">
            <article className="daily-report-page">
              <header className="daily-report-heading">
                <p>Urban Municipal Corporation · Stress Scenario #{selected.scenario_id}</p>
                <h2 id={titleId}>{selected.name}</h2>
                <p>
                  Day {dayLabel}
                  {selected.ward ? ` · Target ward: ${selected.ward}` : ''}
                  {selected.stress_csp_status ? ` · CSP: ${selected.stress_csp_status}` : ''}
                </p>
              </header>

              <section>
                <h3>Scenario comparison</h3>
                <div className="daily-report-table">
                  <table aria-label="Scenario comparison summary">
                    <thead><tr><th scope="col">Check</th><th scope="col">Result</th></tr></thead>
                    <tbody>
                      <tr><th scope="row">Trigger</th><td>{selected.trigger}</td></tr>
                      <tr><th scope="row">Baseline</th><td className="tabular-nums">{selected.baseline_metric}</td></tr>
                      <tr><th scope="row">Stress run</th><td className="tabular-nums">{selected.key_metric}</td></tr>
                      <tr><th scope="row">Criterion</th><td>{selected.module_response}</td></tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {selected.stress_brief && (
                <section>
                  <h3>Multi-agent executive brief</h3>
                  <p>{selected.stress_brief}</p>
                </section>
              )}

              {intro && reportParagraphs(intro.split('\n').filter((line) => !line.startsWith('# ')))}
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
                        <table aria-label="Scenario epidemiological summary">
                          <thead><tr><th scope="col">Indicator</th><th scope="col">Day {dayLabel} result</th></tr></thead>
                          <tbody>
                            {rows.map(({ label, value }) => <tr key={label}><th scope="row">{label}</th><td className="tabular-nums">{inlineText(value)}</td></tr>)}
                          </tbody>
                        </table>
                      </div>
                    ) : reportParagraphs(lines)}
                  </section>
                )
              })}
            </article>
          </div>
        </dialog>,
        document.body,
      )}
    </div>
  )
}
