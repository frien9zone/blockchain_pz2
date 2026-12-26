import {BrowserProvider,Contract,Interface,ZeroHash,id,parseEther,formatEther,isAddress} from "ethers";
import deployments from "./deployments.json";
import abi from "./abis.json";
const $=id=>document.getElementById(id);
let eth,signer,account,config,token,registry,escrow,chainId,page=1,count=0,roles={},busy=false,refreshTimer,subscribed=[];
const PAGE=10;
const states=["Невідома","Депозит заблоковано","Виконано","Спір","Виплачено","Повернено"];
const stateClass=["","funded","delivered","disputed","released","refunded"];
const events=["DealCreated","Delivered","Disputed","Settled","DisputeResolved","Withdrawn","MetaDelivery","Paused","Unpaused"];
const names={DealCreated:"Створено угоду",Delivered:"Послугу виконано",Disputed:"Відкрито спір",Settled:"Зараховано виплату",DisputeResolved:"Спір вирішено",Withdrawn:"Кошти отримано",MetaDelivery:"Доставка за підписом",Paused:"Призупинено",Unpaused:"Відновлено"};
const errors={InvalidProvider:"Виконавець не зареєстрований або це ваша адреса.",Unauthorized:"Ваша роль не дозволяє цю дію.",InvalidAmount:"Сума має бути більшою за нуль.",InvalidDeadline:"Дедлайн має бути в майбутньому.",UnknownDeal:"Угоду не знайдено.",BadState:"Дія недоступна на цьому етапі.",DeadlinePassed:"Дедлайн уже минув.",TooEarly:"Ще не настав час для цієї дії.",NoCredit:"Немає доступної виплати.",AlreadyRegistered:"Ви вже зареєстровані.",InvalidKind:"Неправильна роль.",EnforcedPause:"Операції тимчасово призупинені.",ExpectedPause:"Контракт не призупинено.",AccessControlUnauthorizedAccount:"Потрібні права адміністратора.",ERC20InsufficientBalance:"Недостатньо FTT.",ERC20InsufficientAllowance:"Недостатній дозвіл на переказ FTT.",SignatureExpired:"Строк дії підпису минув.",BadSignature:"Підпис недійсний або вже використаний.",InvalidPage:"Неправильна сторінка.",InvalidAddress:"Неправильна адреса.",NotProvider:"Обліковий запис не є виконавцем."};
const allIfaces=Object.values(abi).map(x=>new Interface(x));
const fmt=x=>Number(formatEther(x)).toLocaleString("uk-UA",{maximumFractionDigits:6});
const short=x=>x?x.slice(0,8)+"…"+x.slice(-5):"—";
const same=(a,b)=>a?.toLowerCase()===b?.toLowerCase();
function status(msg,type=""){const el=$("status");el.className="status "+type;el.textContent=msg;}
function explain(e){
 if(e?.code==="ACTION_REJECTED"||e?.code===4001||e?.info?.error?.code===4001)return "Ви відхилили транзакцію в гаманці.";
 const candidates=[e?.data,e?.error?.data,e?.info?.error?.data,e?.info?.error?.data?.data,e?.error?.data?.data];
 for(const d of candidates){if(typeof d!=="string")continue;for(const iface of allIfaces){try{const p=iface.parseError(d);if(p&&errors[p.name])return errors[p.name];}catch{}}}
 for(const [key,msg] of Object.entries(errors))if(String(e?.message).includes(key))return msg;
 if(e?.code==="INSUFFICIENT_FUNDS")return "Недостатньо тестового ETH для газу.";
 return e?.shortMessage&&e.shortMessage.includes("network")?"Перевірте мережу гаманця.":"Не вдалося виконати операцію. Перевірте параметри, баланс і мережу.";
}
function setButtons(){
 const connected=!!escrow&&!busy;
 for(const id of ["register-client","register-provider","withdraw","meta-sign","meta-relay","refresh","previous","next","pause","unpause"])$(id).disabled=!connected;
 $("create-form").querySelector("button").disabled=!connected||!roles.client;
 if(connected){$("withdraw").disabled=BigInt($("withdraw").dataset.raw||0)===0n;$("previous").disabled=page===1;$("next").disabled=page*PAGE>=count;$("register-client").disabled=roles.registered;$("register-provider").disabled=roles.registered;}
 for(const b of document.querySelectorAll(".deal button"))b.disabled=!connected;
}
function clearConnection(){
 if(escrow)for(const n of subscribed)escrow.removeAllListeners(n).catch(()=>{});
 if(token)token.removeAllListeners("Transfer").catch(()=>{});
 if(registry)registry.removeAllListeners("Registered").catch(()=>{});
 subscribed=[];token=registry=escrow=null;roles={};setButtons();
}
async function connect(request=true){
 if(!window.ethereum){status("MetaMask не знайдено. Встановіть розширення та оновіть сторінку.","error");return;}
 try{
  clearConnection();eth=new BrowserProvider(window.ethereum);
  const accounts=await eth.send(request?"eth_requestAccounts":"eth_accounts",[]);
  if(!accounts.length){$("network").textContent="Гаманець від’єднано";$("account").textContent="Гаманець не підключено";status("Підключіть MetaMask.");return;}
  account=accounts[0];signer=await eth.getSigner(account);chainId=Number((await eth.getNetwork()).chainId);config=deployments[chainId];
  $("connect").textContent=short(account);$("account").textContent=account;
  if(![31337,11155111].includes(chainId)||!config){$("network").textContent="Непідтримувана мережа "+chainId;status("Перемкніть MetaMask на локальну мережу 31337 або розгорнуту Sepolia 11155111.","error");return;}
  $("network").textContent=chainId===31337?"Локальна мережа • 31337":"Sepolia • 11155111";
  token=new Contract(config.token,abi.PaymentToken,signer);registry=new Contract(config.registry,abi.UserRegistry,signer);escrow=new Contract(config.escrow,abi.Escrow,signer);
  if(await eth.getCode(config.escrow)==="0x")throw Error("deployment missing");
  page=1;await refresh();
  subscribed=events;for(const event of events)escrow.on(event,queueRefresh).catch(()=>{});
  token.on("Transfer",queueRefresh).catch(()=>{});registry.on("Registered",queueRefresh).catch(()=>{});
  status("Гаманець підключено. Дані контрактів завантажено.","success");
 }catch(e){clearConnection();status("Підключення не вдалося. "+explain(e),"error");}
}
function queueRefresh(){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{if(escrow)refresh().catch(()=>{});},250);}
async function refresh(){
 if(!escrow)return;
 const [bal,credit,all,profile,a,b,c,admin,paused,block]=await Promise.all([
 token.balanceOf(account),escrow.credits(account),escrow.dealCount(),registry.profiles(account),registry.isClient(account),registry.isProvider(account),registry.isArbiter(account),escrow.hasRole(ZeroHash,account),escrow.paused(),eth.getBlock("latest")]);
 roles={client:a,provider:b,arbiter:c,admin,registered:Number(profile.kind)!==0,paused};
 count=Number(all);if(page>Math.max(1,Math.ceil(count/PAGE)))page=Math.max(1,Math.ceil(count/PAGE));
 $("balance").textContent=fmt(bal);$("credit").textContent=fmt(credit);$("withdraw").dataset.raw=credit.toString();$("count").textContent=count;
 $("role").textContent=c?"Арбітр":a?"Замовник":b?"Виконавець":admin?"Адміністратор":"Гість";
 $("profile").textContent="Репутація: "+profile.completed+" усп. / "+profile.failed+" невд.";
 $("admin-actions").hidden=!admin;
 $("network").textContent=(chainId===31337?"Локальна мережа • 31337":"Sepolia • 11155111")+(paused?" · Пауза":"");
 $("page-label").textContent=page+" / "+Math.max(1,Math.ceil(count/PAGE));
 const deals=await escrow.getPage((page-1)*PAGE+1,PAGE);
 renderDeals(deals,Number(block.timestamp));setButtons();await renderHistory();
}
function renderDeals(deals,blockTime){
 const el=$("deal-list");el.className=deals.length?"deals":"empty";
 if(!deals.length){el.textContent="Угод ще немає. Створіть першу угоду.";return;}
 el.textContent="";
 for(let i=0;i<deals.length;i++){
  const d=deals[i],num=(page-1)*PAGE+i+1,st=Number(d.state),client=same(account,d.client),provider=same(account,d.provider),buttons=[];
  if(!roles.paused){
   if(st===1&&provider&&blockTime<Number(d.deadline))buttons.push(["deliver","Підтвердити виконання"]);
   if(st===1&&client&&blockTime>=Number(d.deadline))buttons.push(["refundExpired","Повернути депозит"]);
   if(st===2&&client)buttons.push(["approve","Прийняти і виплатити"]);
   if(st===2&&provider&&blockTime>=Number(d.deliveredAt)+172800)buttons.push(["claimAfterReview","Виплата після перевірки"]);
   if((client||provider)&&((st===1&&blockTime<Number(d.deadline))||st===2))buttons.push(["openDispute","Відкрити спір"]);
   if(st===3&&roles.arbiter)buttons.push(["resolve-provider","Виплатити виконавцю"],["resolve-client","Повернути замовнику"]);
  }
  const card=document.createElement("article");card.className="deal";card.dataset.id=num;
  card.innerHTML='<div class="deal-head"><div><h3>Угода #'+num+'</h3><span class="pill '+stateClass[st]+'">'+states[st]+'</span></div><div class="amount">'+fmt(d.amount)+' FTT</div></div><div class="deal-meta"><div><b>Замовник</b>'+d.client+'</div><div><b>Виконавець</b>'+d.provider+'</div><div><b>Дедлайн UTC</b>'+new Date(Number(d.deadline)*1000).toISOString().replace("T"," ").slice(0,16)+'</div><div><b>Стан</b>'+states[st]+'</div></div><div class="button-row"></div>';
  for(const [fn,label] of buttons){const b=document.createElement("button");b.className=fn==="openDispute"?"danger":"secondary";b.textContent=label;b.dataset.action=fn;b.onclick=()=>fn.startsWith("resolve-")?transact(label,()=>escrow.resolveDispute(num,fn==="resolve-provider")):transact(label,()=>escrow[fn](num));card.querySelector(".button-row").append(b);}
  el.append(card);
 }
}
async function directHistory(){
 const list=[];const iface=new Interface(abi.Escrow),topics=events.map(n=>iface.getEvent(n).topicHash);
 const latest=await eth.getBlockNumber();
 // bounded chunks; newest 10,000 blocks if no local indexer; each page query <= 1,000
 const start=Math.max(config.deploymentBlock,latest-9999);
 for(let from=start;from<=latest;from+=1000){
 const logs=await eth.getLogs({address:config.escrow,fromBlock:from,toBlock:Math.min(latest,from+999),topics:[topics]});
 for(const l of logs){const p=iface.parseLog(l);list.push({event:p.name,block:l.blockNumber,tx:l.transactionHash,index:l.index,args:p.args.toArray().map(String)});}
 }
 return list.sort((a,b)=>b.block-a.block||b.index-a.index).slice(0,30);
}
async function renderHistory(){
 try{
  let list,source="Події RPC";
  try{
   const res=await fetch("http://127.0.0.1:8787/events?chainId="+chainId+"&escrow="+config.escrow+"&limit=30",{signal:AbortSignal.timeout(600)});
   if(!res.ok)throw Error();const v=await res.json();if(v.error)throw Error();
   // An indexer may lag an event by one poll; direct logs remain the source of truth.
   const latest=await eth.getBlockNumber();
   if(v.nextBlock<=latest)throw Error();
   list=v.events;source="Індексатор подій";
  }catch{list=await directHistory();}
  $("history-source").textContent=source;const el=$("event-list");el.textContent="";
  if(!list.length){el.className="empty";el.textContent="Подій ще немає.";return;}
  el.className="";const table=document.createElement("table");table.className="events";table.innerHTML="<thead><tr><th>Подія</th><th>Блок</th><th>Транзакція</th></tr></thead>";const body=document.createElement("tbody");
  for(const event of list){const tr=document.createElement("tr");for(const value of [names[event.event]||event.event,event.block,short(event.tx)]){const td=document.createElement("td");td.textContent=value;tr.append(td);}tr.lastChild.title=event.tx;if(chainId===11155111){const a=document.createElement("a");a.href="https://sepolia.etherscan.io/tx/"+event.tx;a.target="_blank";a.rel="noopener noreferrer";a.textContent=short(event.tx);tr.lastChild.replaceChildren(a);}body.append(tr);}table.append(body);el.append(table);
 }catch(e){$("event-list").textContent="Історія тимчасово недоступна."; }
}
async function transact(label,action){
 if(!escrow||busy)return;busy=true;setButtons();status("Очікуємо підтвердження в гаманці: "+label,"pending");
 try{const tx=await action();status("Транзакцію надіслано: "+short(tx.hash)+". Очікуємо блок…","pending");await tx.wait();status("Підтверджено: "+label+" · "+short(tx.hash),"success");await refresh();}
 catch(e){status("Помилка: "+explain(e),"error");}
 finally{busy=false;setButtons();}
}
$("connect").onclick=()=>connect(true);
$("refresh").onclick=()=>refresh().catch(e=>status(explain(e),"error"));
$("register-client").onclick=()=>transact("Реєстрація замовника",()=>registry.register(1));
$("register-provider").onclick=()=>transact("Реєстрація виконавця",()=>registry.register(2));
$("withdraw").onclick=()=>transact("Отримання виплати",()=>escrow.withdraw());
$("pause").onclick=()=>transact("Призупинення",()=>escrow.pause());
$("unpause").onclick=()=>transact("Відновлення",()=>escrow.unpause());
$("previous").onclick=()=>{if(page>1){page--;refresh();}};
$("next").onclick=()=>{if(page*PAGE<count){page++;refresh();}};
$("create-form").onsubmit=async ev=>{
 ev.preventDefault();if(!escrow||busy)return;
 const who=$("provider").value.trim(),input=$("amount").value,deadline=Math.floor(new Date($("deadline").value+"Z").getTime()/1000);
 let amount;try{amount=parseEther(input);}catch{status("Некоректна сума.","error");return;}
 if(!isAddress(who)||amount<=0n||!Number.isFinite(deadline)){status("Перевірте адресу, суму та дедлайн.","error");return;}
 busy=true;setButtons();
 try{
  if(await token.allowance(account,config.escrow)<amount){status("Очікуємо дозвіл на переказ FTT…","pending");let approval=await token.approve(config.escrow,amount);await approval.wait();status("Дозвіл підтверджено. Створіть угоду в гаманці…","pending");}
  let tx=await escrow.createDeal(who,amount,deadline);status("Депозит надіслано: "+short(tx.hash),"pending");await tx.wait();status("Підтверджено: угоду створено.","success");await refresh();
 }catch(e){status("Помилка: "+explain(e),"error");}finally{busy=false;setButtons();}
};
$("meta-sign").onclick=async()=>{
 if(!escrow)return;
 try{const dealId=BigInt($("meta-id").value),d=await escrow.getDeal(dealId);if(!same(account,d.provider)){status("Потрібний гаманець виконавця.","error");return;}const validUntil=Math.floor(Date.now()/1000)+3600,nonce=await escrow.signatureNonces(account);
 const signature=await signer.signTypedData({name:"FreightEscrow",version:"1",chainId,verifyingContract:config.escrow},{Deliver:[{name:"dealId",type:"uint256"},{name:"nonce",type:"uint256"},{name:"validUntil",type:"uint256"}]},{dealId,nonce,validUntil});
 $("meta-signature").value=JSON.stringify({dealId:String(dealId),validUntil,signature});status("Підпис створено. Релеєр може надіслати його без ключа виконавця.","success");}
 catch(e){status("Помилка: "+explain(e),"error");}
};
$("meta-relay").onclick=()=>{try{const {dealId,validUntil,signature}=JSON.parse($("meta-signature").value);transact("Передавання підпису",()=>escrow.deliverBySig(dealId,validUntil,signature));}catch{status("Вставте коректний JSON підпису.","error");}};
$("deadline").value=new Date(Date.now()+3600*1000).toISOString().slice(0,16);
if(window.ethereum){window.ethereum.on?.("accountsChanged",()=>connect(false));window.ethereum.on?.("chainChanged",()=>connect(false));}
setButtons();
