<?php
if (empty($argv[1]) || !getenv('ATTESTWIRE_API_KEY')) exit(2);
$body=file_get_contents($argv[1]); if ($body===false) exit(2);
$c=curl_init('https://api.attestwire.com/v1/validate');
curl_setopt_array($c,[CURLOPT_POSTFIELDS=>$body,CURLOPT_HTTPHEADER=>['Content-Type: application/xml','X-Attestwire-Integration: php','Authorization: Bearer '.getenv('ATTESTWIRE_API_KEY')],CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>30]);
$response=curl_exec($c);if(curl_getinfo($c,CURLINFO_HTTP_CODE)!==200)exit(2);
$result=json_decode($response,true,512,JSON_THROW_ON_ERROR);
echo json_encode([$result['valid'],array_column($result['errors'],'rule')]).PHP_EOL;
exit($result['valid']?0:1);
