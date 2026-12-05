import { baseline, policyNames, presets, wardNames } from './simulation.js';

const observations = [
  ['confirmed_cases', 'Reported cases', 100000, 1],
  ['breteau_index', 'Breteau index', 100, 0.1],
  ['rainfall_mm', 'Rainfall (mm)', 500, 0.1],
  ['bed_occupancy_pct', 'Bed occupancy (%)', 100, 1],
];

const resources = [
  ['kits', 'Test kits', 10000], ['teams', 'Field teams', 100], ['beds', 'Surge beds', 10000],
];

export default function ScenarioForm({ form, change, preset, applyPreset, config, busy, onRun }) {
  return (
    <aside className="scenario" aria-labelledby="scenario-heading">
      <form onSubmit={onRun}>
        <h2 id="scenario-heading">Scenario inputs</h2>
        <label className="preset" htmlFor="scenario-preset">
          <span id="preset-label">Preset</span>
          <select id="scenario-preset" aria-labelledby="preset-label" value={preset} onChange={(event) => applyPreset(event.target.value, {
            ...baseline, ...presets[event.target.value], use_gemini: form.use_gemini,
          })}>
            <option value="" disabled>Custom inputs</option>
            {Object.keys(presets).map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>

        <fieldset className="field-grid">
          <label htmlFor="scenario-ward"><span id="ward-label">Ward</span>
            <select id="scenario-ward" aria-labelledby="ward-label" value={form.ward} onChange={(event) => change('ward', event.target.value)}>
              {Object.keys(config.wards).map((ward) => <option key={ward} value={ward}>{wardNames[ward]}</option>)}
            </select>
          </label>
          <label>Simulation day
            <input required type="number" min="1" max="30" value={form.day}
              onChange={(event) => change('day', event.target.valueAsNumber || '')} />
          </label>
        </fieldset>

        <fieldset>
          <legend>Ward observations</legend>
          <div className="field-grid">
            {observations.map(([name, text, max, step]) => (
              <label key={name}>{text}
                <input type="number" min="0" max={max} step={step} placeholder="Baseline"
                  value={form[name]} onChange={(event) => change(name, event.target.value)} />
              </label>
            ))}
          </div>
        </fieldset>

        <details className="resource-settings">
          <summary>City resources</summary>
          <fieldset aria-label="City resource limits">
            <div className="field-grid resource-grid">
              {resources.map(([name, text, max]) => (
                <label key={name}>{text}
                  <input required type="number" min="0" max={max} value={form[name]}
                    onChange={(event) => change(name, event.target.value === '' ? '' : event.target.valueAsNumber)} />
                </label>
              ))}
            </div>
            <label htmlFor="unavailable-hospital"><span id="hospital-label">Hospital with no free beds</span>
              <select id="unavailable-hospital" aria-labelledby="hospital-label" value={form.unavailable_hospital}
                onChange={(event) => change('unavailable_hospital', event.target.value)}>
                <option value="">None</option>
                {Object.entries(config.hospitals).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          </fieldset>
        </details>

        <details open={form.report ? true : undefined} className="report-settings">
          <summary>Field report and model settings</summary>
          <fieldset aria-label="Module 4 and 5 settings">
            <label htmlFor="rl-policy"><span id="policy-label">RL policy</span>
              <select id="rl-policy" aria-labelledby="policy-label" value={form.policy} onChange={(event) => change('policy', event.target.value)}>
                {Object.entries(policyNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label>Synthetic field report
              <textarea rows="3" maxLength="2000" value={form.report}
                onChange={(event) => change('report', event.target.value)}
                placeholder="Example: Stagnant water in an open drain in North Ward." />
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={form.use_gemini}
                onChange={(event) => change('use_gemini', event.target.checked)} />
              <span>Use Gemini for the executive brief</span>
            </label>
          </fieldset>
        </details>

        <button className="primary run-button" type="submit" disabled={busy}>
          {busy ? 'Running simulation…' : 'Run simulation'}
        </button>
      </form>
    </aside>
  );
}
