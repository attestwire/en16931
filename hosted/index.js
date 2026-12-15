// Server-side only. Never retry a metered POST automatically.
export class AttestwireError extends Error {
  constructor(status, details, retryAfter) {
    super(details?.message || details?.error?.message || `Attestwire request failed (HTTP ${status})`);
    this.name = 'AttestwireError';
    this.status = status;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}

function notice(response) {
  const message = response.headers.get('X-Quota-Notice');
  const upgradeUrl = response.headers.get('X-Quota-Upgrade');
  return message && upgradeUrl ? { quotaNotice: { message, upgradeUrl } } : {};
}

export async function generatePdfWithDetails(invoice, options = {}) {
  const { apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, pdf, signal = AbortSignal.timeout(30000) } = options;
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY or explicitly use apiKey: "demo" with sample data.');
  if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice))
    throw new TypeError('Expected an invoice object.');
  if (invoice.profile !== undefined && invoice.profile !== 'facturx-en16931')
    throw new TypeError('Use the facturx-en16931 profile or omit profile for PDF output.');
  const response = await fetch('https://api.attestwire.com/v1/generate?format=pdf', {
    method: 'POST', redirect: 'error', credentials: 'omit', signal,
    headers: { 'x-attestwire-client': 'node-sdk', authorization: 'Bearer ' + apiKey.trim(), 'content-type': 'application/json' },
    body: JSON.stringify({ invoice: { ...invoice, profile: 'facturx-en16931' }, pdf }),
  });
  if (!response.ok) {
    throw new AttestwireError(response.status, await response.json().catch(() => null), response.headers.get('retry-after'));
  }
  if (!/^application\/pdf(?:;|$)/i.test(response.headers.get('content-type') ?? ''))
    throw new Error('Expected an application/pdf response.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Invalid PDF header.');
  const preview = apiKey.trim() === 'demo' || response.headers.get('attestwire-preview') === 'watermarked';
  return { bytes, preview, ...notice(response), upgradeUrl: preview ? 'https://attestwire.com/pricing?utm_source=sdk&utm_campaign=pdf_preview#plans' : null };
}

export async function generatePdf(invoice, options) {
  return (await generatePdfWithDetails(invoice, options)).bytes;
}

// Only this explicit hosted import transmits invoice data. A lost response
// might already have been billed, so there is no retry or automatic fallback.
async function check(body, contentType, options = {}) {
  const { apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, signal = AbortSignal.timeout(30000) } = options;
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY on your server.');
  const response = await fetch('https://api.attestwire.com/v1/validate', {
    method: 'POST', redirect: 'error', credentials: 'omit', signal, body,
    headers: { authorization: 'Bearer ' + apiKey.trim(), 'content-type': contentType, 'x-attestwire-client': 'node-sdk' },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new AttestwireError(response.status, result, response.headers.get('retry-after'));
  if (typeof result?.valid !== 'boolean' || !result.provenance?.ruleset ||
      !['errors', 'warnings', 'information'].every(k => Array.isArray(result[k])))
    throw new Error('Malformed Attestwire validation response.');
  return Object.assign(result, notice(response));
}

export async function validateInput(invoice, options) {
  if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice) || ArrayBuffer.isView(invoice))
    throw new TypeError('Expected an invoice object.');
  return check(JSON.stringify(invoice), 'application/json', options);
}

export async function validate(document, options) {
  if (typeof document !== 'string' && !(document instanceof Uint8Array))
    throw new TypeError('Expected XML text or XML/PDF bytes.');
  const pdf = typeof document !== 'string' && document.length >= 5 &&
    document[0] === 37 && document[1] === 80 && document[2] === 68 && document[3] === 70 && document[4] === 45;
  return check(document, pdf ? 'application/pdf' : 'application/xml', options);
}
