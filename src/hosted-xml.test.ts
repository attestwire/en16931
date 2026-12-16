import { afterEach, expect, test, vi } from 'vitest';
import { generateXmlWithDetails, generatePdfWithDetails, AttestwireError } from '../hosted/index.js';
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
