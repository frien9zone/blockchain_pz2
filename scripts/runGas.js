const {spawnSync}=require("child_process");
const p=spawnSync(process.execPath,[require.resolve("hardhat/internal/cli/cli"),"test"],{stdio:"inherit",env:{...process.env,REPORT_GAS:"true"}});
process.exitCode=p.status??1;
