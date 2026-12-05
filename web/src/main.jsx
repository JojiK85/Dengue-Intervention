import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ScenarioForm from './ScenarioForm.jsx';
import {
  AgentResults, LearningResults, Overview, PlanningResults, SearchResults, UncertaintyResults,
} from './Results.jsx';
import { api, scenarioForm, simulate, wardNames } from './simulation.js';
import './style.css';

const views = [
  ['overview', '', 'Overview', 'Ward surveillance'],
  ['search', '01', 'Search & CSP', 'Search and allocation'],
  ['planning', '02', 'Planning', 'Intervention plan'],
  ['risk', '03', 'Uncertainty', 'Risk and uncertainty'],
  ['learning', '04', 'Reinforcement learning', 'Intervention policy'],
  ['agents', '05', 'Generative AI', 'Agent decisions and advisories'],
];

function App() {
  const [config, setConfig] = useState(null);
  const [form, setForm] = useState(null);
  const [preset, setPreset] = useState('Daily baseline');
  const [run, setRun] = useState(null);
  const [view, setView] = useState('overview');
  const [inspectedWard, setInspectedWard] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api('config', { signal: controller.signal })
      .then(async (info) => {
        const baseline = scenarioForm(info.defaults);
        const result = await simulate(baseline, controller.signal);
        if (controller.signal.aborted) return;
        setConfig(info);
        setForm(baseline);
        setInspectedWard(result.selected_ward);
        setRun({ form: baseline, result, preset: 'Daily baseline' });
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [attempt]);

  async function runSimulation(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await simulate(form);
      setRun({ form, result, preset });
      setInspectedWard(result.selected_ward);
      if (window.matchMedia('(max-width: 790px)').matches) {
        requestAnimationFrame(() => document.getElementById('results-title')?.focus());
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function openView(id) {
    setView(id);
    if (window.matchMedia('(max-width: 790px)').matches) {
      requestAnimationFrame(() => document.getElementById('results-title')?.focus());
    }
  }

  function inspectWard(ward) {
    setInspectedWard(ward);
    setView('risk');
    requestAnimationFrame(() => document.getElementById('results-title')?.focus({ preventScroll: true }));
  }

  const result = run?.result;
  const viewTitle = views.find(([id]) => id === view)[3];

  return (
    <>
      <a href="#main" className="skip-link">Skip to workspace</a>
      <header className="masthead">
        <div className="frame masthead-inner">
          <span className="institution">IIT Bhubaneswar <span> / </span> Group 9</span>
          <span className="dataset">Synthetic data</span>
        </div>
      </header>
      <main id="main" className="frame">
        <div className="page-heading">
          <div>
            <h1>Dengue Surveillance Lab</h1>
            <p>Test ward-level evidence, resource limits and intervention decisions.</p>
          </div>
          {config && <button className="model-link" onClick={() => {
            setView('agents');
            requestAnimationFrame(() => document.getElementById('results-title')?.focus());
          }}>Gemini <span>{config.gemini_key_configured ? 'Key configured' : 'Key missing'}</span></button>}
        </div>

        <nav className="module-nav" aria-label="Assignment modules">
          {views.map(([id, number, title]) => (
            <button type="button" key={id} aria-current={view === id ? 'page' : undefined}
              onClick={() => openView(id)}>
              {number && <span aria-hidden="true">{number}</span>}{title}
            </button>
          ))}
        </nav>

        {!config && (
          <div className="startup" role={error ? 'alert' : 'status'}>
            {error ? (
              <><h2>Could not load the dashboard</h2><p>{error}</p>
                <button className="secondary" onClick={() => {
                  setError('');
                  setBusy(true);
                  setAttempt(attempt + 1);
                }}>Retry connection</button>
              </>
            ) : <p>Loading the baseline simulation…</p>}
          </div>
        )}

        {config && result && (
          <div className="workspace">
            <ScenarioForm form={form} preset={preset} config={config} busy={busy} onRun={runSimulation}
              change={(key, value) => {
                setForm((previous) => ({ ...previous, [key]: value }));
                setPreset('');
              }}
              applyPreset={(name, settings) => { setPreset(name); setForm(settings); }} />
            <section className="results" aria-labelledby="results-title" aria-busy={busy}>
              <div className="results-heading">
                <h2 id="results-title" tabIndex="-1">{viewTitle}</h2>
                <div className="run-label">
                  Day {String(result.day).padStart(2, '0')} <span>·</span> {run.preset || wardNames[result.selected_ward]}
                  <a className="edit-inputs" href="#scenario-preset">Edit inputs</a>
                </div>
              </div>
              {error && <p className="notice" role="alert">{error}</p>}
              <div role="status" className={busy || form !== run.form ? 'run-message' : 'visually-hidden'}>
                {busy ? 'Running with the submitted inputs…'
                  : form !== run.form ? 'Inputs changed. Run the simulation to refresh the results.'
                    : 'Day ' + result.day + ' results are ready.'}
              </div>
              {view === 'overview' && <Overview result={result} config={config} onInspect={inspectWard} />}
              {view === 'search' && <SearchResults result={result} config={config} />}
              {view === 'planning' && <PlanningResults result={result} />}
              {view === 'risk' && <UncertaintyResults result={result} ward={inspectedWard} onWardChange={setInspectedWard} />}
              {view === 'learning' && <LearningResults result={result} config={config} />}
              {view === 'agents' && <AgentResults result={result} config={config} />}
            </section>
          </div>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
