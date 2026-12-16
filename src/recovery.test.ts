import {test,expect,vi} from 'vitest';
import {recoverVat} from '../hosted/index.js';

test('recovery sends only the job and provider label, and never follows redirects',async()=>{
  const id='fc67d078-1000-4000-8000-eaf3cddfe845';
  const fetcher=vi.fn(async (_url:string,_init:RequestInit)=>Response.json({id,status:'queued',retry_after:30,charged:false},{status:202}));
  vi.stubGlobal('fetch',fetcher);
  try{
    const options={apiKey:'fixture',integration:'shopify' as const};
    await expect(recoverVat({id:'bad'},options)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    await recoverVat({id,vat_number:'BE0000000000'},options);
    await recoverVat({id},options);
    const [url,send]=fetcher.mock.calls[0];
    expect(url).toBe('https://api.attestwire.com/v1/vat/recovery');
    expect(send.redirect).toBe('error');
    expect(new Headers(send.headers).get('x-attestwire-integration')).toBe('shopify');
    expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toEqual({id});
  }finally{vi.unstubAllGlobals();}
});
