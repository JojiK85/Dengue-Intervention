const observationKeys = ['confirmed_cases', 'suspected_cases', 'breteau_index', 'rainfall_mm', 'temperature_c', 'humidity_pct',
  'bed_occupancy_pct', 'follow_up_breteau_index'];

export function scenarioForm(defaults, changes = {}) {
  const { observations, ...inputs } = { ...defaults, ...changes };
  return {
    ...inputs,
    citywide_rainfall_mm: inputs.citywide_rainfall_mm ?? '',
    spraying_units: inputs.spraying_units ?? '',
    unavailable_hospital: inputs.unavailable_hospital ?? '',
    report_missing: observations.report_missing ?? false,
    ...Object.fromEntries(observationKeys.map((key) => [key, observations[key] ?? ''])),
  };
}

export const wardNames = {
  ZONE_CENTRAL: 'Central', ZONE_NORTH: 'North', ZONE_SOUTH: 'South',
  ZONE_EAST: 'East', ZONE_WEST: 'West', ZONE_SLUM_LAKE: 'Lakefront',
};

export const policyNames = { q_learning: 'Q-learning', sarsa: 'SARSA' };

export const geminiMessages = {
  ok: 'Gemini returned an executive brief.',
  disabled: 'Gemini was off for this run.',
  key_missing: 'Set GEMINI_API_KEY in the backend environment or .env file.',
  model_unavailable: 'Google could not find this model for the configured key.',
  access_denied: 'Google denied access. Check the key and project permissions.',
  request_rejected: 'Google rejected the request. Check the key and model configuration.',
  rate_limited: 'Google returned a quota or rate limit.',
  connection_error: 'The backend could not connect to Google or the request timed out.',
  provider_error: 'Google returned a service error.',
  invalid_response: 'Gemini did not return a complete brief.',
};

export function label(value) {
  return value?.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase()) ?? 'Unavailable';
}

export function percent(value) {
  return (100 * value).toFixed(1) + '%';
}

export async function api(path, options = {}) {
  const response = await fetch('/api/' + path, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (typeof error?.detail === 'string') throw new Error(error.detail);
    if (Array.isArray(error?.detail)) {
      throw new Error(error.detail.map(({ loc, msg }) => label(loc.at(-1)) + ': ' + msg).join(' '));
    }
    throw new Error('The backend returned HTTP ' + response.status + '.');
  }
  return response.json();
}

export function simulate(form, signal) {
  const inputs = { ...form };
  const observations = { report_missing: inputs.report_missing };
  delete inputs.report_missing;
  for (const key of observationKeys) {
    const value = inputs[key];
    delete inputs[key];
    if (value !== '' && !(key === 'confirmed_cases' && observations.report_missing)) {
      observations[key] = Number(value);
    }
  }
  for (const key of ['citywide_rainfall_mm', 'spraying_units']) {
    inputs[key] = inputs[key] === '' ? null : Number(inputs[key]);
  }
  return api('simulate', {
    method: 'POST', signal,
    body: JSON.stringify({ ...inputs, observations, unavailable_hospital: inputs.unavailable_hospital || null }),
  });
}
