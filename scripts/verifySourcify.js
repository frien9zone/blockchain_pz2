/** Verify exact Solidity metadata/source via the public Sourcify v2 API; no API key. */
const fs=require("fs"),path=require("path"),{spawnSync}=require("child_process");
const root=path.resolve(__dirname,"..");
const recordPath=path.join(root,"results/deployment-sepolia.json");
const frontendPath=path.join(root,"frontend/deployments.json");
const base="https://sourcify.dev/server";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function request(url,body){
  const args=["-sS","--max-time","60",url];
  if(body)args.push("-H","Content-Type: application/json","--data-binary","@-");
  const res=spawnSync("curl",args,{input:body?JSON.stringify(body):undefined,encoding:"utf8",maxBuffer:10*1024*1024,timeout:65000});
  if(res.status!==0)throw Error("Sourcify transport failed");
  let j;try{j=JSON.parse(res.stdout)}catch{throw Error("Sourcify did not return JSON");}return j;
}
function build(name){
 const file="contracts/"+name+".sol";
 const dbg=JSON.parse(fs.readFileSync(path.join(root,"artifacts",file,name+".dbg.json")));
 const info=JSON.parse(fs.readFileSync(path.resolve(root,"artifacts",file,dbg.buildInfo)));
 const metadata=JSON.parse(info.output.contracts[file][name].metadata);
 // Only include the deployed contract's dependency closure, not test contracts.
 const sources=Object.fromEntries(Object.keys(metadata.sources).map(k=>[k,info.input.sources[k]]));
 return {stdJsonInput:{language:info.input.language,sources,settings:info.input.settings},compilerVersion:metadata.compiler.version,contractIdentifier:file+":"+name};
}
async function main(){
 const record=JSON.parse(fs.readFileSync(recordPath));
 if(record.chainId!==11155111)throw Error("Sepolia only");
 const output={chainId:record.chainId,verificationService:"Sourcify v2",contracts:{}};
 for(const [name,key] of [["PaymentToken","token"],["UserRegistry","registry"],["Escrow","escrow"]]){
  const address=record[key],url=base+"/v2/contract/"+record.chainId+"/"+address;
  let lookup=request(url),job=null;
  if(!lookup.match){
   const submitted=request(base+"/v2/verify/"+record.chainId+"/"+address,{...build(name),creationTransactionHash:record.transactions[key]});
   if(!submitted.verificationId)throw Error(name+": "+JSON.stringify(submitted).slice(0,400));
   console.log(name+": verification job "+submitted.verificationId);
   for(let i=0;i<30;i++){
    await sleep(3500);
    job=request(base+"/v2/verify/"+submitted.verificationId);
    if(job.isJobCompleted||job.error)break;
   }
   lookup=request(url);
  }
  if(!lookup.match)throw Error(name+" verification not confirmed: "+JSON.stringify(job||lookup).slice(0,600));
  output.contracts[name]={address,match:lookup.match,creationMatch:lookup.creationMatch,runtimeMatch:lookup.runtimeMatch,verifiedAt:lookup.verifiedAt,matchId:lookup.matchId,
   verifiedSource:"https://repo.sourcify.dev/11155111/"+address,blockExplorer:"https://sepolia.etherscan.io/address/"+address};
  console.log(name+": "+lookup.match+"; runtime "+lookup.runtimeMatch+"; creation "+lookup.creationMatch);
  fs.writeFileSync(path.join(root,"results/sepolia-verification.json"),JSON.stringify(output,null,2));
 }
 record.verified=Object.values(output.contracts).every(c=>c.match==="exact_match"||c.match==="match");
 record.verification=output.contracts;
 record.explorer=Object.fromEntries(Object.entries(output.contracts).map(([k,v])=>[k,v.blockExplorer]));
 fs.writeFileSync(recordPath,JSON.stringify(record,null,2));
 const deployments=JSON.parse(fs.readFileSync(frontendPath));deployments[record.chainId]=record;
 fs.writeFileSync(frontendPath,JSON.stringify(deployments,null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
