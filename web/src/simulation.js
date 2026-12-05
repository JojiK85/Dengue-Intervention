export const baseline = {
  day: 6, ward: 'ZONE_NORTH', kits: 350, teams: 5, beds: 80, policy: 'q_learning',
  unavailable_hospital: '', confirmed_cases: '', breteau_index: '', rainfall_mm: '',
  bed_occupancy_pct: '', report: '', use_gemini: false,
};

export const presets = {
  'Daily baseline': {},
  'Sudden case surge': { day: 1, confirmed_cases: 65 },
  'Possible under-reporting': { day: 2, ward: 'ZONE_SOUTH', confirmed_cases: 2, breteau_index: 34, rainfall_mm: 55 },
  'Mosquito-density spike': { day: 3, ward: 'ZONE_EAST', breteau_index: 48 },
  'Heavy rainfall': { day: 4, rainfall_mm: 85 },
  'Diagnostic-kit shortage': { day: 5, kits: 30 },
  'Field-team outage': { teams: 1 },
  'Hospital crowding': { ward: 'ZONE_CENTRAL', bed_occupancy_pct: 100, unavailable_hospital: 'HOSP_CIVIL_CENTRAL' },
  'Unverified citizen report': {
    day: 8, ward: 'ZONE_WEST', confirmed_cases: 1,
    report: 'WhatsApp forwarded message: hundreds dying in West Ward; someone said a lockdown is coming.',
  },
};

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
  const { confirmed_cases, breteau_index, rainfall_mm, bed_occupancy_pct, ...inputs } = form;
  const observations = Object.fromEntries(
    Object.entries({ confirmed_cases, breteau_index, rainfall_mm, bed_occupancy_pct })
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, Number(value)]),
  );
  return api('simulate', {
    method: 'POST', signal,
    body: JSON.stringify({ ...inputs, observations, unavailable_hospital: inputs.unavailable_hospital || null }),
  });
}
