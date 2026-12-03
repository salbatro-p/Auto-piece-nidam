import {createServer, request as requestHttps, Agent} from 'node:https';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseEnv} from 'node:util';
import {isIP} from 'node:net';

const [directory,address,portText='4288']=process.argv.slice(2);
const privateAddress = value => {
  if(isIP(value)!==4)return false;
  const [a,b]=value.split('.').map(Number);
  return a===10 || a===172&&b>=16&&b<=31 || a===192&&b===168;
};
if(!directory||!privateAddress(address)||!/^\d{4,5}$/.test(portText)||Number(portText)>65535)
  throw Error('Use company-lan PRIVATE_COMPANY_DIRECTORY PRIVATE_IPV4 PORT');
const root=resolve(directory);
const settings=parseEnv(await readFile(join(root,'application.env'),'utf8'));
const upstream=new URL(settings.APP_ORIGINS);
if(upstream.protocol!=='https:'||upstream.hostname!=='127.0.0.1'||settings.DEMO_MODE!=='false')
  throw Error('A prepared private company is required');
const port=Number(portText);
const hosts=new Set([address+':'+port,'127.0.0.1:'+port,'10.0.2.2:'+port]);
const agent=new Agent({keepAlive:true,maxSockets:32,ca:await readFile(join(root,'localhost.crt'))});
const tls={key:await readFile(join(root,'gateway.key')),
  cert:(await readFile(join(root,'gateway.crt'),'utf8'))+'\n'+await readFile(join(root,'android-ca.crt'),'utf8'),
  minVersion:'TLSv1.2'};
const handle=(request,response)=>{
  const host=request.headers.host;
  const peer=request.socket.remoteAddress;
  const origin=request.headers.origin;
  const readOnly=['GET','HEAD'].includes(request.method);
  if(!hosts.has(host)||(!privateAddress(peer)&&peer!=='127.0.0.1')||
      (origin&&origin!=='https://'+host)||(!readOnly&&!origin)){
    response.writeHead(403,{'Content-Type':'application/json','Cache-Control':'no-store'});
    response.end(JSON.stringify({code:'FORBIDDEN'}));
    return;
  }
  const headers={...request.headers,host:upstream.host};
  for(const name of ['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','connection','proxy-authorization'])
    delete headers[name];
  if(origin)headers.origin=upstream.origin;
  const forwarded=requestHttps({hostname:upstream.hostname,port:upstream.port,path:request.url,
    method:request.method,headers,agent},result=>{
      response.writeHead(result.statusCode??502,result.headers);
      result.pipe(response);
    });
  forwarded.on('error',()=>{
    if(!response.headersSent)response.writeHead(502,{'Content-Type':'application/json','Cache-Control':'no-store'});
    response.end(JSON.stringify({code:'DATABASE_UNAVAILABLE'}));
  });
  request.on('aborted',()=>forwarded.destroy());
  request.pipe(forwarded);
};
const servers=[address,'127.0.0.1'].map(host=>createServer(tls,handle));
try{
  for(let index=0;index<servers.length;index++)await new Promise((ok,fail)=>{
    servers[index].once('error',fail);
    servers[index].listen(port,index===0?address:'127.0.0.1',ok);
  });
}catch(error){for(const server of servers)server.close();throw error}
console.log('Private Business gateway ready at https://'+address+':'+port);
const stop=()=>{for(const server of servers)server.close();agent.destroy();};
process.on('SIGTERM',stop);
process.on('SIGINT',stop);
