const {ethers}=require("hardhat");
const fs=require("fs");
async function measure(baseline,dispute=false){
  const [admin,client,provider,arbiter]=await ethers.getSigners();
  const t=await ethers.deployContract("PaymentToken");
  const r=await ethers.deployContract(baseline?"GasRegistryBaseline":"UserRegistry");
  const e=await ethers.deployContract(baseline?"GasEscrowBaseline":"Escrow",[t.target,r.target]);
  await r.grantRole(ethers.id("RECORDER_ROLE"),e.target);
  await r.grantRole(ethers.id("ARBITER_ROLE"),arbiter.address);
  await r.connect(client).register(1);await r.connect(provider).register(2);
  const amount=ethers.parseEther("100");
  await t.mint(client.address,amount);await t.connect(client).approve(e.target,amount);
  const deadline=(await ethers.provider.getBlock("latest")).timestamp+3600;
  let result={};
  result.createDeal=Number((await (await e.connect(client).createDeal(provider.address,amount,deadline)).wait()).gasUsed);
  result.deliver=Number((await (await e.connect(provider).deliver(1)).wait()).gasUsed);
  if(dispute){await e.connect(client).openDispute(1);return Number((await (await e.connect(arbiter).resolveDispute(1,true)).wait()).gasUsed);}
  result.approve=Number((await (await e.connect(client).approve(1)).wait()).gasUsed);
  result.withdraw=Number((await (await e.connect(provider).withdraw()).wait()).gasUsed);
  if(await t.balanceOf(provider.address)!==amount)throw Error("Not equivalent");
  return result;
}
async function main(){const before=await measure(true),after=await measure(false);before.resolveDispute=await measure(true,true);after.resolveDispute=await measure(false,true);
  const rows=Object.entries(before).map(([fn,b])=>({function:fn,before:b,after:after[fn],saved:b-after[fn],percent:Number(((b-after[fn])/b*100).toFixed(2))}));
  fs.writeFileSync("results/gas-comparison.json",JSON.stringify(rows,null,2));
  console.table(rows);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
