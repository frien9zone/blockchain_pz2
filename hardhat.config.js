require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("@nomicfoundation/hardhat-verify");
require("solidity-coverage");
require("hardhat-gas-reporter");
require("dotenv").config();
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
// Pin the compiler locally; no download of an unrelated version.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD).setAction(async ({solcVersion},_,runSuper)=>{
  if(solcVersion==="0.8.28") return {compilerPath:require.resolve("solc/soljson.js"),isSolcJs:true,version:solcVersion,longVersion:require("solc").version()};
  return runSuper();
});
const networks={hardhat:{chainId:31337},localhost:{url:"http://127.0.0.1:8545",chainId:31337}};
if(process.env.SEPOLIA_RPC_URL) networks.sepolia={url:process.env.SEPOLIA_RPC_URL,chainId:11155111,accounts:process.env.DEPLOYER_PRIVATE_KEY?[process.env.DEPLOYER_PRIVATE_KEY]:[]};
module.exports={solidity:{version:"0.8.28",settings:{optimizer:{enabled:true,runs:200}}},networks,etherscan:{apiKey:process.env.ETHERSCAN_API_KEY||""},gasReporter:{enabled:process.env.REPORT_GAS==="true",noColors:true,outputFile:"results/gas-report.txt",showTimeSpent:true},mocha:{timeout:60000}};
