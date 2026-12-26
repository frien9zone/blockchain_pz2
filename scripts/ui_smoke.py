"""Browser smoke test using an injected EIP-1193 bridge to unlocked LOCAL Hardhat accounts.
No real MetaMask extension, seed phrase or key is used. Start local node/deploy/Vite first.
Requires Python playwright + Chromium; set CHROMIUM_EXECUTABLE for alternate binary.
"""
import json, os, time, urllib.request, datetime
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"results"/"ui"; OUT.mkdir(parents=True,exist_ok=True)
deployment=json.loads((ROOT/"frontend/deployments.json").read_text())["31337"]
assert deployment["chainId"]==31337
accounts=deployment["accounts"]; client=accounts["client"]; provider=accounts["provider"]
bridge="""(initial) => {
 let selected=initial, listeners={};let id=1;
 window.ethereum={
  request: async ({method,params=[]})=>{
   if(method==="eth_accounts"||method==="eth_requestAccounts")return [selected];
   const response=await fetch("http://127.0.0.1:8545",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",method,params,id:id++})});
   const data=await response.json();if(data.error){const err=new Error(data.error.message);err.code=data.error.code;err.data=data.error.data;throw err;}return data.result;
  },
  on:(event,fn)=>{(listeners[event]??=[]).push(fn);},
  removeListener:(event,fn)=>{listeners[event]=(listeners[event]||[]).filter(f=>f!==fn);}
 };
 window.__selectLocalAccount=(account)=>{selected=account;for(const f of listeners.accountsChanged||[])f([selected]);};
}"""
with sync_playwright() as p:
    options={"headless":True,"args":["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--single-process"]}
    if os.getenv("CHROMIUM_EXECUTABLE"):options["executable_path"]=os.environ["CHROMIUM_EXECUTABLE"]
    browser=p.chromium.launch(**options)
    page=browser.new_page(viewport={"width":1440,"height":1200},device_scale_factor=1)
    page.add_init_script(f"({bridge})({json.dumps(client)})")
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto("http://127.0.0.1:5173/",wait_until="networkidle")
    def success():expect(page.locator("#status")).to_contain_text("Підтверджено:",timeout=25000)
    def photo(name):page.screenshot(path=str(OUT/name),full_page=True)
    def switch(address,role):
        page.evaluate("a=>window.__selectLocalAccount(a)",address)
        expect(page.locator("#account")).to_have_text(address,timeout=20000)
        expect(page.locator("#role")).to_have_text(role,timeout=20000)
        expect(page.locator("#status")).to_contain_text("Гаманець підключено",timeout=20000)
    page.locator("#connect").click()
    expect(page.locator("#status")).to_contain_text("Гаманець підключено",timeout=25000)
    page.locator("#register-client").click();success()
    expect(page.locator("#role")).to_have_text("Замовник")
    photo("01-customer-registered.png")
    switch(provider,"Гість")
    page.locator("#register-provider").click();success();expect(page.locator("#role")).to_have_text("Виконавець")
    photo("02-provider-registered.png")
    switch(client,"Замовник")
    page.locator("#provider").fill(provider)
    page.locator("#amount").fill("100")
    page.locator("#create-form button").click();success()
    expect(page.locator("[data-id='1']")).to_contain_text("Депозит заблоковано")
    expect(page.locator("#balance")).to_have_text("900")
    photo("03-funded.png")
    switch(provider,"Виконавець")
    page.locator("[data-id='1'] [data-action='deliver']").click();success()
    expect(page.locator("[data-id='1']")).to_contain_text("Виконано")
    photo("04-delivered.png")
    switch(client,"Замовник")
    page.locator("[data-id='1'] [data-action='approve']").click();success()
    expect(page.locator("[data-id='1']")).to_contain_text("Виплачено")
    photo("05-approved.png")
    switch(provider,"Виконавець")
    expect(page.locator("#credit")).to_have_text("100")
    page.locator("#withdraw").click();success()
    expect(page.locator("#balance")).to_have_text("100")
    expect(page.locator("#credit")).to_have_text("0")
    expect(page.locator("#event-list")).to_contain_text("Кошти отримано",timeout=20000)
    photo("06-withdrawn.png")
    switch(client,"Замовник")
    page.locator("#provider").fill(client)
    page.locator("#amount").fill("10")
    page.locator("#create-form button").click()
    expect(page.locator("#status")).to_contain_text("Виконавець не зареєстрований або це ваша адреса",timeout=25000)
    photo("07-readable-error.png")
    # Ensure history API is operational and event Withdrawn indexed.
    data=None
    for _ in range(10):
        time.sleep(1)
        try:
            data=json.load(urllib.request.urlopen("http://127.0.0.1:8787/events?chainId=31337&limit=100"))
            if any(e["event"]=="Withdrawn" for e in data["events"]):break
        except Exception:continue
    assert data and any(e["event"]=="Withdrawn" for e in data["events"]),data
    (ROOT/"results"/"indexer-demo.json").write_text(json.dumps(data,indent=2,ensure_ascii=False))
    assert not errors,errors
    print("PASS: EIP-1193 local browser bridge; 2 accounts; registration, funding, delivery, approval, withdrawal, readable error, indexed events.")
    print("Customer: 900 FTT; provider: 100 FTT; pending payout: 0 FTT; screenshots: 7.")
    browser.close()
