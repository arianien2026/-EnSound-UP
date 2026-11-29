import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const production = mode === 'production-site'
  return {
    plugins: [react()],
    base: production ? '/-EnSound-UP/' : '/EnSound-UP-dev/',
    define: {
      __ECPAY_STAGE_DESTINATION__: JSON.stringify(production ? null : 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5'),
      __ECPAY_PRODUCTION_DESTINATION__: JSON.stringify(production ? 'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5' : null),
    },
  }
})
