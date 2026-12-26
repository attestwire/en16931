import { afterEach, test, expect, vi } from 'vitest';
import { assess, upgrade } from '../hosted/upgrade.js';
import { validate, validateInput, AttestwireError } from '../hosted/index.js';
const feed = { schema: 1, engine: '@attestwire/en16931', current: '1.1.0', coverage_from: '0.9.0',
  notices: [{ id: 'example', summary: 'test', from: '0.9.0', fixed: '0.10.0' }] };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
test('advisories handle numeric versions and exclusive fixed boundaries', () => {
  expect(assess(feed, '0.9.9').notices).toHaveLength(1);
  expect(assess(feed, '0.10.0').notices).toHaveLength(0);
  expect(assess(feed, '0.8.0').covered).toBe(false);
  expect(assess(feed, '1.2.0').covered).toBe(false);
  expect(() => assess(feed, 'latest')).toThrow();
  expect(() => assess({}, '1.0.0')).toThrow();
});
test('an explicit update check sends no credentials, filenames or version', async () => {
  const request = vi.fn(async () => Response.json(feed));
  vi.stubGlobal('fetch', request);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await upgrade(['--check-updates', '0.9.0'], '1.0.0')).toBe(1);
  expect(await upgrade(['--check-updates'], '1.0.0')).toBe(0);
  expect(await upgrade(['--check-updates', 'invoice.xml'], '1.0.0')).toBe(2);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledWith('https://api.attestwire.com/v1/accuracy',
    { credentials: 'omit', redirect: 'error', signal: expect.anything() });
});
test('managed validation returns invalid verdicts and posts each input once', async () => {
  const result = { valid: false, errors: [{ rule: 'BR-01' }], warnings: [], information: [], provenance: { ruleset: 'one' } };
  const request = vi.fn(async () => Response.json(result));
  vi.stubGlobal('fetch', request);
  const options = { apiKey: 'example' };
  expect(await validateInput({} as never, options)).toEqual(result);
  await validate('<Invoice/>', options);
  await validate(new TextEncoder().encode('%PDF-1.4'), options);
  for (const [i, type] of ['application/json', 'application/xml', 'application/pdf'].entries())
    expect(request).toHaveBeenNthCalledWith(i + 1, 'https://api.attestwire.com/v1/validate', expect.objectContaining({
      method: 'POST', redirect: 'error', headers: expect.objectContaining({ 'content-type': type, authorization: 'Bearer example' }) }));
  await expect(validate('x', { apiKey: '' })).rejects.toThrow();
  request.mockResolvedValueOnce(Response.json({message:'wait'}, { status:429 }));
  await expect(validate('x', options)).rejects.toBeInstanceOf(AttestwireError);
  request.mockResolvedValueOnce(Response.json({}));
  await expect(validate('x', options)).rejects.toThrow(/Malformed/);
  expect(request).toHaveBeenCalledTimes(5);
});
test('owner-approved version headers are independent, never sent from CI or with an override',async()=>{
  const request=vi.fn(async (..._args:unknown[])=>Response.json({ ...feed, valid:true,errors:[],warnings:[],information:[],provenance:{ruleset:'test'}}));
  vi.stubGlobal('fetch',request);
  vi.spyOn(console,'log').mockImplementation(()=>{});
  try {
    vi.stubEnv('NODE_ENV','production');vi.stubEnv('CI','');vi.stubEnv('DO_NOT_TRACK','');
    vi.stubEnv('ATTESTWIRE_SHARE_ACCURACY_VERSION','owner-approved-v1');
    vi.stubEnv('ATTESTWIRE_SHARE_MANAGED_VERSION','');
    await upgrade(['--check-updates'],'1.1.0');
    await upgrade(['--check-updates','0.14.1'],'1.1.0');
    await validate('xml',{apiKey:'fake'});
    vi.stubEnv('ATTESTWIRE_SHARE_MANAGED_VERSION','owner-approved-v1');
    await validate('xml',{apiKey:'fake'});
    vi.stubEnv('CI','true');
    await validate('xml',{apiKey:'fake'});
    vi.stubEnv('CI','');vi.stubEnv('DO_NOT_TRACK','1');
    await upgrade(['--check-updates'],'1.1.0');
    const labels=request.mock.calls.map(([,init])=>new Headers((init as RequestInit).headers).get('x-attestwire-share-package'));
    expect(labels).toEqual(['@attestwire/en16931@1.1.0',null,null,expect.stringMatching(/^@attestwire\/en16931@\d+\.\d+\.\d+$/),null,null]);
  } finally {vi.unstubAllEnvs();}
});
