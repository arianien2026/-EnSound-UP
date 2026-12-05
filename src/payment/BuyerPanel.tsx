import { useEffect, useState } from 'react'
import { BuyerClient, isCheckoutDestination, type DeviceCheck, type PaymentMode } from './BuyerClient.js'
export const messages: Record<string, [string, string]> = {
  free: ['目前使用免費版。已購買者可要求啟用信。', 'Free access. Already purchased? Request an access email.'],
  device_missing: ['此瀏覽器沒有可驗證的裝置憑證。已付款者可用原購買信箱要求啟用信。', 'No device credential was found in this browser. Already paid? Request an access email using your purchase email.'],
  storage_unavailable: ['無法讀取此瀏覽器的網站儲存空間。', 'This browser’s site storage is unavailable.'],
  device_malformed: ['此瀏覽器的裝置憑證格式不正確。', 'The stored device credential is malformed.'],
  checking: ['正在驗證使用權，暫以免費版使用。', 'Checking access; Free remains available.'],
  verify_email: ['請開啟驗證信，再返回此頁確認 Email。', 'Open your verification email, then check again here.'],
  ready_checkout: ['Email 已驗證，可前往綠界測試結帳。', 'Email verified. ECPay Stage checkout is available.'],
  pending: ['付款確認中，尚未開通完整版。', 'Payment pending. Full Access has not been activated.'],
  paid_claim: ['後端已確認付款。請要求啟用信以授權此裝置。', 'Payment confirmed by the backend. Request an access email for this device.'],
  claim_sent: ['已收到啟用信申請。請查看信箱，重寄需間隔 10 分鐘。', 'Access email request received. Check your inbox and wait 10 minutes before requesting again.'],
  active: ['此裝置已由後端驗證，完整版已啟用。', 'This device is verified. Full Access is active.'],
  denied: ['使用權無效或已撤銷，已回到免費版。', 'Access is invalid or revoked. Free access restored.'],
  expired: ['裝置憑證已過期，請重新要求啟用信。', 'Device credential expired. Request a new access email.'],
  link_expired: ['啟用連結或驗證階段已失效，請重新取得啟用信。', 'Access link or claim session expired. Request a new access email.'],
  device_limit: ['已達 3 台裝置上限，無法啟用此裝置。', 'Three-device limit reached. This device was not activated.'],
  unavailable: ['目前無法完成，請稍後重試；不會因此開通完整版。', 'Unavailable. Please retry; Full Access remains locked.'],
  email_mismatch: ['兩次輸入的 Email 必須相同。', 'Both email entries must match.'],
  order_closed: ['此訂單目前無法結帳，請確認訂單或聯絡客服。', 'This order cannot be checked out. Review it or contact support.'],
}
export function submitCheckout(data: { checkout_url: string; fields: Record<string, string> }, doc: Document = document, mode: PaymentMode = 'stage') {
  if (!isCheckoutDestination(data.checkout_url, mode)) throw new Error('Invalid checkout target')
  const destination = data.checkout_url
  const form = doc.createElement('form'); form.method = 'POST'; form.action = destination
  form.target = '_self'; form.rel = 'noopener noreferrer'; form.hidden = true
  for (const [name, value] of Object.entries(data.fields)) {
    const input = doc.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value; form.appendChild(input)
  }
  doc.body.appendChild(form)
  try { form.submit() } finally { form.remove() }
}
export function BuyerPanel({ client }: { client: BuyerClient }) {
  const [state, setState] = useState(client.state)
  const [recheck, setRecheck] = useState<{ number: number; result?: DeviceCheck }>()
  const recheckDevice = async () => {
    const number = (recheck?.number ?? 0) + 1
    setCheckoutError(false)
    setRecheck({ number })
    await new Promise(resolve => setTimeout(resolve, 150))
    const result = await client.revalidate(true)
    setRecheck({ number, result })
    setDiagnostic(client.credentialDiagnostic())
  }
  const [diagnostic, setDiagnostic] = useState<string>()
  const [checkoutError, setCheckoutError] = useState(false)
  const [email, setEmail] = useState(''); const [confirmation, setConfirmation] = useState('')
  useEffect(() => { setState(client.state); return client.subscribe(() => setState(client.state)) }, [client])
  const msg = state.authorization === 'verifying'
    ? ['正在驗證完整版授權… 首次連線可能需要較長時間，請稍候。', 'Verifying Full Access… The first connection may take longer. Please wait.']
    : state.authorization === 'unavailable'
      ? ['暫時無法驗證授權。請稍後重試，連線失敗不代表付費資格已取消。', 'Authorization temporarily unavailable. Please try again later. A connection failure does not mean your paid access has been revoked.']
      : checkoutError ? messages.unavailable : client.paymentMode === 'production' && state.message === 'ready_checkout'
    ? ['Email 已驗證，可前往綠界結帳。', 'Email verified. ECPay checkout is available.']
    : messages[state.message] || messages.unavailable
  return <section className="buyer-panel" aria-label="購買與啟用 / Purchase and access">
    <h3>購買與啟用 / Purchase and access</h3>
    {client.paymentMode === 'stage' && <p>Development · ECPay Stage（測試付款）</p>}
    <p>完整版需連線驗證及使用。<br />Full Access requires an internet connection.</p>
    <p><strong>完整版內容 / Full Access benefits</strong></p>
    <ul>
      <li>母音練習導引、母音練習：自由選 2 音、子音練習，各可完成 6 題挑戰。<br />
        Complete 6-question challenges in Vowel Guided Practice, Vowel Choose 2, and Consonant Practice.</li>
      <li>母音測驗與子音測驗，各可完成 10 題。<br />
        Complete 10-question rounds in Vowel Test and Consonant Test.</li>
      <li>完成後查看完整計分結果。 / See full scored results after completing a round.</li>
      <li>重複播放不受免費試做額度限制。 / Use Repeat without the FREE trial limit.</li>
    </ul>
    <p role="status" aria-live="polite">{msg[0]}<br />{msg[1]}</p>
    <label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
    <p id="claim-browser-guidance">
      已付款？請輸入購買時的 Email 並要求啟用信。<br />
      Already paid? Enter your purchase email and request an access email.
    </p>
    <p id="claim-browser-profile">
      請使用您打算使用完整版的瀏覽器，並在同一個瀏覽器設定檔中開啟啟用信連結。不同瀏覽器的裝置授權不會自動共用。<br />
      Open the access email link in the browser and browser profile where you intend to use Full Access. Device authorization is not automatically shared between different browsers.
    </p>
    <button type="button" aria-describedby="claim-browser-guidance claim-browser-profile" disabled={state.busy || !email} onClick={() => { setCheckoutError(false); void client.claimEmail(email) }}>要求啟用信 / Request access email</button>
    <label>再次確認 Email / Confirm email<input type="email" autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
    <button type="button" disabled={state.busy || !email || email !== confirmation} onClick={() => { setCheckoutError(false); void client.createOrder(email, confirmation) }}>建立訂單並寄驗證信 / Create order</button>
    {state.amount !== null && <p>後端訂單金額 / Order total: NT${state.amount}</p>}
    {state.orderId && <><button type="button" disabled={state.busy} onClick={() => { setCheckoutError(false); void client.refreshOrder() }}>確認 Email／付款狀態 / Check status</button>
      <button type="button" disabled={state.busy || !state.emailVerified || state.orderStatus !== 'pending'} onClick={async () => {
        setCheckoutError(false)
        const data = await client.checkout()
        if (data) {
          try { submitCheckout(data, document, client.paymentMode) }
          catch { setCheckoutError(true) }
        }
      }}>{client.paymentMode === 'production' ? '綠界結帳 / ECPay checkout' : '綠界測試結帳 / ECPay Stage checkout'}</button></>}
    <button type="button" disabled={state.busy || Boolean(recheck && !recheck.result)} onClick={() => void recheckDevice()}>
      {recheck && !recheck.result ? '正在重新驗證… / Rechecking…' : '重新驗證此裝置 / Recheck this device'}
    </button>
    <div aria-live="polite" aria-atomic="true">
      {recheck && <p>
        裝置重查 #{recheck.number} / Device recheck #{recheck.number}<br />
        {!recheck.result ? '正在驗證… / Checking…' : <>
          {recheck.result.storageHistory === 'stored' && <>此瀏覽器曾確認儲存憑證。 / This browser previously confirmed saving a credential.<br /></>}
          {recheck.result.storageHistory === 'removed_after_denial' && <>先前的憑證在後端拒絕後已移除。 / A previous credential was removed after backend rejection.<br /></>}
          {recheck.result.attempted ? '已嘗試連線驗證。 / Backend check attempted.' : '未發送後端請求。 / No backend request.'}<br />
          {recheck.result.result === 'interrupted' ? '驗證已中斷，請再試一次。 / Check interrupted. Please try again.'
            : recheck.result.result === 'unavailable'
              ? '暫時無法取得後端驗證結果，請稍後再試。 / Temporary connection or verification failure. Please try again.'
              : messages[recheck.result.result].join(' / ')}
        </>}
      </p>}
    </div>
    {diagnostic && <p aria-live="polite">憑證診斷 / Credential diagnostic <code>{diagnostic}</code></p>}
    <p>付款返回頁面不會自動授權；啟用信需在 15 分鐘內使用。<br />Returning from checkout does not grant access. Use access email within 15 minutes.</p>
  </section>
}
