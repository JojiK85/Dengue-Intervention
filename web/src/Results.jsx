import { useState } from 'react';
import { api, geminiMessages, label, percent, policyNames, wardNames } from './simulation.js';

function DataTable({ columns, rows, name }) {
  if (!rows.length) return <p className="empty">No {name.toLowerCase()} for this run.</p>;
  return (
    <div className={'table-wrap' + (columns.length > 3 ? ' table-wide' : '')}>
      <table role="table" aria-label={name}>
        <thead role="rowgroup"><tr role="row">{columns.map((column) => <th role="columnheader" key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(([key, first, ...cells]) => (
          <tr role="row" key={key}>
            <th role="rowheader" scope="row">{first}</th>
            {cells.map((cell, index) => <td role="cell" key={columns[index + 1]}><span className="table-label" aria-hidden="true">{columns[index + 1]}</span>{cell}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function RiskBar({ value }) {
  return (
    <span className="risk-value">
      <span className="risk-track" aria-hidden="true"><span style={{ width: percent(value) }} /></span>
      {percent(value)}
    </span>
  );
}

function Alert({ level }) {
  return <span className={'alert ' + level.toLowerCase()}>{label(level.toLowerCase())}</span>;
}

function Reading({ title, children }) {
  return <div><dt>{title}</dt><dd>{children}</dd></div>;
}

export function Overview({ result, config, onInspect }) {
  const { city_summary: city, wards } = result;
  const ordered = Object.values(wards).sort((a, b) => b.risk_score - a.risk_score);
  return (
    <>
      <dl className="readings">
        <Reading title="Reported cases">{city.total_confirmed_cases}</Reading>
        <Reading title="High-alert wards">{city.high_risk_zones.length} <small>/ {city.total_zones}</small></Reading>
        <Reading title="Possible under-reporting">{city.underreporting_zones.length} <small>wards</small></Reading>
      </dl>
      <DataTable name="Ward risk register" columns={['Ward', 'Alert', 'High-risk probability', 'Cases', 'Confidence']}
        rows={ordered.map((ward) => [
          ward.zone_id,
          <button className="text-button ward-button" onClick={() => onInspect(ward.zone_id)}>
            {wardNames[ward.zone_id]}<small>{config.wards[ward.zone_id]}</small>
          </button>,
          <Alert level={ward.alert_level} />, <RiskBar value={ward.risk_score} />,
          ward.report_missing ? 'Missing' : ward.confirmed_cases, percent(ward.confidence_score),
        ])} />
      <p className="table-note">Confidence measures how concentrated the Bayesian estimate is. Select a ward to see its full probability distribution.</p>
    </>
  );
}

export function SearchResults({ result, config }) {
  const route = result.selected_route;
  const place = (id) => config.hospitals[id] || wardNames[id] || label(id);
  return (
    <>
      <h3>A* hospital route</h3>
      {route.error ? <p className="notice">{route.error}</p> : (
        <>
          <p className="result-lead">{place(route.assigned_hospital)}</p>
          <dl className="readings compact">
            <Reading title="Travel time">{route.travel_time_min} min</Reading>
            <Reading title="Available beds">{route.available_beds}</Reading>
            <Reading title="Nodes expanded">{route.nodes_expanded}</Reading>
          </dl>
          <p className="route-path">{route.path.map(place).join(' → ')}</p>
        </>
      )}
      <div className="result-section">
        <h3>CSP resource allocation</h3>
        <p className={result.csp_is_relaxed ? 'notice' : 'table-note'}>
          {result.csp_is_relaxed ? 'Resource limits required a best-effort allocation.' : 'The allocator found a feasible assignment.'}
        </p>
        {!!result.csp_conflicts.length && <ul className="conflicts">{result.csp_conflicts.map((conflict) => <li key={conflict}>{conflict}</li>)}</ul>}
        <DataTable name="CSP assignments" columns={['Ward', 'Field teams', 'Test kits', 'Surge beds']}
          rows={Object.entries(result.allocations).map(([id, assignment]) => [
            id, wardNames[id], assignment.teams, assignment.kits, assignment.beds,
          ])} />
      </div>
    </>
  );
}

export function PlanningResults({ result }) {
  const tasks = result.planning_tasks.filter((task) => task.zone === result.selected_ward)
    .sort((a, b) => a.ES - b.ES || a.EF - b.EF);
  return (
    <>
      <dl className="readings compact">
        <Reading title="Citywide plan duration">{result.project_duration_days} <small>days</small></Reading>
        <Reading title="Critical-path tasks">{result.critical_path.length}</Reading>
      </dl>
      <h3>Critical-path schedule · {wardNames[result.selected_ward]}</h3>
      <DataTable name="Scheduled tasks" columns={['Action', 'Earliest start', 'Earliest finish', 'Slack', 'Critical']}
        rows={tasks.map((task) => [
          task.task_id, label(task.task_id.replace('_' + task.zone, '')),
          'Day ' + task.ES, 'Day ' + task.EF, task.slack + ' d', task.is_critical ? 'Yes' : 'No',
        ])} />
      <p className="table-note">These are scheduled recommendations. The timing comes from the planner’s critical-path calculation.</p>
    </>
  );
}

export function UncertaintyResults({ result, ward, onWardChange }) {
  const estimate = result.posteriors.find((row) => row.zone_id === ward);
  const snapshot = result.wards[ward];
  return (
    <>
      <label className="ward-select"><span id="inspect-ward-label">Inspect ward</span>
        <select aria-labelledby="inspect-ward-label" value={ward} onChange={(event) => onWardChange(event.target.value)}>
          {Object.keys(result.wards).map((id) => <option key={id} value={id}>{wardNames[id]}</option>)}
        </select>
      </label>
      <dl className="readings compact">
        <Reading title="Alert"><Alert level={estimate.alert_level} /></Reading>
        <Reading title="Confidence">{percent(snapshot.confidence_score)}</Reading>
        <Reading title="Possible under-reporting">{estimate.underreporting_flag ? 'Flagged' : 'Clear'}</Reading>
      </dl>
      <h3>Bayesian posterior</h3>
      <DataTable name="Posterior risk distribution" columns={['Risk level', 'Probability']}
        rows={['High', 'Moderate', 'Low'].map((level) => [level, level, <RiskBar value={estimate['P_Risk_' + level]} />])} />
      <p className="table-note">
        Reported cases {snapshot.confirmed_cases} · Estimated burden {estimate.estimated_true_cases} ·
        Breteau index {snapshot.breteau_index} · Rainfall {snapshot.rainfall_mm} mm
      </p>
    </>
  );
}

export function LearningResults({ result, config }) {
  const recommendation = result.rl_recommendations[result.selected_ward];
  const stateLabels = ['Risk', 'Breteau index', 'Hospital load', 'Kits', 'Rainfall', 'Uncertainty'];
  return (
    <>
      <h3>{policyNames[result.policy]} recommendation · {wardNames[result.selected_ward]}</h3>
      <p className="result-lead">{label(recommendation.action)}</p>
      <p className="table-note">Q-value {recommendation.q_value.toFixed(3)}</p>
      <dl className="state-bins">
        {stateLabels.map((key, index) => <Reading key={key} title={key}>{recommendation.state[index]}</Reading>)}
      </dl>
      <p className="table-note">The policy uses discretized ward inputs. Larger bins represent higher values for the named input.</p>
      <div className="result-section">
        <h3>Saved benchmark comparison</h3>
        <DataTable name="Saved benchmark results" columns={['Policy', 'Mean reward', 'Mean new infections', 'Mean action cost']}
          rows={config.rl_benchmark.map((policy) => [
            policy.policy, policy.policy, policy.mean_reward, policy.mean_new_infections, policy.mean_action_cost,
          ])} />
      </div>
    </>
  );
}

export function AgentResults({ result, config }) {
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const ward = result.selected_ward;
  const decision = result.ward_decisions[ward];
  const live = result.multi_agent_mode === 'gemini_refined';

  async function checkProvider() {
    setBusy(true);
    setCheck(null);
    try {
      setCheck(await api('gemini/check', { method: 'POST' }));
    } catch (error) {
      setCheck({ error: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="gemini-panel" aria-labelledby="gemini-title">
        <div className="section-heading">
          <div>
            <h3 id="gemini-title">Gemini connection</h3>
            <p>{config.gemini_model} · {config.gemini_key_configured ? 'Key configured' : 'Key missing'}</p>
          </div>
          <button className="secondary" disabled={busy} onClick={checkProvider}>
            {busy ? 'Checking connection…' : 'Check Gemini'}
          </button>
        </div>
        <div className="provider-result" aria-live="polite">
          {check?.error && <p className="notice" role="alert">{check.error}</p>}
          {check?.status && <p className={check.status === 'ok' ? 'provider-success' : 'notice'}>
            {geminiMessages[check.status] || 'The provider returned an unexpected status.'}
          </p>}
          {check?.sample && <p className="sample">{check.sample}</p>}
        </div>
      </section>

      <h3>Executive brief</h3>
      <p className="table-note">{live ? 'Generated by Gemini' : 'Rule-based brief. ' + geminiMessages[result.gemini_status]}</p>
      <p className="brief">{result.multi_agent_brief}</p>
      <div className="result-section">
        <h3>Reconciled decision · {wardNames[ward]}</h3>
        <p className="result-lead">{label(decision.selected_action)}</p>
        <p>{decision.rationale}</p>
        <DataTable name="Specialist recommendations" columns={['Agent', 'Priority', 'Recommendation']}
          rows={result.specialist_recommendations.filter((entry) => entry.ward === ward).map((entry) => [
            entry.agent, entry.agent.replace(/([a-z])([A-Z])/g, '$1 $2'), label(entry.priority.toLowerCase()), label(entry.action),
          ])} />
      </div>

      <div className="result-section">
        <h3>Field report review</h3>
        <DataTable name="Submitted field reports" columns={['Detected ward', 'Credibility', 'Verification', 'Flags']}
          rows={result.field_reports.map((report, index) => [
            index, wardNames[report.ward] || 'Unknown', percent(report.credibility),
            report.needs_verification ? 'Needed' : 'No flag',
            report.flags.map(label).join(', ') || 'None',
          ])} />
        {result.field_reports.map((report, index) => (
          <p className="table-note" key={index}>
            Sites {report.breeding_sites.join(', ') || 'None detected'} · Symptoms {report.symptoms.join(', ') || 'None detected'}
          </p>
        ))}
      </div>

      <div className="result-section">
        <h3>English advisory draft</h3>
        <p className="brief">{result.advisories[ward].english_advisory}</p>
      </div>
    </>
  );
}
