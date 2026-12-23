import { afterEach, expect, test, vi } from 'vitest';
import { getUsage, processBatch, generateXmlWithDetails, generatePdfWithDetails, AttestwireError } from '../hosted/index.js';
import { clean } from './testkit.js';

const envelope = {
  xml: '<ubl:Invoice/>', profile: clean.profile, syntax: 'ubl', warnings: [], information: [],
  provenance: { ruleset: 'test', engine: 'test', engine_version: '1', profile: clean.profile },
};
const apiKey = 'fixture';
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

test('one managed generation returns XML, ruleset and quota notice without a separate check', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json(envelope, {
    headers: { 'X-Quota-Notice': 'Example', 'X-Quota-Upgrade': 'https://attestwire.com/pricing' },
  }));
  vi.stubGlobal('fetch', request);
  vi.stubEnv('ATTESTWIRE_API_KEY', ' fixture ');
  const signal = new AbortController().signal;
  expect(await generateXmlWithDetails(clean, { signal })).toEqual({
    ...envelope, quotaNotice: { message: 'Example', upgradeUrl: 'https://attestwire.com/pricing' },
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('https://api.attestwire.com/v1/generate', {
    method: 'POST', redirect: 'error', credentials: 'omit', signal, body: JSON.stringify(clean),
    headers: { authorization: 'Bearer fixture', 'content-type': 'application/json',
      'x-attestwire-integration': 'node-xml', 'x-attestwire-client': 'node-sdk' },
  });
});

test('ERPNext mapping is explicit and a gift notice needs no upgrade link', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json(envelope, { headers: { 'X-Quota-Notice': 'Gift used' } }));
  vi.stubGlobal('fetch', request);
  const result = await generateXmlWithDetails(clean, { apiKey, checkMapping: 'erpnext', gift: true });
  expect(result.quotaNotice).toEqual({ message: 'Gift used' });
  expect(request).toHaveBeenCalledWith('https://api.attestwire.com/v1/generate?check_mapping=erpnext',
    expect.objectContaining({ headers: expect.objectContaining({
      'attestwire-credits': 'gift', 'x-attestwire-integration': 'erpnext',
    }) }));
});

test('automatic profile, CII note, advisory findings and explicit prepaid choice survive generation', async () => {
  const cii = { ...envelope, syntax: 'cii', profile: 'facturx-en16931', note: 'XML only',
    xml: '<rsm:CrossIndustryInvoice/>', information: [{rule:'example'}],
    profile_choice: { requested:'auto', profile:'facturx-en16931', rule:'france', reason:'Example' } };
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json(cii));
  vi.stubGlobal('fetch', request);
  expect(await generateXmlWithDetails({ ...clean, profile: 'auto' }, { apiKey, prepaid: true })).toEqual(cii);
  expect(request).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    headers: expect.objectContaining({ 'attestwire-credits': 'use' }),
  }));
});

test('unsupported choices fail before sending data', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  await expect(generateXmlWithDetails(clean, { apiKey: ' ' })).rejects.toThrow();
  await expect(generateXmlWithDetails([] as never, { apiKey })).rejects.toThrow();
  await expect(generateXmlWithDetails(clean, { apiKey, checkMapping: 'unknown' as never })).rejects.toThrow();
  await expect(generateXmlWithDetails(clean, { apiKey, gift: true, prepaid: true })).rejects.toThrow();
  await expect(generateXmlWithDetails(clean, { apiKey, evaluation: true } as never)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test.each([400, 422, 429, 503])('HTTP %i returns API details without retry', async status => {
  const details = { errors: [{ rule: 'BR-CO-16' }] };
  const request = vi.fn(async () => Response.json(details, { status, headers: { 'retry-after': '10' } }));
  vi.stubGlobal('fetch', request);
  const error = await generateXmlWithDetails(clean, { apiKey }).catch(e => e);
  expect(error).toBeInstanceOf(AttestwireError);
  expect(error).toMatchObject({ status, retryAfter: '10', details });
  expect(request).toHaveBeenCalledTimes(1);
});

test('malformed success and network failure cannot trigger another charge', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ ...envelope, xml: '' }))
    .mockRejectedValueOnce(new Error('timeout'));
  vi.stubGlobal('fetch', request);
  await expect(generateXmlWithDetails(clean, { apiKey })).rejects.toThrow(/usage/);
  await expect(generateXmlWithDetails(clean, { apiKey })).rejects.toThrow(/timeout/);
  expect(request).toHaveBeenCalledTimes(2);
});

test('a UBL invoice gets the PDF profile correction before any upload', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  await expect(generatePdfWithDetails(clean, { apiKey })).rejects.toThrow(/facturx-en16931.*No request was sent/);
  expect(request).not.toHaveBeenCalled();
});

test('usage reads the allowance once without a document, billing action or redirect', async () => {
  const usage = { tier: 'free', period: '2026-12', limit: 100, remaining: 0, used: 100,
    resets_at: '2027-01-01T00:00:00Z', past_due: false, validation: { validation_remaining: 2 } };
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json(usage));
  vi.stubGlobal('fetch', request);
  await expect(getUsage({ apiKey: ' ' })).rejects.toThrow('No request was sent');
  vi.stubEnv('ATTESTWIRE_API_KEY', apiKey);
  expect(await getUsage()).toEqual(usage);
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0]!;
  expect(url).toBe('https://api.attestwire.com/v1/usage');
  expect(init).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store',
    headers: { authorization: 'Bearer ' + apiKey } });
  expect(init.body).toBeUndefined();
});

test('a suggested checkout stays advisory, even on error', async () => {
  const next_step = { method: 'POST', path: '/v1/billing/checkout', auth: 'bearer', human_confirm_required: true };
  const request = vi.fn(async () => Response.json({ next_step }, { status: 409 }));
  vi.stubGlobal('fetch', request);
  await expect(getUsage({ apiKey })).rejects.toMatchObject({ status: 409, nextStep: next_step });
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(Response.json({}));
  await expect(getUsage({ apiKey })).rejects.toThrow('Could not confirm');
});

test('401 guidance survives without replay and a corrected key can be checked before resubmitting', async () => {
  const details = { error: 'invalid_api_key', message: 'Check ATTESTWIRE_API_KEY.',
    next_step: { method: 'GET', path: '/v1/usage', auth: 'bearer' } };
  const usage = { tier: 'free', limit: 100, remaining: 100, used: 0,
    resets_at: '2027-01-01T00:00:00Z', past_due: false };
  const request = vi.fn().mockResolvedValueOnce(Response.json(details, { status: 401 }))
    .mockResolvedValueOnce(Response.json(usage)).mockResolvedValueOnce(Response.json(envelope));
  vi.stubGlobal('fetch', request);
  vi.stubEnv('ATTESTWIRE_API_KEY', 'old-fixture-key');
  const error = await generateXmlWithDetails(clean).catch(e => e);
  expect(error).toBeInstanceOf(AttestwireError);
  expect(error).toMatchObject({ status: 401, message: details.message, nextStep: details.next_step });
  expect(JSON.stringify(error)).not.toContain('old-fixture-key');
  expect(request).toHaveBeenCalledTimes(1);
  vi.stubEnv('ATTESTWIRE_API_KEY', ' new-fixture-key ');
  expect(await getUsage()).toEqual(usage);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]![1].body).toBeUndefined();
  expect(await generateXmlWithDetails(clean)).toEqual(envelope);
  expect(request.mock.calls.map(([url, init]) => [url, init.method, init.headers.authorization,
    init.headers['x-attestwire-client']])).toEqual([
    ['https://api.attestwire.com/v1/generate', 'POST', 'Bearer old-fixture-key', 'node-sdk'],
    ['https://api.attestwire.com/v1/usage', 'GET', 'Bearer new-fixture-key', 'node-sdk'],
    ['https://api.attestwire.com/v1/generate', 'POST', 'Bearer new-fixture-key', 'node-sdk'],
  ]);
});

test('an invalid key stops a batch before the next invoice is sent', async () => {
  const request = vi.fn(async () => Response.json({ error: 'invalid_api_key' }, { status: 401 }));
  vi.stubGlobal('fetch', request);
  const job = { operation: 'generate' as const, invoice: { ...clean, profile: 'facturx-en16931' } };
  const batch = processBatch([job, job], { apiKey });
  await expect(batch.next()).rejects.toMatchObject({ status: 401 });
  expect((await batch.next()).done).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
});
