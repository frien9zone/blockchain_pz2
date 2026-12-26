const {ethers}=require("hardhat");
const fs=require("fs");
async function main(){
  const [admin,client,provider,arbiter,relayer]=await ethers.getSigners();
  const t=await ethers.deployContract("PaymentToken"),r=await ethers.deployContract("UserRegistry"),e=await ethers.deployContract("Escrow",[t.target,r.target]);
  await r.grantRole(ethers.id("ARBITER_ROLE"),arbiter.address);await r.grantRole(ethers.id("RECORDER_ROLE"),e.target);
  await r.connect(client).register(1);await r.connect(provider).register(2);
  const amount=ethers.parseEther("100");await t.mint(client.address,amount);await t.connect(client).approve(e.target,amount);
  const deadline=(await ethers.provider.getBlock("latest")).timestamp+3600;
  const log=[];
  async function step(label,tx){const receipt=await (await tx).wait();log.push({label,tx:receipt.hash,gas:Number(receipt.gasUsed),status:receipt.status});}
  await step("Customer funds deal",e.connect(client).createDeal(provider.address,amount,deadline));
  const nonce=await e.signatureNonces(provider.address);
  const sig=await provider.signTypedData({name:"FreightEscrow",version:"1",chainId:31337,verifyingContract:e.target},{Deliver:[{name:"dealId",type:"uint256"},{name:"nonce",type:"uint256"},{name:"validUntil",type:"uint256"}]},{dealId:1,nonce,validUntil:deadline});
  await step("Relayer submits provider EIP-712 signature",e.connect(relayer).deliverBySig(1,deadline,sig));
  await step("Customer approves",e.connect(client).approve(1));
  await step("Provider withdraws",e.connect(provider).withdraw());
  const out={contract:e.target,customer:client.address,provider:provider.address,relayer:relayer.address,steps:log,providerBalance:ethers.formatEther(await t.balanceOf(provider.address)),contractBalance:ethers.formatEther(await t.balanceOf(e.target)),locked:ethers.formatEther(await e.lockedTotal()),credit:ethers.formatEther(await e.creditTotal()),reputation:Number((await r.profiles(provider.address)).completed)};
  fs.writeFileSync("results/demo.json",JSON.stringify(out,null,2));console.log(JSON.stringify(out,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
