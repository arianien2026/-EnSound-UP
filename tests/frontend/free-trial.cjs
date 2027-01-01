const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')
const origin = 'https://arianien2026.github.io', prefix = '/-EnSound-UP/'
const api = 'https://ensound-up-payment-prod.onrender.com'
const dist = path.resolve(__dirname, '../../dist')
const key = 'ensound-free-usage'
async function run(browser, full, lang) {
  const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})
  const expiry = new Date(Date.now()+30*86400000).toISOString()
  let posts=0
  await context.addInitScript(({full,lang,expiry,key})=>{
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('ensound-ui-lang',lang)
      localStorage.setItem(key,JSON.stringify(full?{repeat:12,questions:12}:{repeat:3,questions:2}))
      if(full) localStorage.setItem('production:ensound-dev-device-v1',JSON.stringify({deviceId:'d2281796-f4ab-4151-83d9-aa17bd9a1a45',credential:'a'.repeat(43),expiresAt:expiry}))
      sessionStorage.setItem('seeded','1')
    }
  },{full,lang,expiry,key})
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url())
    if(req.method()==='POST') {posts++;return route.abort()}
    if(u.origin===origin&&u.pathname.startsWith(prefix)&&req.method()==='GET'){
      const rel=u.pathname.slice(prefix.length)||'index.html', file=path.resolve(dist,rel)
      if(!file.startsWith(dist+path.sep))return route.abort()
      try{return route.fulfill({body:await fs.readFile(file),contentType:rel.endsWith('.js')?'application/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.html')?'text/html':'application/octet-stream'})}catch{return route.abort()}
    }
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,x-device-id,content-type','Access-Control-Allow-Methods':'GET,OPTIONS'}
    if(u.origin===api&&req.method()==='OPTIONS')return route.fulfill({status:204,headers})
    if(full&&u.origin===api&&u.pathname==='/access/status')return route.fulfill({status:200,headers,json:{status:'active',product_code:'ensound_up_web_full_access',credential_expires_at:expiry}})
    return route.abort()
  })
  try {
    const p=await context.newPage()
    p.setDefaultTimeout(6000)
    const usage=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)
    await p.goto(origin+prefix)
    const zh=lang==='zh-TW'
    await p.getByRole('button',{name:full?(zh?'✓ 管理完整版':'✓ Manage Full Access'):(zh?'解鎖完整版':'Unlock Full'),exact:true}).first().waitFor()
    await p.getByRole('button',{name:zh?'母音練習導引':'Vowel Guided Practice',exact:true}).click()
    const card=p.locator('.contrast-learn-card').first()
    const repeat=card.getByRole('button',{name:zh?'∞ 重複':'∞ Repeat',exact:true})
    const stop=card.getByRole('button',{name:zh?'■ 停止':'■ Stop',exact:true})
    for(let i=0;i<(full?1:9);i++){
      await repeat.click();await stop.click()
      assert.equal((await usage()).repeat,full?12:i+4)
    }
    if(!full){
      await repeat.click();await p.getByText(zh?'免費體驗已用完':'Free trial limit reached',{exact:true}).waitFor()
      await p.getByText(zh?/免費版提供 12 次 Repeat/:/Free includes 12 Repeat trials/).waitFor()
      assert.deepEqual(await usage(),{repeat:12,questions:2})
      await p.reload()
      assert.deepEqual(await usage(),{repeat:12,questions:2})
    }
    await p.getByRole('button',{name:zh?'子音測驗':'Consonant Test',exact:true}).click()
    await p.getByRole('button',{name:zh?/開始 10 題測驗/:/Start 10-Question Test/}).click()
    for(let i=0;i<10;i++){
      await p.locator('.challenge-sound').click()
      await p.locator('.challenge-choices button').first().click()
      await p.locator('.challenge-feedback').waitFor()
      assert.equal((await usage()).questions,full?12:i+3)
      await p.locator('.challenge-feedback .next-primary').click()
    }
    await p.locator('.diagnostic-results').waitFor()
    assert.match(await p.locator('.diagnostic-results h1').innerText(),/\d+ \/ 10/)
    await p.getByRole('button',{name:zh?/再測 10 題/:/Retry Test/}).click()
    if(!full){
      await p.getByText(zh?/免費版提供 12 題體驗/:/Free includes 12 trial questions/).waitFor()
      assert.deepEqual(await usage(),{repeat:12,questions:12})
      await p.reload()
      assert.deepEqual(await usage(),{repeat:12,questions:12})
    }else{
      await p.locator('.challenge-sound').click()
      await p.locator('.challenge-choices button').first().click()
      await p.locator('.challenge-feedback').waitFor()
      assert.deepEqual(await usage(),{repeat:12,questions:12})
    }
    // Analytics POSTs may be attempted but are ALWAYS intercepted; no real requests are sent.
    console.log('PASS',full?'FULL bypass':'FREE old counters + 12th/13th limits + persistent + scored result',lang,'all network intercepted')
  }finally{await context.close()}
}
;(async()=>{
  const pack=process.env.CHROMIUM_PACK?require(process.env.CHROMIUM_PACK).default:null
  const browser=await chromium.launch(pack?{executablePath:await pack.executablePath(),args:pack.args,headless:true}:{headless:true})
  try{for(const lang of ['zh-TW','en'])await run(browser,false,lang);await run(browser,true,'zh-TW')}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
