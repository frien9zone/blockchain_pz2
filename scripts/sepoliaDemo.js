/** Optional public-testnet demonstration. Uses dedicated test-only accounts, never mainnet.
 * Provide a local JSON file (SEPOLIA_WALLETS_FILE) with deployer/client/provider objects
 * containing an address and privateKey. Do NOT commit this file.
 */
const fs=require("fs"),path=require("path"),{JsonRpcProvider, Wallet,Contract,Interface,parseEther,formatEther,toQuantity}=require("ethers");
require("dotenv").config();
const root=path.resolve(__dirname,".."),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const p=new JsonRpcProvider(process.env.SEPOLIA_RPC_URL,11155111,{staticNetwork:true,batchMaxCount:1});
 try{
  if(BigInt(await p.send("eth_chainId",[]))!==11155111n)throw Error("Sepolia only");
  const rec=JSON.parse(fs.readFileSync(path.join(root,"results/deployment-sepolia.json")));
  const data=JSON.parse(fs.readFileSync(process.env.SEPOLIA_WALLETS_FILE));
  const wallet={};for(const k of ["deployer","client","provider"]){wallet[k]=new Wallet(data[k].privateKey,p);if(wallet[k].address!==data[k].address)throw Error("Wallet mismatch");}
  if(wallet.deployer.address!==rec.accounts.admin||wallet.client.address!==rec.accounts.client||wallet.provider.address!==rec.accounts.provider)throw Error("Deployment account mismatch");
  const abis=JSON.parse(fs.readFileSync(path.join(root,"frontend/abis.json")));
  const t=new Contract(rec.token,abis.PaymentToken,p),r=new Contract(rec.registry,abis.UserRegistry,p),e=new Contract(rec.escrow,abis.Escrow,p);
  const I={token:new Interface(abis.PaymentToken),registry:new Interface(abis.UserRegistry),escrow:new Interface(abis.Escrow)};
  const price=BigInt(await p.send("eth_gasPrice",[]));
  const gasPrice=price*2n+10000000n;
  const nonce={};
  for(const name of ["deployer","client","provider"])nonce[name]=Number(await p.send("eth_getTransactionCount",[wallet[name].address,"pending"]));
  const result={chainId:11155111,accounts:rec.accounts,escrow:rec.escrow,transactions:[]};
  const save=()=>fs.writeFileSync(path.join(root,"results/sepolia-demo.json"),JSON.stringify(result,null,2));
  async function send(user,label,to,calldata,value=0n,gasLimit=220000n){
   const estimated=BigInt(await p.send("eth_estimateGas",[{from:wallet[user].address,to,data:calldata,value:toQuantity(value),gasPrice:toQuantity(gasPrice)}]));
   // Sepolia gas schedules may differ from the local EVM. Use the actual network estimate.
   const padded=estimated*125n/100n;
   const limit=padded>gasLimit?padded:gasLimit;
   const signed=await wallet[user].signTransaction({chainId:11155111,type:0,gasPrice,nonce:nonce[user]++,to,data:calldata,value,gasLimit:limit});
   const hash=await p.send("eth_sendRawTransaction",[signed]);
   const item={label,from:wallet[user].address,to,hash,explorer:"https://sepolia.etherscan.io/tx/"+hash};
   result.transactions.push(item);save();console.log(label+": sent "+hash);
   return item;
  }
  async function confirm(item){
   for(let i=0;i<60;i++){
    const receipt=await p.send("eth_getTransactionReceipt",[item.hash]);
    if(receipt){item.status=Number(receipt.status);item.blockNumber=Number(receipt.blockNumber);item.gasUsed=Number(receipt.gasUsed);save();if(item.status!==1)throw Error("Transaction reverted: "+item.label);console.log(item.label+": confirmed, block "+item.blockNumber);return}
    await sleep(3500);
   }
   throw Error("Receipt timeout: "+item.label);
  }
  const fund=async name=>{
   const bal=BigInt(await p.send("eth_getBalance",[wallet[name].address,"latest"]));
   if(bal<parseEther("0.001"))return send("deployer","Test ETH funding: "+name,wallet[name].address,"0x",parseEther("0.001"),21000n);
  };
  if((await e.dealCount())!==0n)throw Error("Demo expects a fresh Escrow");
  const fc=await fund("client"),fp=await fund("provider");await Promise.all([fc,fp].filter(Boolean).map(confirm));
  const c=await send("client","Client registration",rec.registry,I.registry.encodeFunctionData("register",[1]));
  const v=await send("provider","Provider registration",rec.registry,I.registry.encodeFunctionData("register",[2]));
  await Promise.all([confirm(c),confirm(v)]);
  const amt=parseEther("100");
  await confirm(await send("client","Token allowance 100 FTT",rec.token,I.token.encodeFunctionData("approve",[rec.escrow,amt])));
  const block=await p.getBlock("latest"), deadline=block.timestamp+3600;
  await confirm(await send("client","Create and fund deal 100 FTT",rec.escrow,I.escrow.encodeFunctionData("createDeal",[wallet.provider.address,amt,deadline]),0n,300000n));
  await confirm(await send("provider","Deliver freight service",rec.escrow,I.escrow.encodeFunctionData("deliver",[1])));
  await confirm(await send("client","Accept service and credit provider",rec.escrow,I.escrow.encodeFunctionData("approve",[1])));
  await confirm(await send("provider","Withdraw 100 FTT",rec.escrow,I.escrow.encodeFunctionData("withdraw",[])));
  const [customerBalance,providerBalance,locked,credits,escrowBalance,deal]=await Promise.all([t.balanceOf(wallet.client.address),t.balanceOf(wallet.provider.address),e.lockedTotal(),e.creditTotal(),t.balanceOf(rec.escrow),e.getDeal(1)]);
  result.final={customerBalance:formatEther(customerBalance),providerBalance:formatEther(providerBalance),locked:formatEther(locked),credits:formatEther(credits),escrowBalance:formatEther(escrowBalance),dealState:Number(deal.state)};
  if(providerBalance!==amt||customerBalance!==amt*9n||locked!==0n||credits!==0n||escrowBalance!==0n||Number(deal.state)!==4)throw Error("Unexpected final state");
  save();console.log(JSON.stringify(result.final));console.log("Sepolia two-account scenario PASS");
 }finally{p.destroy();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
