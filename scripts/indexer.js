// Local, read-only event indexer. No wallet or private keys.
const http=require("http"),fs=require("fs");
const {ethers}=require("ethers");
const deployment=require("../frontend/deployments.json");
const abi=require("../frontend/abis.json");
const chainId=Number(process.env.INDEXER_CHAIN_ID||31337);
const d=deployment[chainId];if(!d)throw Error("Deploy contracts first");
const rpc=process.env.INDEXER_RPC_URL||"http://127.0.0.1:8545";
const provider=new ethers.JsonRpcProvider(rpc);
const iface=new ethers.Interface(abi.Escrow);
let cursor=d.deploymentBlock, records=[], busy=false, err=null;
const names=["DealCreated","Delivered","Disputed","Settled","DisputeResolved","Withdrawn","MetaDelivery","Paused","Unpaused"];
const topics=names.map(n=>iface.getEvent(n).topicHash);
async function update(){
 if(busy)return;busy=true;
 try{
  if(Number((await provider.getNetwork()).chainId)!==chainId)throw Error("RPC chain mismatch");
  const latest=await provider.getBlockNumber();
  if(latest<cursor-1){cursor=d.deploymentBlock;records=[];}
  const restart=Math.max(d.deploymentBlock,cursor-12); // replace last 12 blocks to tolerate short reorganizations
  records=records.filter(r=>r.block<restart);
  for(let from=restart;from<=latest;from+=1000){
   const logs=await provider.getLogs({address:d.escrow,fromBlock:from,toBlock:Math.min(latest,from+999),topics:[topics]});
   for(const l of logs){const parsed=iface.parseLog(l);records.push({event:parsed.name,block:l.blockNumber,tx:l.transactionHash,index:l.index,args:parsed.args.toArray().map(String)});}
  }
  cursor=latest+1;err=null;
 }catch(e){err=e.message;}finally{busy=false;}
}
setInterval(update,3000);update();
http.createServer(async(req,res)=>{
  res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("Content-Type","application/json");
  const u=new URL(req.url,"http://127.0.0.1");if(u.pathname!=="/events"){res.writeHead(404);res.end("{}");return;}
  if(Number(u.searchParams.get("chainId")||chainId)!==chainId||String(u.searchParams.get("escrow")||d.escrow).toLowerCase()!==d.escrow.toLowerCase()){res.writeHead(400);res.end("{}");return;}
  const start=Math.max(0,Number(u.searchParams.get("start")||0)); const limit=Math.min(100,Math.max(1,Number(u.searchParams.get("limit")||30)));
  res.end(JSON.stringify({chainId,escrow:d.escrow,nextBlock:cursor,total:records.length,error:err,events:[...records].reverse().slice(start,start+limit)}));
}).listen(8787,"127.0.0.1",()=>console.log("Indexer listening at http://127.0.0.1:8787/events"));
