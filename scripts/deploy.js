const hre=require("hardhat"),fs=require("fs"),path=require("path");
const {ethers}=hre;
async function main(){
  const network=await ethers.provider.getNetwork();
  const isLocal=network.chainId===31337n;
  if (!isLocal && network.chainId!==11155111n) throw new Error("Deploy only locally or Sepolia.");
  const signers=await ethers.getSigners();
  if(!signers.length)throw new Error("Configure test-only DEPLOYER_PRIVATE_KEY in .env");
  const [admin,client,provider,arbiter]=signers;
  const token=await ethers.deployContract("PaymentToken"), r=await ethers.deployContract("UserRegistry");
  await token.waitForDeployment();await r.waitForDeployment();
  const e=await ethers.deployContract("Escrow",[token.target,r.target]);await e.waitForDeployment();
  const arb=process.env.ARBITER_ADDRESS || (isLocal?arbiter.address:admin.address);
  await (await r.grantRole(ethers.id("ARBITER_ROLE"),arb)).wait();
  await (await r.grantRole(ethers.id("RECORDER_ROLE"),e.target)).wait();
  const clientAddress=process.env.CLIENT_ADDRESS || (isLocal?client.address:null);
  const providerAddress=process.env.PROVIDER_ADDRESS || (isLocal?provider.address:null);
  if(clientAddress) await (await token.mint(clientAddress,ethers.parseEther("1000"))).wait();
  const record={chainId:Number(network.chainId),token:token.target,registry:r.target,escrow:e.target,
    deploymentBlock:(await e.deploymentTransaction().wait()).blockNumber,
    transactions:{token:token.deploymentTransaction().hash,registry:r.deploymentTransaction().hash,escrow:e.deploymentTransaction().hash},
    accounts:{admin:admin.address,client:clientAddress,provider:providerAddress,arbiter:arb},
    verified:false};
  console.log(JSON.stringify(record,null,2));
  fs.mkdirSync("frontend",{recursive:true});fs.mkdirSync("results",{recursive:true});
  // Persist public addresses before attempting verification, so verification failures do not lose deployment data.
  const table=fs.existsSync("frontend/deployments.json")?JSON.parse(fs.readFileSync("frontend/deployments.json","utf8")):{};
  const save=()=>{table[record.chainId]=record;fs.writeFileSync("frontend/deployments.json",JSON.stringify(table,null,2));fs.writeFileSync("results/deployment-"+(isLocal?"local":"sepolia")+".json",JSON.stringify(record,null,2));};
  save();
  const abi={};for(const name of ["PaymentToken","UserRegistry","Escrow"])abi[name]=(await hre.artifacts.readArtifact(name)).abi;
  fs.writeFileSync("frontend/abis.json",JSON.stringify(abi,null,2));
  if(!isLocal && process.env.ETHERSCAN_API_KEY){
    record.verification={};
    for (const [name,args,address] of [["PaymentToken",[],token.target],["UserRegistry",[],r.target],["Escrow",[token.target,r.target],e.target]]) {
      try {await hre.run("verify:verify",{address,constructorArguments:args,contract:"contracts/"+name+".sol:"+name});record.verification[name]="verified";}
      catch(err){record.verification[name]=String(err.message).slice(0,200);console.error("Verification:",name,err.message);}
    }
    record.verified=Object.values(record.verification).every(x=>x==="verified");
    record.explorer={token:"https://sepolia.etherscan.io/address/"+token.target+"#code",registry:"https://sepolia.etherscan.io/address/"+r.target+"#code",escrow:"https://sepolia.etherscan.io/address/"+e.target+"#code"};
    save();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
