const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path')
const {chromium}=require('playwright')
const origin='https://arianien2026.github.io',prefix='/-EnSound-UP/',api='https://ensound-up-payment-prod.onrender.com'
const dist=path.resolve(__dirname,'../../dist')
const screens=['單字 / 句子','母音發音','母音核心說明','母音練習導引','母音練習：自由選 2 音','母音測驗','子音練習','子音測驗']
async function run(browser, width, full){
 const context=await browser.newContext({viewport:{width,height:width<600?800:900},serviceWorkers:'block',locale:'zh-TW'})
 const expiry=new Date(Date.now()+30*86400000).toISOString()
 await context.addInitScript(({full,expiry})=>{
  localStorage.setItem('ensound-ui-lang','zh-TW')
  if(full)localStorage.setItem('production:ensound-dev-device-v1',JSON.stringify({deviceId:'d2281796-f4ab-4151-83d9-aa17bd9a1a45',credential:'a'.repeat(43),expiresAt:expiry}))
 },{full,expiry})
 await context.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url())
  if(req.method()==='POST')return r.abort()
  if(u.origin===origin&&u.pathname.startsWith(prefix)&&req.method()==='GET'){
   const rel=u.pathname.slice(prefix.length)||'index.html',file=path.resolve(dist,rel)
   if(!file.startsWith(dist+path.sep))return r.abort()
   try{return r.fulfill({body:await fs.readFile(file),contentType:rel.endsWith('.js')?'application/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.webp')?'image/webp':rel.endsWith('.html')?'text/html':'application/octet-stream'})}catch{return r.abort()}
  }
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,x-device-id,content-type','Access-Control-Allow-Methods':'GET,OPTIONS'}
  if(u.origin===api&&req.method()==='OPTIONS')return r.fulfill({status:204,headers})
  if(full&&u.origin===api&&u.pathname==='/access/status')return r.fulfill({status:200,headers,json:{status:'active',product_code:'ensound_up_web_full_access',credential_expires_at:expiry}})
  return r.abort()
 })
 try{
  const p=await context.newPage();p.setDefaultTimeout(6000)
  await p.goto(origin+prefix)
  await p.locator('.upgrade-full-button[data-access-state="'+(full?'full':'free')+'"]').first().waitFor()
  for(const screen of screens){
   await p.getByRole('button',{name:screen,exact:true}).first().click()
   await p.locator('.studio-brand img').waitFor()
   const info=await p.evaluate(()=>{const a=document.querySelector('.studio-brand'),b=document.querySelector('.brand'),c=document.querySelector('.studio-brand img'),r=document.querySelector('.brand-row'),u=document.querySelector('.header-utility-links'),l=document.querySelector('.language-switch');return {loaded:c.complete&&c.naturalWidth===128,above:a.getBoundingClientRect().bottom<=b.getBoundingClientRect().top+1,overflow:document.documentElement.scrollWidth>window.innerWidth,headerOverflow:[a,b,u,l].some(x=>x.getBoundingClientRect().right>r.getBoundingClientRect().right+1),full:document.querySelector('.upgrade-full-button').getAttribute('data-access-state')}})
   assert.ok(info.loaded&&info.above&&!info.overflow&&!info.headerOverflow,JSON.stringify({width,screen,info}))
   assert.equal(info.full,full?'full':'free')
  }
  await p.getByRole('button',{name:'母音練習導引',exact:true}).click()
  if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'header-'+width+'-'+(full?'full':'free')+'.png')})
  await p.getByRole('button',{name:/開始 .*挑戰/}).click()
  await p.locator('.challenge-topbar').waitFor()
  assert.equal(await p.locator('.studio-brand').isVisible(),false)
  await p.locator('.challenge-sound').click()
  await p.locator('.challenge-choices button').first().click()
  await p.locator('.challenge-feedback').waitFor()
  await p.locator('.challenge-feedback .next-primary').click()
  await p.getByRole('button',{name:/離開/}).click()
  await p.locator('.studio-brand img').waitFor()
  await p.getByRole('button',{name:'EN',exact:true}).click()
  assert.equal(await p.locator('.studio-brand').innerText(),'UP Tools')
  assert.ok(await p.evaluate(()=>{const r=document.querySelector('.brand-row').getBoundingClientRect();return [...document.querySelectorAll('.brand-lockup,.language-switch,.header-utility-links')].every(x=>x.getBoundingClientRect().right<=r.right+1)&&document.documentElement.scrollWidth<=window.innerWidth}))
  console.log('PASS',width,full?'FULL':'FREE','8 screens, stacked branding, no clipping, challenge preserved')
 }finally{await context.close()}
}
;(async()=>{
 const pack=process.env.CHROMIUM_PACK?require(process.env.CHROMIUM_PACK).default:null
 const b=await chromium.launch(pack?{executablePath:await pack.executablePath(),args:pack.args,headless:true}:{headless:true})
 try{for(const w of [360,390,820,1180,1366])await run(b,w,false);await run(b,820,true)}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
