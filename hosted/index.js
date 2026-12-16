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
    headers: { ...operationHeaders(options, 'node-pdf'), 'x-attestwire-client': 'node-sdk', authorization: 'Bearer ' + apiKey.trim(), 'content-type': 'application/json' },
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
  const mode = options.mode;
  if (mode !== undefined && (!['strict','kosit'].includes(mode) || contentType !== 'application/xml'))
    throw new TypeError('Choose strict or kosit for XML documents only.');
  const response = await fetch('https://api.attestwire.com/v1/validate' + (mode ? '?mode=' + mode : ''), {
    method: 'POST', redirect: 'error', credentials: 'omit', signal, body,
    headers: { ...operationHeaders(options, 'node-validate'), authorization: 'Bearer ' + apiKey.trim(), 'content-type': contentType, 'x-attestwire-client': 'node-sdk' },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new AttestwireError(response.status, result, response.headers.get('retry-after'));
  if (mode && !result?.verdicts) throw new Error('The server did not return the requested verdicts.');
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

const channels = ['pdf-lib', 'e-invoice-eu', 'existing-pdf', 'batch', 'compare', 'france', 'node-pdf', 'node-validate', 'verify'];
function operationHeaders(options, fallback) {
  return {
    'x-attestwire-integration': channels.includes(options.integration) ? options.integration : fallback,
    ...(options.prepaid === true ? { 'attestwire-credits': 'use' } : {}),
  };
}

export async function compareValidation(input, options = {}) {
  const local = await import('../dist/index.js');
  const file = typeof input === 'string' || input instanceof Uint8Array;
  const baseline = file ? local.validate(input, { mode: options.mode }) : local.validateInput(input);
  const hosted = await (file ? validate : validateInput)(input, { ...options, integration: 'compare' });
  const ids = r => [...new Set(r.errors.map(e => e.rule))].sort();
  return { local: { valid: baseline.valid, rules: ids(baseline) }, hosted,
    sameVerdict: baseline.valid === hosted.valid };
}

async function operation(path, body, type, options, channel) {
  const { apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, signal = AbortSignal.timeout(75000) } = options;
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY on your server.');
  const headers = { ...operationHeaders(options, channel), 'x-attestwire-client': 'node-sdk',
    authorization: 'Bearer ' + apiKey.trim() };
  if (type) headers['content-type'] = type;
  if (path !== 'recipient') {
    if (options.processor !== 'hostup-no-dpa') throw new Error('Explicit HostUp consent required. Unavailable under existing DPAs.');
    headers['attestwire-processor'] = options.processor;
  }
  const response = await fetch('https://api.attestwire.com/v1/' + path, {
    method: 'POST', headers, body, redirect: 'error', credentials: 'omit', signal,
  });
  if (!response.ok) throw new AttestwireError(response.status, await response.json().catch(() => null), response.headers.get('retry-after'));
  return response;
}

function fileBytes(data, pdf) {
  const bytes = typeof data === 'string' && !pdf ? new TextEncoder().encode(data) : data;
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > (pdf ? 5 : 1) * 1048576 ||
      (pdf && new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-'))
    throw new TypeError(pdf ? 'Expected PDF bytes up to 5 MiB.' : 'Expected XML up to 1 MiB.');
  return bytes;
}

export async function preserveLayout(pdf, xml, options = {}) {
  const fromLib = typeof pdf?.save === 'function';
  const form = new FormData();
  form.append('xml', new Blob([fileBytes(xml, false)], { type: 'application/xml' }), 'invoice.xml');
  form.append('pdf', new Blob([fileBytes(fromLib ? await pdf.save() : pdf, true)], { type: 'application/pdf' }), 'original.pdf');
  if (options.allowImage === true) form.append('allowImage', 'true');
  const res = await operation('layout', form, null, options, fromLib ? 'pdf-lib' : 'existing-pdf');
  const bytes = new Uint8Array(await res.arrayBuffer());
  const layout = res.headers.get('attestwire-layout');
  if ((layout !== 'original' && !(options.allowImage === true && layout === 'image')) ||
      new TextDecoder().decode(bytes.subarray(0,5)) !== '%PDF-') throw new Error('Invalid layout response.');
  return { bytes, layout };
}

export async function verifyHosted(data, options = {}) {
  const pdf = data instanceof Uint8Array && new TextDecoder().decode(data.subarray(0,5)) === '%PDF-';
  const res = await operation('verify', fileBytes(data, pdf), pdf ? 'application/pdf' : 'application/xml', options, 'verify');
  const result = await res.json();
  if (typeof result?.kosit?.accepted !== 'boolean' || (pdf && typeof result.veraPDF?.compliant !== 'boolean'))
    throw new Error('Invalid verification response.');
  return result;
}

// Sequential and lazy. Save each result before requesting the next one.
// Unknown delivery, throttling, quota and infrastructure errors stop the batch.
export async function* processBatch(jobs, options = {}) {
  let index = 0;
  const opts = { ...options, integration: 'batch' };
  for await (const job of jobs) {
    opts.signal?.throwIfAborted();
    let item;
    try {
      let result;
      if (job.operation === 'layout') result = await preserveLayout(job.pdf, job.xml, opts);
      else if (job.operation === 'verify') result = await verifyHosted(job.document, opts);
      else if (job.operation === 'generate') result = await generatePdfWithDetails(job.invoice, opts);
      else throw new TypeError('Unknown batch operation.');
      item = { index, ok: true, result };
    } catch (error) {
      if (!(error instanceof AttestwireError) || ![400, 413, 422].includes(error.status)) throw error;
      item = { index, ok: false, error };
    }
    index++;
    yield item;
  }
}

export async function lookupFrenchCompany(id, options = {}) {
  const { isValidSiren, isValidSiret } = await import('../dist/index.js');
  if (typeof id !== 'string' || !/^(?:\d{9}|\d{14})$/.test(id) || /^0+$/.test(id) ||
      !(id.length === 9 ? isValidSiren(id) : isValidSiret(id))) throw new TypeError('Invalid SIREN or SIRET.');
  const res = await operation('recipient', JSON.stringify({ country: 'FR', id, id_type: id.length === 9 ? 'siren' : 'siret' }),
    'application/json', options, 'france');
  const data = await res.json();
  if (typeof data?.charged !== 'boolean') throw new Error('Invalid register response.');
  return { company: data.register ?? null, charged: data.charged };
}

// Offline, opt-in French domestic B2B preflight. The billing context must
// come from the source system. Never infer it from the amount or VAT rate.
export async function checkFrenchInvoice(invoice, billingContext) {
  const { isValidSiren } = await import('../dist/index.js');
  const findings = [];
  const add = (field, message) => findings.push({ field, message });
  const contexts = 'B1 S1 M1 B2 S2 M2 S3 B4 S4 M4 S5 S6 B7 S7 B8 S8 M8 B9 S9 M9'.split(' ');
  if (!contexts.includes(billingContext)) add('BT-23', 'BR-FR-08: provide an allowed French billing context.');
  for (const [role, field, vatField] of [['seller','BT-30','BT-31'], ['buyer','BT-47','BT-48']]) {
    const party = invoice?.[role];
    if (party?.address?.countryCode !== 'FR') throw new TypeError('French domestic B2B checks require two French parties.');
    const id = party.legalRegistrationId;
    if (typeof id !== 'string' || !/^\d{9}$/.test(id) || !isValidSiren(id) || id === '000000000') {
      add(field, 'Supply the nine-digit SIREN with valid check digits.');
      continue;
    }
    if (party.legalRegistrationSchemeId !== '0002') add(field + '-1', 'Use scheme 0002 for a SIREN.');
    const vat = String(party.vatId ?? '').replace(/\s/g,'').toUpperCase();
    if (vat.startsWith('FR') && (!/^FR[A-Z0-9]{2}\d{9}$/.test(vat) || vat.slice(4) !== id ||
        (/^FR\d{11}$/.test(vat) && Number(vat.slice(2,4)) !== (12 + 3 * (Number(id) % 97)) % 97)))
      add(vatField, 'Check the French VAT number against the SIREN.');
    const endpoint = party.electronicAddress;
    if (endpoint?.schemeId === '0225' && String(endpoint.value).split('_')[0] !== id)
      add(role === 'buyer' ? 'BT-49' : 'BT-34', 'The French routing address must start with the party SIREN.');
  }
  return { findings, passed: findings.length === 0 };
}
