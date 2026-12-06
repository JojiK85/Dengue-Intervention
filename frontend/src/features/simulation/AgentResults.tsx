import { useEffect, useRef, useState } from 'react'
import { dengueApi } from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select'
import type { CityTopology } from '@/types/dengue'
import type { GeminiCheck, SimulationConfig, SimulationRun } from '@/types/simulation'
import { percent, providerStatus, readable } from './display'
import { ResultTable } from './ResultTable'

export function AgentResults({
  result, config, topology, ward, onSelectWard, onToggleGemini, geminiBusy,
}: {
  result: SimulationRun
  config: SimulationConfig
  topology: CityTopology
  ward: string
  onSelectWard?: (ward: string) => void
  onToggleGemini?: (useGemini: boolean) => void
  geminiBusy?: boolean
}) {
  const [check, setCheck] = useState<GeminiCheck>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [language, setLanguage] = useState<'en' | 'or'>('en')
  const controller = useRef<AbortController>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const decision = result.ward_decisions[ward]
  const advisory = result.advisories[ward]
  const recommendations = result.specialist_recommendations.filter((entry) => entry.ward === ward)
  const keyConfigured = check ? check.status !== 'key_missing' : config.gemini_key_configured

  async function verifyGemini() {
    const request = new AbortController()
    controller.current = request
    setChecking(true)
    setCheck(undefined)
    setError('')
    try {
      const response = await dengueApi.checkGemini(request.signal)
      if (!request.signal.aborted) setCheck(response)
    } catch {
      if (!request.signal.aborted) setError('Could not check Gemini. Try again.')
    } finally {
      if (!request.signal.aborted) setChecking(false)
    }
  }

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-control border border-border bg-muted/30 p-4" aria-label="Gemini connection">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-control font-emphasis font-heading">Gemini connection</h3>
            <p className="text-caption text-muted-foreground">{check?.model ?? config.gemini_model} · {keyConfigured ? 'Key configured' : 'Key missing'}</p>
          </div>
          <Button size="sm" variant="outline" disabled={checking} onClick={() => void verifyGemini()}>
            {checking ? 'Checking Gemini…' : 'Check Gemini'}
          </Button>
        </div>
        {!keyConfigured && <p className="text-caption text-muted-foreground">Set <code>GEMINI_API_KEY</code> in <code>.env</code>, your deployment environment (Render/Vercel), or your run command, then check again.</p>}
        {error && <p role="alert" className="text-caption text-[var(--chart-red)]">{error}</p>}
        {check && (
          <div role="status" className="space-y-1 text-caption">
            <p>{providerStatus(check.status)}</p>
            {check.sample && <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">{check.sample}</p>}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-control font-emphasis font-heading">Executive brief</h3>
            <Badge variant="secondary">{result.multi_agent_mode === 'gemini_refined' ? 'Gemini' : 'Rule-based'}</Badge>
          </div>
          {onToggleGemini && (
            <Button
              size="sm"
              variant="outline"
              disabled={geminiBusy || (result.multi_agent_mode !== 'gemini_refined' && !keyConfigured)}
              onClick={() => onToggleGemini(result.multi_agent_mode !== 'gemini_refined')}
            >
              {geminiBusy
                ? 'Updating brief…'
                : result.multi_agent_mode === 'gemini_refined'
                  ? 'Switch to Rule-based'
                  : 'Switch to Gemini'}
            </Button>
          )}
        </div>
        <p className="whitespace-pre-wrap wrap-anywhere text-control">{result.multi_agent_brief}</p>
        <p className="text-caption text-muted-foreground">{providerStatus(result.gemini_status)}</p>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          {decision ? (
            <div className="space-y-1">
              <h3 className="text-control font-emphasis font-heading">Coordinator proposal</h3>
              <p className="text-control font-heading">{readable(decision.selected_action)} · {readable(decision.lead_agent)}</p>
              <p className="text-control text-muted-foreground">{decision.rationale}</p>
            </div>
          ) : <div />}
          <div className="w-full sm:w-64">
            <SelectField label="Selected ward" value={ward} onChange={(event) => onSelectWard?.(event.target.value)}>
              {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
            </SelectField>
          </div>
        </div>
      </section>
      <ResultTable label="Specialist recommendations" columns={['Agent', 'Priority', 'Recommendation', 'Evidence']}
        rows={recommendations.map((entry) => ({
          id: entry.agent,
          cells: [readable(entry.agent), readable(entry.priority.toLowerCase()), readable(entry.action), entry.rationale],
        }))}
      />

      <section className="space-y-2">
        <h3 className="text-control font-emphasis font-heading">Field report review</h3>
        <ResultTable label="Parsed field reports" columns={['Detected ward', 'Credibility', 'Verification', 'Flags', 'Observations']}
          rows={result.field_reports.map((report, index) => ({
            id: String(index),
            cells: [
              config.wards[report.ward ?? ''] ?? 'Unknown', percent(report.credibility),
              report.needs_verification ? 'Needed' : 'No flag',
              report.flags.map(readable).join(', ') || 'None',
              [...report.breeding_sites, ...report.symptoms].map(readable).join(', ') || 'None detected',
            ],
          }))}
        />
      </section>
      {advisory && (
        <section className="space-y-2 rounded-control bg-accent p-4">
          <h3 className="text-control font-emphasis font-heading">Public advisory draft</h3>
          <SelectField label="Advisory language" value={language} onChange={(event) => setLanguage(event.target.value === 'or' ? 'or' : 'en')}>
            <option value="en">English</option><option value="or" lang="or">ଓଡ଼ିଆ (Odia)</option>
          </SelectField>
          <p lang={language} className="whitespace-pre-wrap text-control">{language === 'or' ? advisory.odia_advisory : advisory.english_advisory}</p>
        </section>
      )}
    </div>
  )
}
