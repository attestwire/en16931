import os,sys,pathlib,urllib.request,json
doc=pathlib.Path(sys.argv[1]).read_bytes()
req=urllib.request.Request('https://api.attestwire.com/v1/validate',doc,{'Authorization':'Bearer '+os.environ['ATTESTWIRE_API_KEY'],'Content-Type':'application/xml','X-Attestwire-Integration':'python'})
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args): return None
with urllib.request.build_opener(NoRedirect).open(req,timeout=30) as r:
 result=json.load(r)
 print(result['valid'],[e['rule'] for e in result['errors']])
 sys.exit(0 if result['valid'] else 1)
