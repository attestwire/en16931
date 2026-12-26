import {approved} from '../adapters/preferences.js';
import { mappedSource } from '../adapters/accounting.js';
// Server-side only. Never retry a metered POST automatically.
export class AttestwireError extends Error {
  constructor(status, details, retryAfter) {
    super(details?.message || details?.error?.message || `Attestwire request failed (HTTP ${status})`);
    this.name = 'AttestwireError';
    this.status = status;
    this.details = details;
    // Advisory only. Never follow an error response to another endpoint.
    this.nextStep = details?.next_step;
    this.retryAfter = retryAfter;
  }
}

/** Read the current allowance without sending an invoice or starting checkout. */
export async function getUsage({ apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, signal = AbortSignal.timeout(15000) } = {}) {
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY on your server. No request was sent.');
  const response = await fetch('https://api.attestwire.com/v1/usage', {
    method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
    headers: { authorization: 'Bearer ' + apiKey.trim(), 'x-attestwire-client': 'node-sdk' },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new AttestwireError(response.status, result, response.headers.get('retry-after'));
  if (!result?.tier || typeof result.tier !== 'string' || !Number.isSafeInteger(result.remaining) ||
      !Number.isSafeInteger(result.used) || !Number.isSafeInteger(result.limit) ||
      typeof result.past_due !== 'boolean' || !Number.isFinite(Date.parse(result.resets_at))) {
    throw new Error('Could not confirm your allowance. Check usage again before sending an invoice.');
  }
  return result;
}

function notice(response) {
  const message = response.headers.get('X-Quota-Notice');
  const upgradeUrl = response.headers.get('X-Quota-Upgrade');
  return message && upgradeUrl ? { quotaNotice: { message, upgradeUrl } } : {};
}

// The JSON envelope includes the XML, warnings and ruleset in one metered call.
// Never validate separately or retry after an uncertain response.
export async function generateXmlWithDetails(invoice, options = {}) {
  const { apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, signal = AbortSignal.timeout(30000), checkMapping } = options;
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY on your server.');
  if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice) || ArrayBuffer.isView(invoice))
    throw new TypeError('Expected an invoice object.');
  if (checkMapping !== undefined && checkMapping !== 'erpnext')
    throw new TypeError('Use checkMapping: "erpnext" or omit checkMapping. No request was sent.');
  const query = checkMapping === 'erpnext' ? '?check_mapping=erpnext' : '';
  const response = await fetch('https://api.attestwire.com/v1/generate' + query, {
    method: 'POST', redirect: 'error', credentials: 'omit', signal,
    headers: { ...operationHeaders(options, checkMapping ?? mappedSource(invoice) ?? 'node-xml'), 'x-attestwire-client': options.guidedSample === true ? 'guided-sample' : 'node-sdk',
      authorization: 'Bearer ' + apiKey.trim(), 'content-type': 'application/json' },
    body: JSON.stringify(invoice),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new AttestwireError(response.status, result, response.headers.get('retry-after'));
  if (typeof result?.xml !== 'string' || !result.xml.trimStart().startsWith('<') ||
      !['ubl', 'cii'].includes(result.syntax) || !result.profile || !result.provenance?.ruleset ||
      !Array.isArray(result.warnings) || !Array.isArray(result.information))
    throw new Error('We couldn’t confirm the generated XML. Check your usage before trying again.');
  // Gift and allowance notices can be informational, with no checkout link.
  const message = response.headers.get('X-Quota-Notice');
  return Object.assign(result, message ? { quotaNotice: { message } } : {}, notice(response));
}

export async function generatePdfWithDetails(invoice, options = {}) {
  const { apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, pdf, signal = AbortSignal.timeout(30000) } = options;
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY or explicitly use apiKey: "demo" with sample data.');
  if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice))
    throw new TypeError('Expected an invoice object.');
  if (invoice.profile !== undefined && invoice.profile !== 'facturx-en16931')
    throw new TypeError('Set profile to "facturx-en16931" or omit it to create a PDF. No request was sent.');
  const response = await fetch('https://api.attestwire.com/v1/generate?format=pdf', {
    method: 'POST', redirect: 'error', credentials: 'omit', signal,
    headers: { ...operationHeaders(options, 'node-pdf'), 'x-attestwire-client': options.guidedSample === true ? 'guided-sample' : 'node-sdk', authorization: 'Bearer ' + apiKey.trim(), 'content-type': 'application/json' },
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
async function check(body, contentType, options = {}, link) {
  const { apiKey = globalThis.process?.env?.ATTESTWIRE_API_KEY, signal = AbortSignal.timeout(30000) } = options;
  if (!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY on your server.');
  const mode = options.mode;
  if (mode !== undefined && (!['strict','kosit'].includes(mode) || contentType !== 'application/xml'))
    throw new TypeError('Choose strict or kosit for XML documents only.');
  const shared = {};
  if (!options.guidedSample && approved('ATTESTWIRE_SHARE_MANAGED_VERSION')) {
    try {
      const {readFileSync}=await import('node:fs');
      const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
      if (/^\d+\.\d+\.\d+$/.test(version)) shared['x-attestwire-share-package']='@attestwire/en16931@'+version;
    } catch { /* Bundled clients may not include package metadata. */ }
  }
  const response = await fetch('https://api.attestwire.com/v1/validate' + (mode ? '?mode=' + mode : ''), {
    method: 'POST', redirect: 'error', credentials: 'omit', signal, body,
    headers: { ...shared, ...link?.headers, ...operationHeaders(options, 'node-validate'), authorization: 'Bearer ' + apiKey.trim(), 'content-type': contentType, 'x-attestwire-client': options.guidedSample === true ? 'guided-sample' : 'node-sdk' },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new AttestwireError(response.status, result, response.headers.get('retry-after'));
  if (mode && !result?.verdicts) throw new Error('The server did not return the requested verdicts.');
  if (typeof result?.valid !== 'boolean' || !result.provenance?.ruleset ||
      !['errors', 'warnings', 'information'].every(k => Array.isArray(result[k])))
    throw new Error('Malformed Attestwire validation response.');
  if(link)link.receive(response.headers);
  return Object.assign(result, notice(response));
}

export async function validateInput(invoice, options) {
  if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice) || ArrayBuffer.isView(invoice))
    throw new TypeError('Expected an invoice object.');
  return check(JSON.stringify(invoice), 'application/json', { integration: mappedSource(invoice), ...options });
}

export async function validate(document, options) {
  if (typeof document !== 'string' && !(document instanceof Uint8Array))
    throw new TypeError('Expected XML text or XML/PDF bytes.');
  const pdf = typeof document !== 'string' && document.length >= 5 &&
    document[0] === 37 && document[1] === 80 && document[2] === 68 && document[3] === 70 && document[4] === 45;
  return check(document, pdf ? 'application/pdf' : 'application/xml', options);
}

const channels = ['stripe','shopware','embedded','erpnext','odoo','invoiceshelf','dolibarr','woocommerce','shopify','vies','n8n','pdf-lib', 'e-invoice-eu', 'existing-pdf', 'batch', 'compare', 'france', 'node-pdf', 'node-validate', 'verify'];
function operationHeaders(options, fallback) {
  if(options.gift && (options.prepaid||options.evaluation))throw Error('Select only one credit source.');
  if (options.evaluation && (options.prepaid || !['node-pdf','existing-pdf','pdf-lib','verify'].includes(fallback)))
    throw new Error('Evaluation requires PDF generation, layout or verification without prepaid credits.');
  return {
    'x-attestwire-integration': channels.includes(options.integration) ? options.integration : fallback,
    ...(options.evaluation === true ? {'attestwire-evaluation':'use'} : {}),
    ...(options.gift===true ? {'attestwire-credits':'gift'} : {}),
    ...(options.prepaid === true ? { 'attestwire-credits': 'use' } : {}),
  };
}

// Explicit account lookup only. Never starts a purchase or sends a code.
export async function productionOptions({apiKey=globalThis.process?.env?.ATTESTWIRE_API_KEY,signal=AbortSignal.timeout(15000)}={}) {
  if(!apiKey?.trim()) throw new Error('Set ATTESTWIRE_API_KEY on your server.');
  const response=await fetch('https://api.attestwire.com/v1/incentives',{method:'POST',redirect:'error',credentials:'omit',signal,
    headers:{authorization:'Bearer '+apiKey.trim(),'content-type':'application/json','x-attestwire-client':'node-sdk'},
    body:JSON.stringify({action:'view'})});
  if(!response.ok) throw new AttestwireError(response.status,await response.json().catch(()=>null),response.headers.get('retry-after'));
  const {choices,mini,trial,evaluation,checklist,gift,growth}=await response.json();
  return {choices,mini,trial,evaluation,checklist,gift,growth};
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
  if(path==='verify' && options.shareReceipt===true)headers['attestwire-receipt']='share';
  if (type) headers['content-type'] = type;
  if (path !== 'recipient' && path !== 'vat/recovery') {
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
  const local = await import('../dist/index.js');
  return local.checkFrenchInvoice(invoice, billingContext);
}

/** Keep id in your job store. Poll by passing only id. */
export async function recoverVat(job,options={}) {
  if (!job || typeof job.id!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(job.id))
    throw new TypeError('Use crypto.randomUUID() for each job.');
  if ('vat_number' in job && (typeof job.vat_number!=='string'||!job.vat_number.trim()))throw new TypeError('Supply vat_number with its country prefix.');
  const body=JSON.stringify({id:job.id,vat_number:job.vat_number});
  const res=await operation('vat/recovery',body,'application/json',options,'vies');
  return res.json();
}

// The session matches exports locally. No identifiers are added to the
// request. Tokens stay inside this closure and expire at the server.
export function createManagedSession(options={}){
  const settings={...options,apiKey:options.apiKey??globalThis.process?.env?.ATTESTWIRE_API_KEY};
  let history,busy=false;
  const links=new Map();
  function clear(){
    if(busy)throw Error('Wait for the current check to finish before clearing this session.');
    history?.clear();
    links.clear();
  }
  async function validateExport(xml){
    if(busy)throw Error('Wait for the current check before sending the next export. No request was sent.');
    if(typeof xml!=='string' && !(xml instanceof Uint8Array))throw TypeError('Use XML text or XML bytes.');
    busy=true;
    try{
      const body=typeof xml==='string'?xml:new Uint8Array(xml);
      const enabled=approved('ATTESTWIRE_RECHECK_LINKS') && !settings.guidedSample && settings.apiKey?.trim()!=='demo';
      if(!enabled){
        links.clear();
        history?.clear();
        return {...await check(body,'application/xml',settings),recheck:null};
      }
      if(!history)history=(await import('../dist/index.js')).createInvoiceTracker();
      const tracked=history.track(body);
      const state=tracked.tracked?history.status(body):null;

      const slot=state?.slot;
      const previous=links.get(slot);
      links.delete(slot);
      let outcome=null;
      const link=state?{
        headers:{'attestwire-session':'owner-approved-v1','attestwire-recheck':previous??'start',
          ...(settings.automation===true?{'attestwire-automation':'yes'}:{})},
        receive(headers){
          const token=headers.get('attestwire-recheck');
          if(token && /^[a-f0-9-]{36}$/.test(token)){
            links.set(slot,token);
            outcome=headers.get('attestwire-recheck-status');
          }
        }
      }:null;
      const result=await check(body,'application/xml',settings,link);
      return {...result,recheck:outcome};
    }finally{busy=false;}
  }
  return {check:validateExport,clear};
}
