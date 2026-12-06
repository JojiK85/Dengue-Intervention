import { useCallback, useState } from 'react'
import { BrainCircuit, EyeOff } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { dengueApi } from '@/api/client'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology, ZoneSnapshot } from '@/types/dengue'
import type { SimulationConfig, SimulationRun } from '@/types/simulation'

interface UncertaintyViewProps {
  topology: CityTopology
  snapshots: Record<string, ZoneSnapshot>
  initialWard: string
  limits: SimulationConfig['limits']
  posteriors?: SimulationRun['posteriors']
}

const DAG_LABELS: Record<string, string> = {
  Rainfall: 'Rainfall',
  Temperature: 'Temperature',
  Humidity: 'Humidity',
  BreteauIndex: 'Mosquito Index',
  MobilityInflux: 'Commuter Travel',
  HealthcareAccess: 'Clinic Access',
  TrueRisk: 'True Risk',
  ReportedCases: 'Reported Cases',
  SuspectedCases: 'Suspected Cases',
  FieldVectorSignal: 'Field Signal',
  HospitalStrain: 'Hospital Strain',
}

const DAG_POS: Record<string, { x: number; y: number }> = {
  Rainfall: { x: 85, y: 46 },
  Temperature: { x: 225, y: 46 },
  Humidity: { x: 365, y: 46 },
  MobilityInflux: { x: 495, y: 120 },
  HealthcareAccess: { x: 85, y: 205 },
  BreteauIndex: { x: 225, y: 125 },
  TrueRisk: { x: 335, y: 205 },
  ReportedCases: { x: 75, y: 292 },
  SuspectedCases: { x: 215, y: 292 },
  FieldVectorSignal: { x: 355, y: 292 },
  HospitalStrain: { x: 495, y: 292 },
}

export function UncertaintyView({ topology, snapshots, initialWard, limits, posteriors }: UncertaintyViewProps) {
  const [selectedZone, setSelectedZone] = useState(initialWard)
  const snapshot = snapshots[selectedZone]
  const wardData = topology.zones.find((zone) => zone.zone_id === snapshot.zone_id)
  const [rainfall, setRainfall] = useState(snapshot.rainfall_mm)
  const [temp, setTemp] = useState(snapshot.temp_c)
  const [humidity, setHumidity] = useState(snapshot.humidity_pct)
  const [breteau, setBreteau] = useState(snapshot.breteau_index)
  const [mobility, setMobility] = useState(wardData?.mobility_influx ?? null)
  const [clinicAccess, setClinicAccess] = useState(wardData?.clinic_access_ratio ?? .5)
  const [reportedCases, setReportedCases] = useState<number | null>(snapshot.report_missing ? null : snapshot.confirmed_cases)
  const [underMult, setUnderMult] = useState(wardData?.underreporting_factor ?? 1)

  const handleSelectZonePreset = (zid: string) => {
    const observations = snapshots[zid]
    if (!observations) return
    setSelectedZone(zid)
    const demo = topology.zones.find((z) => z.zone_id === zid)
    setClinicAccess(demo?.clinic_access_ratio ?? .5)
    setUnderMult(demo?.underreporting_factor ?? 1)
    setRainfall(observations.rainfall_mm)
    setTemp(observations.temp_c)
    setHumidity(observations.humidity_pct)
    setBreteau(observations.breteau_index)
    setReportedCases(observations.report_missing ? null : observations.confirmed_cases)
    setMobility(demo?.mobility_influx ?? null)
  }

  const evidence = posteriors?.find((row) => row.zone_id === selectedZone)?.evidence
  const requestInference = useCallback((signal: AbortSignal) => dengueApi.inferUncertainty({
    day: snapshot.day,
    zone_id: selectedZone,
    rainfall_mm: rainfall,
    temperature_c: temp,
    humidity_pct: humidity,
    breteau_index: breteau,
    mobility_influx: mobility ?? undefined,
    clinic_access_ratio: clinicAccess,
    daily_reported_cases: reportedCases,
    suspected_cases: snapshot.suspected_cases,
    hospital_strain_observed: evidence?.HospitalStrain ? evidence.HospitalStrain === 'High' : undefined,
    field_vector_signal: evidence?.FieldVectorSignal ? evidence.FieldVectorSignal === 'Present' : undefined,
    underreporting_factor: underMult,
  }, signal), [selectedZone, rainfall, temp, humidity, breteau, mobility, clinicAccess, reportedCases,
    underMult, snapshot.day, snapshot.suspected_cases, evidence])
  const inference = useModuleResult(requestInference)
  const res = inference.data

  const posteriorData = res
    ? [
        { state: 'Low', prob: Number((res.p_low * 100).toFixed(1)), fill: 'var(--chart-green)' },
        { state: 'Moderate', prob: Number((res.p_mod * 100).toFixed(1)), fill: 'var(--chart-amber)' },
        { state: 'High', prob: Number((res.p_high * 100).toFixed(1)), fill: 'var(--chart-red)' },
      ]
    : []

  return (
    <div className="space-y-5 animate-panel-enter">
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Module 3 — Discrete Bayesian Network &amp; Under-Reporting Lab
              </CardTitle>
              <CardDescription>
                Exact Variable Elimination separates true latent risk from clinical under-reporting bias + Shannon entropy confidence
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {topology.zones.map((z) => (
                <Button
                  key={z.zone_id}
                  size="sm"
                  variant={selectedZone === z.zone_id ? 'default' : 'outline'}
                  onClick={() => handleSelectZonePreset(z.zone_id)}
                >
                  {z.zone_id.replace('ZONE_', '')}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section aria-label="Risk probability chart" className="flex min-w-0 flex-col gap-3 rounded-control border border-border p-4">
              <h3 className="text-control font-emphasis font-heading">Estimated risk probabilities</h3>
              {inference.loading && <p role="status" className="text-caption text-muted-foreground">Updating risk estimates…</p>}
              {inference.failed && (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert" className="text-caption text-[var(--chart-red)]">Could not update risk estimates.</p>
                  <Button size="sm" variant="outline" onClick={inference.retry}>Retry risk estimate</Button>
                </div>
              )}
              <div className="relative min-h-52 w-full flex-1">
                <ResponsiveContainer className="absolute inset-0" width="100%" height="100%">
                  <BarChart data={posteriorData} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="state" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                    <Tooltip
                      cursor={false}
                      formatter={(v) => [`${v}%`, 'Probability']}
                      contentStyle={{
                        fontSize: 'var(--text-caption)',
                        borderRadius: 'var(--radius-field)',
                        backgroundColor: 'var(--card)',
                        borderColor: 'var(--border)',
                      }}
                    />
                    <Bar dataKey="prob" radius={[5, 5, 0, 0]} activeBar={{ fillOpacity: 0.85, stroke: 'var(--foreground)', strokeWidth: 1.5 }}>
                      {posteriorData.map((entry) => (
                        <Cell key={entry.state} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {res && (
                <div className="space-y-2">
                  <p className="text-caption text-muted-foreground">
                    <strong>Shannon Confidence C(X):</strong> how certain the Bayes Net is (100% = clear winner, lower = split probabilities).{' '}
                    <strong>True Burden Estimate:</strong> confirmed cases scaled by the ward&apos;s under-reporting factor.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-[11px] text-muted-foreground">Inferred Alert Level</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge variant={alertVariant(res.alert_level)}>{res.alert_level}</Badge>
                      <span className="tabular-nums text-xs font-semibold">
                        P(High) = {(res.p_high * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-[11px] text-muted-foreground">Shannon Confidence C(X)</div>
                    <div className="mt-1 text-xl font-bold tabular-nums">
                      {(res.confidence_score * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-[11px] text-muted-foreground">True Burden Estimate</div>
                    <div className="mt-1 text-xl font-bold tabular-nums">
                      {reportedCases === null ? 'Unavailable' : res.estimated_true_cases}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        (confirmed report: {reportedCases ?? 'missing'})
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              )}
            </section>
            <section aria-label="Observed evidence" className="space-y-3 rounded-control border border-border bg-muted/30 p-4">
              <h3 className="text-control font-emphasis font-heading">Observed evidence</h3>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Rainfall</span>
                  <span className="tabular-nums font-semibold">{rainfall} mm</span>
                </div>
                <Slider thumbLabel="Rainfall" value={[rainfall]} {...limits.rainfall_mm} step={0.1} onValueChange={([v]) => setRainfall(v)} />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Temperature</span>
                  <span className="tabular-nums font-semibold">{temp.toFixed(1)} °C</span>
                </div>
                <Slider thumbLabel="Temperature" value={[temp]} {...limits.temperature_c} step={0.1} onValueChange={([v]) => setTemp(v)} />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Humidity</span>
                  <span className="tabular-nums font-semibold">{humidity}%</span>
                </div>
                <Slider thumbLabel="Humidity" value={[humidity]} {...limits.humidity_pct} step={0.1} onValueChange={([v]) => setHumidity(v)} />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Breteau Larval Index</span>
                  <span className="tabular-nums font-semibold">{breteau}</span>
                </div>
                <Slider thumbLabel="Breteau index" value={[breteau]} {...limits.breteau_index} step={0.1} onValueChange={([v]) => setBreteau(v)} />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Commuter Mobility Influx</span>
                  <span className="tabular-nums font-semibold">{mobility?.toFixed(2) ?? 'Not recorded'}</span>
                </div>
                <Slider thumbLabel="Mobility" value={[mobility ?? 0]} min={0} max={1} step={0.01} onValueChange={([v]) => setMobility(v)} />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Ward Clinic Access Ratio</span>
                  <span className="tabular-nums font-semibold">{Math.round(clinicAccess * 100)}%</span>
                </div>
                <Slider
                  thumbLabel="Clinic access"
                  value={[clinicAccess]}
                  min={0}
                  max={1.0}
                  step={0.02}
                  onValueChange={([v]) => setClinicAccess(v)}
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>Daily Reported Hospital Cases</span>
                  <span className="tabular-nums font-semibold">{reportedCases == null ? 'Missing' : `${reportedCases} cases`}</span>
                </div>
                <input aria-label="Reported cases" type="number"
                  className="min-h-11 w-full rounded-field border border-border bg-field px-3 text-control"
                  value={reportedCases ?? ''} disabled={reportedCases === null}
                  {...limits.confirmed_cases}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber
                    if (Number.isInteger(value) && event.target.validity.valid) setReportedCases(value)
                  }} />
                <label className="flex items-center gap-2 text-caption">
                  <input type="checkbox" checked={reportedCases === null}
                    onChange={(event) => setReportedCases(event.target.checked ? null : snapshot.confirmed_cases)} />
                  Confirmed report missing
                </label>
              </div>
            </section>
          </div>

          {res && (res.underreporting_detected ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong>Possible under-reporting in {wardData?.zone_name ?? selectedZone}.</strong>{' '}
                  The available evidence supports a field verification recommendation.
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3 text-control text-foreground">
                <span className="font-heading font-emphasis">
                  {reportedCases === null ? 'Confirmed case report is missing' : 'Reporting consistent (no under-reporting flag)'}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  Hospital strain probability: <strong className="text-foreground">{((res.hospital_strain_posterior.High ?? 0) * 100).toFixed(1)}%</strong>
                </span>
              </div>
            ))}

          {res && (
            <section aria-label="Bayesian network" className="min-w-0 overflow-hidden rounded-control border border-border bg-muted/20 p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold">
                <BrainCircuit className="h-4 w-4 text-accent-foreground" />
                Bayesian Network DAG
              </div>
              <svg viewBox="0 0 580 340" className="mx-auto block w-full max-w-2xl h-auto">
                  <defs>
                    <marker
                      id="dag-arrow"
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="5"
                      markerHeight="5"
                      orient="auto"
                    >
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--chart-neutral)" />
                    </marker>
                  </defs>

                  {res.dag.edges.map((e) => {
                    const p1 = DAG_POS[e.source]
                    const p2 = DAG_POS[e.target]
                    if (!p1 || !p2) return null
                    return (
                      <line
                        key={`${e.source}-${e.target}`}
                        x1={p1.x}
                        y1={p1.y + 18}
                        x2={p2.x}
                        y2={p2.y - 20}
                        stroke="var(--chart-neutral)"
                        strokeWidth={1.4}
                        strokeOpacity={0.65}
                        markerEnd="url(#dag-arrow)"
                      />
                    )
                  })}

                  {res.dag.nodes.map((node) => {
                    const pos = DAG_POS[node.id]
                    if (!pos) return null
                    const isQuery = node.id === 'TrueRisk'
                    const isObs = Boolean(node.observed_state)
                    return (
                      <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                        <rect
                          x={-58}
                          y={-18}
                          width={116}
                          height={36}
                          rx={8}
                          className={
                            isQuery
                              ? 'fill-rose-600 stroke-rose-400'
                              : isObs
                                ? 'fill-sky-900 dark:fill-sky-950 stroke-sky-400'
                                : 'fill-card stroke-border'
                          }
                          strokeWidth={1.5}
                        />
                        <text
                          y={-2}
                          textAnchor="middle"
                          className={`text-[10px] font-semibold ${
                            isQuery || isObs ? 'fill-white' : 'fill-foreground'
                          }`}
                        >
                          {DAG_LABELS[node.id] ?? node.id}
                        </text>
                        <text
                          y={11}
                          textAnchor="middle"
                          className={`tabular-nums text-[9px] ${
                            isQuery || isObs ? 'fill-sky-100' : 'fill-muted-foreground'
                          }`}
                        >
                          {isQuery
                            ? `High ${(res.p_high * 100).toFixed(0)}%`
                            : node.observed_state
                              ? `Obs: ${node.observed_state}`
                              : node.id === 'HospitalStrain'
                                ? `High ${((res.hospital_strain_posterior.High ?? 0) * 100).toFixed(0)}%`
                                : 'Unobserved'}
                        </text>
                      </g>
                    )
                  })}
                </svg>
            </section>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
