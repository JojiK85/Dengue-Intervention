import { useState, type ComponentProps, type FormEvent } from 'react'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SelectField } from '@/components/ui/select'
import type { LearningPolicy, ScenarioInput, SimulationConfig } from '@/types/simulation'
import { policies } from './presets'
import { readable } from './display'

const OBSERVATIONS = [
  ['confirmed_cases', 'Confirmed cases', 1],
  ['suspected_cases', 'Suspected cases', 1],
  ['breteau_index', 'Breteau index', 'any'],
  ['rainfall_mm', 'Ward rainfall (mm)', 'any'],
  ['temperature_c', 'Temperature (°C)', 'any'],
  ['humidity_pct', 'Humidity (%)', 'any'],
  ['bed_occupancy_pct', 'Bed occupancy (%)', 1],
  ['follow_up_breteau_index', 'Follow-up Breteau index', 'any'],
] as const

const RESOURCES = [
  ['teams', 'Field teams'],
  ['kits', 'Diagnostic kits'],
  ['beds', 'Surge beds'],
  ['vehicles', 'Vehicles'],
] as const

const inputClass = 'min-h-11 w-full rounded-field border border-border bg-field px-3 py-2 text-control'

function NumberField({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="block min-w-0 space-y-1.5 text-caption font-heading text-muted-foreground">
      <span className="block">{label}</span>
      <input {...props} type="number" className={inputClass + ' block font-label text-foreground tabular-nums'} />
    </label>
  )
}

export function SimulationForm({
  config,
  busy,
  onRun,
  day,
  ward,
  previous,
}: {
  config: SimulationConfig
  busy: boolean
  onRun: (input: ScenarioInput) => void
  day: number
  ward: string
  previous?: ScenarioInput
}) {
  const [preset, setPreset] = useState(previous ? '' : 'Daily baseline')
  const [input, setInput] = useState(() => previous ?? { ...config.defaults, day, ward })
  const [revision, setRevision] = useState(0)
  const [reportMissing, setReportMissing] = useState(previous?.observations.report_missing ?? false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const observations: ScenarioInput['observations'] = { report_missing: reportMissing }
    for (const [key] of OBSERVATIONS) {
      const value = values.get(key)
      if (value !== null && value !== '') observations[key] = Number(value)
    }
    onRun({
      day: Number(values.get('day')),
      ward: String(values.get('ward')),
      teams: Number(values.get('teams')),
      kits: Number(values.get('kits')),
      beds: Number(values.get('beds')),
      vehicles: Number(values.get('vehicles')),
      spraying_units: values.get('spraying_units') === '' ? null : Number(values.get('spraying_units')),
      response_minutes: Number(values.get('response_minutes')),
      citywide_rainfall_mm: values.get('citywide_rainfall_mm') === '' ? null : Number(values.get('citywide_rainfall_mm')),
      observations,
      unavailable_hospital: String(values.get('unavailable_hospital')) || null,
      policy: values.get('policy') as LearningPolicy,
      report: String(values.get('report')),
      recent_intervention: String(values.get('recent_intervention')) || null,
      use_gemini: values.has('use_gemini'),
    })
  }

  return (
    <Card>
      <CardHeader><CardTitle>Scenario inputs</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem] items-end gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_auto]">
            <SelectField label="Scenario preset" className="col-span-full sm:col-span-1" value={preset} onChange={(event) => {
              const name = event.target.value
              const next = name === 'Daily baseline' ? { ...config.defaults, day, ward } : { ...config.defaults, ...config.presets[name] }
              setPreset(name)
              setInput(next)
              setReportMissing(next.observations.report_missing ?? false)
              setRevision((value) => value + 1)
            }}>
              <option value="" disabled>Custom inputs</option>
              {Object.keys(config.presets).map((name) => <option key={name}>{name}</option>)}
            </SelectField>
            <div key={revision} className="contents" onChange={() => setPreset('')}>
              <SelectField label="Ward" name="ward" required defaultValue={config.wards[input.ward] ? input.ward : Object.keys(config.wards)[0]}>
                {Object.entries(config.wards).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </SelectField>
              <NumberField label="Day" name="day" {...config.limits.day} defaultValue={input.day} required />
              <Button type="submit" className="col-span-full min-h-11 w-full sm:col-span-1" disabled={busy}>
                <Play aria-hidden="true" className="size-4" /> {busy ? 'Running simulation…' : 'Run simulation'}
              </Button>
              <details className="col-span-full min-w-0 border-t border-border pt-2" onInvalid={(event) => { event.currentTarget.open = true }}>
                <summary className="cursor-pointer rounded-field py-2 text-control font-label">Edit scenario details</summary>
                <div className="mt-3 grid items-start gap-4 md:grid-cols-2">
                  <fieldset className="grid min-w-0 grid-cols-2 gap-3">
                    <legend className="pr-2 text-control font-emphasis font-heading">Ward observations</legend>
                    {OBSERVATIONS.map(([key, label, step]) => (
                      <NumberField key={key} label={label} name={key} {...config.limits[key]} step={step}
                        disabled={key === 'confirmed_cases' && reportMissing} defaultValue={input.observations[key]}
                        placeholder={key === 'suspected_cases' || key === 'follow_up_breteau_index' ? 'Not recorded' : 'Baseline'} />
                    ))}
                    <NumberField label="Citywide rainfall (mm)" name="citywide_rainfall_mm" {...config.limits.citywide_rainfall_mm}
                      step="any" defaultValue={input.citywide_rainfall_mm ?? undefined} placeholder="Baseline" />
                    <label className="col-span-2 flex min-h-10 items-center gap-2 text-control">
                      <input type="checkbox" checked={reportMissing} onChange={(event) => setReportMissing(event.target.checked)} />
                      Confirmed report missing
                    </label>
                  </fieldset>
                  <fieldset className="grid min-w-0 grid-cols-2 gap-3">
                    <legend className="pr-2 text-control font-emphasis font-heading">Resource limits</legend>
                    {RESOURCES.map(([key, label]) => (
                      <NumberField key={key} label={label} name={key} {...config.limits[key]} defaultValue={input[key]} required />
                    ))}
                    <NumberField label="Spraying units" name="spraying_units" {...config.limits.spraying_units} placeholder="Depot stock" defaultValue={input.spraying_units ?? undefined} />
                    <NumberField label="Response limit (min)" name="response_minutes" {...config.limits.response_minutes} defaultValue={input.response_minutes} required />
                    <SelectField label="Full hospital" name="unavailable_hospital" defaultValue={input.unavailable_hospital ?? ''}>
                      <option value="">None</option>
                      {Object.entries(config.hospitals).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </SelectField>
                  </fieldset>
                  <fieldset className="grid min-w-0 gap-3 border-t border-border pt-2 md:col-span-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    <legend className="pr-2 text-control font-emphasis font-heading">Policy and field report</legend>
                    <SelectField label="Learning policy" name="policy" defaultValue={input.policy}>
                      {Object.entries(policies).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </SelectField>
                    <SelectField label="Last completed intervention" name="recent_intervention" defaultValue={input.recent_intervention ?? ''}>
                      <option value="">None recorded</option>
                      {config.interventions.map((action) => <option key={action} value={action}>{readable(action)}</option>)}
                    </SelectField>
                    <label className="block space-y-1.5 text-caption font-heading text-muted-foreground">
                      <span>Synthetic field report</span>
                      <textarea name="report" rows={3} maxLength={2000} defaultValue={input.report} className={inputClass + ' resize-y font-label text-foreground'} />
                    </label>
                    <label className="flex items-start gap-2 text-caption">
                      <input type="checkbox" name="use_gemini" defaultChecked={input.use_gemini} className="mt-0.5 size-4 shrink-0 accent-[var(--focus)]" />
                      Use Gemini for the executive brief
                    </label>
                  </fieldset>
                </div>
              </details>
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  )
}
