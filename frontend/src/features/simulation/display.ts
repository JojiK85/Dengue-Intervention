export function readable(value: string) {
  return value.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase())
}

export function percent(value: number) {
  return `${(value * 100).toFixed(1)}%`
}

export function providerStatus(status: string | null) {
  switch (status) {
    case 'ok': return 'Gemini returned a brief.'
    case 'disabled': return 'Gemini was off for this run.'
    case 'key_missing': return 'Gemini key is missing from the server configuration.'
    case 'rate_limited': return 'Gemini reached a rate or quota limit.'
    case 'model_unavailable': return 'The configured Gemini model is unavailable.'
    case 'access_denied': return 'Gemini denied access.'
    case 'request_rejected': return 'Gemini rejected the request.'
    case 'connection_error': return 'The server could not reach Gemini.'
    case 'invalid_response': return 'Gemini returned an incomplete response.'
    case 'provider_error': return 'Gemini reported a service error.'
    default: return 'Gemini status unavailable.'
  }
}
