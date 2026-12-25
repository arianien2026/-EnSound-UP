export const PRODUCT = 'ensound_up_web_full_access'
declare const __ECPAY_STAGE_DESTINATION__: string | null
declare const __ECPAY_PRODUCTION_DESTINATION__: string | null
export const STAGE = __ECPAY_STAGE_DESTINATION__
export const PRODUCTION = __ECPAY_PRODUCTION_DESTINATION__
export type PriceQuote = { amount: 88 | 99 | 199; currency: "TWD"; first10_remaining: number | null; ends_at: string | null }
export type PaymentMode = 'stage' | 'production'
export function isCheckoutDestination(value: unknown, mode: PaymentMode): value is string {
  const approved = mode === 'production' ? PRODUCTION : mode === 'stage' ? STAGE : null
  return approved !== null && value === approved
}
export const DEVICE_KEY = 'ensound-dev-device-v1'
const DEVICE_LIMIT_KEY = 'ensound-device-limit-v1'
const ORDER_KEY = 'ensound-dev-pending-order-v1'
const DEVICE_HISTORY_KEY = 'ensound-device-storage-history-v1'
const CLAIM_DIAGNOSTIC_KEY = 'ensound-claim-diagnostic-v1'
const claimCodes = ['claim_invalid', 'claim_received', 'device_id_write_failed',
  'registration_pending', 'registration_rejected', 'registration_unconfirmed', 'response_invalid', 'response_received',
  'credential_write_failed', 'readback_failed', 'readback_mismatch', 'stored', 'removed_after_denial', 'removed_after_expiry'] as const
type ClaimCode = typeof claimCodes[number]
const DEVICE_ID_KEY = 'ensound-dev-device-id-v1'
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type AccessPresentation = 'free' | 'verifying' | 'full' | 'unavailable'
type DeviceManagement = {
  occupied: number; limit: number; remaining: number; browser_code: string;
  release_available: boolean; release_available_at: string | null;
}
function readDeviceManagement(value: unknown): DeviceManagement | null {
  if (!value || typeof value !== 'object') return null
  const data = value as DeviceManagement
  const validCount = (count: number) => Number.isSafeInteger(count) && count >= 0
  if (!validCount(data.occupied) || !validCount(data.limit) || data.limit === 0 ||
      !validCount(data.remaining) || typeof data.browser_code !== 'string' ||
      !/^[a-f0-9]{8}$/i.test(data.browser_code) || typeof data.release_available !== 'boolean' ||
      (data.release_available ? data.release_available_at !== null :
        typeof data.release_available_at !== 'string' || !Number.isFinite(Date.parse(data.release_available_at)))) return null
  return data
}
type DeviceCapacity = { occupied: number; limit: number; entitlement_active: true }
export type DeviceLimitNotice = { capacity: DeviceCapacity | null }
function readCapacity(value: unknown): DeviceCapacity | null {
  if (!value || typeof value !== 'object') return null
  const {occupied, limit, entitlement_active} = value as DeviceCapacity
  if (!Number.isSafeInteger(occupied) || !Number.isSafeInteger(limit) ||
      limit <= 0 || occupied < limit || entitlement_active !== true) return null
  return {occupied, limit, entitlement_active}
}
export type BuyerState = { full: boolean; deviceLimit: DeviceLimitNotice | null; deviceManagement: DeviceManagement | null; authorization: AccessPresentation; busy: boolean; message: string; orderId: string | null;
  orderStatus: string; emailVerified: boolean; amount: number | null }
export type DeviceCheck = { attempted: boolean; storageHistory?: 'stored' | 'removed_after_denial'; result: 'storage_unavailable' | 'device_missing' |
  'device_malformed' | 'expired' | 'denied' | 'unavailable' | 'active' | 'interrupted' }
type Device = { deviceId: string; credential: string; expiresAt: string }
export class BuyerError extends Error { constructor(public status: number, public capacity: DeviceCapacity | null = null) { super('Buyer request unavailable') } }
export function consumeClaim(location: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState'>): string | null {
  const params = new URLSearchParams(location.hash.slice(1))
  const value = params.get('access_claim')
  if (value !== null) history.replaceState(null, '', location.pathname + location.search)
  return value === null ? null : tokenPattern.test(value) ? value : 'invalid'
}
export class BuyerClient {
  private listeners = new Set<() => void>()
  private revision = 0
  private booted = false
  private unsavedClaimCode?: ClaimCode
  private checkingRevision: number | undefined
  private expiryTimer: ReturnType<typeof setTimeout> | undefined
  state: BuyerState = { full: false, deviceLimit: null, deviceManagement: null, authorization: 'free', busy: false, message: 'free', orderId: null,
    orderStatus: '', emailVerified: false, amount: null }
  constructor(private base: string, private store: StorageLike,
    private fetcher: typeof fetch = fetch, private now = () => Date.now(),
    private newId = () => crypto.randomUUID(), readonly paymentMode: PaymentMode = 'stage') {
    const u = new URL(base)
    const development = u.origin === 'https://ensound-up-dev.onrender.com' ||
      (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))
    const production = u.protocol === 'https:' && u.hostname.includes('.') &&
      !u.port && u.hostname !== 'ensound-up-dev.onrender.com'
    if (!(paymentMode === 'stage' ? development : paymentMode === 'production' && production) ||
        u.pathname !== '/' || u.search || u.hash || u.username || u.password) throw new Error('Invalid payment API')
    this.base = u.origin
    if (this.hasVerifiableDevice()) this.state.authorization = 'verifying'
    try {
      const saved = JSON.parse(this.read(DEVICE_LIMIT_KEY) || 'null')
      if (saved?.rejected === true) this.state.deviceLimit = {capacity: readCapacity(saved.capacity)}
    } catch { /* Ignore invalid local notice. */ }
    const orderId = this.read(ORDER_KEY)
    if (orderId && uuidPattern.test(orderId)) this.state.orderId = orderId
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private update(values: Partial<BuyerState>) { this.state = { ...this.state, ...values }; this.listeners.forEach(fn => fn()) }
  private storageKey(key: string) { return this.paymentMode === 'stage' ? key : 'production:' + key }
  private async purchaseKey(email: string): Promise<string> {
    const split = email.lastIndexOf('@')
    const normalized = email.slice(0, split + 1) + email.slice(split + 1).toLowerCase()
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized))
    const key = 'ensound-purchase-v1:' + this.base + ':' + Array.from(
      new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0'),
    ).join('')
    const reuseOrCreate = () => {
      const value = this.read(key)
      const now = this.now()
      if (value) {
        const saved = JSON.parse(value)
        if (uuidPattern.test(saved.id) && Number.isFinite(saved.until) && saved.until > now) return saved.id as string
      }
      const id = crypto.randomUUID()
      this.write(key, JSON.stringify({id, until: now + 2 * 60 * 60 * 1000}))
      return id
    }
    if (globalThis.navigator?.locks) return navigator.locks.request(this.storageKey(key), reuseOrCreate)
    // A browser without shared locking cannot guarantee safe tab-to-tab retries.
    if (typeof window !== 'undefined') throw new Error('Shared purchase storage unavailable')
    return reuseOrCreate() // Isolated runtimes run their clients on one event loop.
  }
  private read(key: string) { try { return this.store.getItem(this.storageKey(key)) } catch { return null } }
  private write(key: string, value: string) { this.store.setItem(this.storageKey(key), value) }
  private remove(key: string) { try { this.store.removeItem(this.storageKey(key)) } catch { /* remain FREE */ } }
  dismissDeviceLimit() {
    this.remove(DEVICE_LIMIT_KEY)
    this.update({deviceLimit: null})
  }
  private rememberDeviceStorage(event: 'stored' | 'removed_after_denial') {
    try { this.write(DEVICE_HISTORY_KEY, event) } catch { /* optional diagnostic */ }
  }
  private recordClaim(code: ClaimCode) {
    try {
      this.write(CLAIM_DIAGNOSTIC_KEY, code)
      this.unsavedClaimCode = this.store.getItem(this.storageKey(CLAIM_DIAGNOSTIC_KEY)) === code ? undefined : code
    } catch { this.unsavedClaimCode = code }
  }
  credentialDiagnostic() {
    const expectedKey = this.storageKey(DEVICE_KEY)
    const alternateKey = this.paymentMode === 'production' ? DEVICE_KEY : 'production:' + DEVICE_KEY
    let storage = 'unavailable'
    let namespace = 'unknown'
    try {
      const saved = this.store.getItem(expectedKey)
      storage = saved === null ? 'missing' : this.device(saved) ? 'present' : 'malformed'
    } catch { /* Browser denied access. */ }
    try {
      namespace = this.store.getItem(alternateKey) === null ? 'alternate_absent' : 'alternate_present'
    } catch { /* Never use the alternate credential for authorization. */ }
    const record = this.read(CLAIM_DIAGNOSTIC_KEY)
    const persisted = claimCodes.find(code => code === record)
    return [this.paymentMode, storage, namespace,
      this.unsavedClaimCode ? 'memory_only' : persisted ? 'saved' : 'no_record',
      this.unsavedClaimCode ?? persisted ?? 'unknown'].join(' / ')
  }
  private async request(path: string, body?: unknown, headers?: Record<string, string>, timeout = 10000) {
    // Native browser fetch must receive Window, not the BuyerClient instance.
    const response = await this.fetcher.call(globalThis, this.base + path, { method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(timeout) })
    if (!response.ok) {
      let capacity = null
      if (path === '/access/devices' && response.status === 409) {
        const data = await response.json().catch(() => null)
        if (data?.code === 'device_limit') capacity = readCapacity(data.capacity)
      }
      throw new BuyerError(response.status, capacity)
    }
    return response.json()
  }
  private device(saved = this.read(DEVICE_KEY)): Device | null {
    try {
      const d = JSON.parse(saved || 'null')
      return d && typeof d.deviceId === 'string' && typeof d.credential === 'string' &&
        typeof d.expiresAt === 'string' && uuidPattern.test(d.deviceId) && tokenPattern.test(d.credential) &&
        Number.isFinite(Date.parse(d.expiresAt)) ? d : null
    } catch { return null }
  }
  private hasVerifiableDevice() {
    const device = this.device()
    return device !== null && Date.parse(device.expiresAt) > this.now()
  }
  private deny(message: string, authorization: AccessPresentation = 'free') {
    ++this.revision
    clearTimeout(this.expiryTimer)
    this.update({ full: false, deviceManagement: null, authorization, message })
  }
  async start(claim: string | null = null) {
    if (this.booted) return
    this.booted = true
    if (claim) await this.acceptClaim(claim)
    else await this.revalidate()
    if (this.state.orderId) await this.refreshOrder()
  }
  revalidateInBackground() {
    if (this.checkingRevision !== this.revision) return this.revalidate()
  }

  async revalidate(explicit = false): Promise<DeviceCheck> {
    const rev = ++this.revision
    clearTimeout(this.expiryTimer)
    let saved: string | null
    try { saved = this.store.getItem(this.storageKey(DEVICE_KEY)) }
    catch {
      this.update({ full: false, deviceManagement: null, authorization: 'free', message: 'storage_unavailable' })
      return { attempted: false, result: 'storage_unavailable' }
    }
    const d = this.device(saved)
    if (!d) {
      const previous = this.state.message
      const message = ['device_missing', 'denied', 'expired', 'link_expired', 'device_limit', 'claim_sent'].includes(previous)
        ? previous : explicit ? 'device_missing' : 'free'
      const result = saved === null ? 'device_missing' : 'device_malformed'
      this.update({ full: false, deviceManagement: null, authorization: 'free', message: explicit && result === 'device_malformed' ? result : message })
      const history = explicit ? this.read(DEVICE_HISTORY_KEY) : null
      return { attempted: false, result,
        ...(history === 'stored' || history === 'removed_after_denial' ? { storageHistory: history } : {}) }
    }
    this.update({ full: false, deviceManagement: null, authorization: 'verifying', message: 'checking' }) // Never trust a persisted flag or a cached authorization.
    if (Date.parse(d.expiresAt) <= this.now()) { this.update({ authorization: 'free', message: 'expired' }); return { attempted: false, result: 'expired' } }
    const headers = { Authorization: 'Bearer ' + d.credential, 'X-Device-Id': d.deviceId }
    this.checkingRevision = rev
    try {
      const data = await this.request('/access/status', undefined, headers).catch(async error => {
        const retryable = error instanceof BuyerError ? [502, 503, 504].includes(error.status)
          : error instanceof TypeError || error instanceof SyntaxError
            || (error instanceof DOMException && error.name === 'TimeoutError')
        if (!retryable) throw error
        await new Promise(resolve => setTimeout(resolve, 500))
        if (rev !== this.revision || this.read(DEVICE_KEY) !== saved) throw error
        return this.request('/access/status', undefined, headers, 25000)
      })
      if (rev !== this.revision) return { attempted: true, result: 'interrupted' }
      if (this.read(DEVICE_KEY) !== saved) return { ...await this.revalidate(explicit), attempted: true }
      const expiry = Date.parse(data.credential_expires_at)
      if (data.status !== 'active' || data.product_code !== PRODUCT || !Number.isFinite(expiry) || expiry <= this.now()) throw new Error('Unexpected access response')
      this.remove(DEVICE_LIMIT_KEY)
      this.update({ full: true, deviceLimit: null, deviceManagement: readDeviceManagement(data.device_management), authorization: 'full', message: 'active' })
      clearTimeout(this.expiryTimer)
      this.expiryTimer = setTimeout(() => { this.deny('expired') }, Math.min(expiry - this.now(), 2147483647))
      return { attempted: true, result: 'active' }
    } catch (error) {
      if (rev !== this.revision) return { attempted: true, result: 'interrupted' }
      if (this.read(DEVICE_KEY) !== saved) return { ...await this.revalidate(explicit), attempted: true }
      if (error instanceof BuyerError && [401, 403].includes(error.status)) {
        this.remove(DEVICE_KEY)
        try {
          if (this.store.getItem(this.storageKey(DEVICE_KEY)) === null) {
            this.rememberDeviceStorage('removed_after_denial')
            this.recordClaim('removed_after_denial')
          }
        } catch { /* removal could not be confirmed */ }
      }
      const result = error instanceof BuyerError && [401, 403].includes(error.status) ? 'denied' : 'unavailable'
      this.update({ full: false, deviceManagement: null, authorization: result === 'denied' ? 'free' : 'unavailable', message: result })
      return { attempted: true, result }
    } finally {
      if (this.checkingRevision === rev) this.checkingRevision = undefined
    }
  }
  async priceQuote(): Promise<PriceQuote | null> {
    try {
      const q = await this.request('/pricing')
      const count = q.first10_remaining
      if (![88, 99, 199].includes(q.amount) || q.currency !== 'TWD' ||
          !(count === null || (Number.isInteger(count) && count >= 0 && count <= 10)) ||
          (q.amount === 88 && !(count > 0)) || (q.amount === 99 && count !== null && count !== 0) ||
          (q.amount === 199 ? q.ends_at !== null || count !== null :
            typeof q.ends_at !== 'string' || !Number.isFinite(Date.parse(q.ends_at)))) return null
      return q
    } catch { return null }
  }
  async createOrder(email: string, confirmation: string) {
    if (this.state.busy) return
    if (!email.trim() || email.trim() !== confirmation.trim()) { this.update({ message: 'email_mismatch' }); return }
    this.update({ busy: true })
    try {
      const idempotency_key = await this.purchaseKey(email.trim())
      const data = await this.request('/orders', { email: email.trim(), idempotency_key })
      if (!uuidPattern.test(data.order_id) || !Number.isInteger(data.amount) || data.amount <= 0 || data.currency !== 'TWD' || !['pending', 'paid', 'expired', 'cancelled', 'refund_pending', 'refunded'].includes(data.status)) throw new Error()
      this.write(ORDER_KEY, data.order_id)
      this.update({ orderId: data.order_id, orderStatus: data.status, emailVerified: false, amount: data.amount, message: 'verify_email' })
      if (data.status !== 'pending') await this.refreshOrder()
    } catch { this.update({ message: 'unavailable' }) }
    finally { this.update({ busy: false }) }
  }
  async refreshOrder() {
    if (!this.state.orderId) return
    try {
      const data = await this.request('/orders/' + this.state.orderId + '/status')
      if (typeof data.email_verified !== 'boolean' || !['pending', 'expired', 'paid', 'refund_pending', 'refunded', 'cancelled'].includes(data.status)) throw new Error()
      this.update({ emailVerified: data.email_verified, orderStatus: data.status,
        amount: [88, 99, 199].includes(data.amount) && data.currency === 'TWD' ? data.amount : null,
        ...(this.state.full || !['free', 'verify_email', 'ready_checkout', 'pending', 'paid_claim', 'order_closed'].includes(this.state.message) ? {} : { message: data.status === 'paid' ? 'paid_claim' : data.email_verified && data.status === 'pending' ? 'ready_checkout' : data.status === 'pending' ? 'verify_email' : 'order_closed' }) })
    } catch { if (!this.state.full && ['free', 'verify_email', 'ready_checkout', 'pending', 'paid_claim', 'order_closed'].includes(this.state.message)) this.update({ message: 'unavailable' }) }
  }
  async checkout(): Promise<{ checkout_url: string; fields: Record<string, string> } | null> {
    if (this.state.busy || !this.state.orderId || this.state.amount === null) return null
    this.update({ busy: true })
    try {
      const data = await this.request('/orders/' + this.state.orderId + '/checkout', {})
      if (!isCheckoutDestination(data.checkout_url, this.paymentMode) || !data.fields || Object.values(data.fields).some(v => typeof v !== 'string') ||
          data.fields.TotalAmount !== String(this.state.amount) || data.fields.MerchantTradeNo === undefined || data.fields.CheckMacValue === undefined || 'HashKey' in data.fields || 'HashIV' in data.fields) throw new Error()
      // Checkout is only navigation; it never changes verified access.
      this.update({ message: 'pending' })
      return data
    } catch (error) { this.update({ message: error instanceof BuyerError && error.status === 409 ? 'verify_email' : 'unavailable' }); return null }
    finally { this.update({ busy: false }) }
  }
  async requestDeviceReleaseEmail(email: string) {
    if (this.state.busy || !email.trim()) return
    this.update({ busy: true })
    try {
      await this.request('/access/device-release/email-links', { email: email.trim() })
      this.update({ message: 'release_requested' })
    } catch {
      this.update({ message: 'release_unavailable' })
    } finally {
      this.update({ busy: false })
    }
  }
  async claimEmail(email: string) {
    this.update({ busy: true })
    try { await this.request('/access/email-links', { email: email.trim() }); this.update({ message: 'claim_sent' }) }
    catch { this.update({ message: 'unavailable' }) }
    finally { this.update({ busy: false }) }
  }
  private writeClaimCredential(saved: string) {
    try { this.write(DEVICE_KEY, saved) }
    catch {
      this.recordClaim('credential_write_failed')
      return false
    }
    let matches: boolean
    try { matches = this.store.getItem(this.storageKey(DEVICE_KEY)) === saved }
    catch {
      this.recordClaim('readback_failed')
      return false
    }
    this.recordClaim(matches ? 'stored' : 'readback_mismatch')
    return matches
  }
  async acceptClaim(proof: string) {
    this.deny('checking')
    if (!tokenPattern.test(proof)) {
      this.recordClaim('claim_invalid')
      this.update({ message: 'link_expired' })
      return
    }
    this.recordClaim('claim_received')
    this.update({ busy: true })
    try {
      let deviceId: string | null
      try {
        deviceId = this.device()?.deviceId ?? this.read(DEVICE_ID_KEY)
        if (!deviceId || !uuidPattern.test(deviceId)) deviceId = this.newId()
        this.write(DEVICE_ID_KEY, deviceId)
      } catch (error) {
        this.recordClaim('device_id_write_failed')
        throw error
      }
      this.recordClaim('registration_pending')
      const data = await this.request('/access/devices', { claim_session: proof, device_id: deviceId }).catch(error => {
        this.recordClaim(error instanceof BuyerError && [400, 401, 403, 409].includes(error.status)
          ? 'registration_rejected' : 'registration_unconfirmed')
        throw error
      })
      if (!tokenPattern.test(data?.device_credential) || Date.parse(data?.credential_expires_at) <= this.now() || !Number.isFinite(Date.parse(data?.credential_expires_at))) {
        this.recordClaim('response_invalid')
        throw new Error()
      }
      this.recordClaim('response_received')
      const saved = JSON.stringify({ deviceId, credential: data.device_credential, expiresAt: data.credential_expires_at })
      if (!this.writeClaimCredential(saved)) {
        this.update({ full: false, deviceManagement: null, authorization: 'free', message: 'storage_unavailable' })
        return
      }
      this.rememberDeviceStorage('stored')
      await this.revalidate()
      if (this.state.full) { this.remove(ORDER_KEY); this.update({ orderId: null, orderStatus: '', amount: null }) }
    } catch (error) {
      if (error instanceof BuyerError && error.status === 409) {
        const deviceLimit = {capacity: error.capacity}
        try { this.write(DEVICE_LIMIT_KEY, JSON.stringify({rejected: true, ...deviceLimit})) }
        catch { /* Keep the notice for the current page. */ }
        this.update({deviceLimit})
      }
      this.update({ full: false, deviceManagement: null, authorization: 'free', message: error instanceof BuyerError && error.status === 409 ? 'device_limit' :
        error instanceof BuyerError && [400, 401, 403].includes(error.status) ? 'link_expired' : 'unavailable' })
    } finally { this.update({ busy: false }) }
  }
  suspend() {
    if (this.hasVerifiableDevice()) this.deny('checking', 'unavailable')
    else this.deny(this.state.message)
  }
  dispose() { ++this.revision; clearTimeout(this.expiryTimer) }
}
