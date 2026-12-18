/**
 * Buat pasangan kunci VAPID untuk Web Push (PWA).
 * Pemakaian: bun run push:keys  → salin hasilnya ke .env
 */
import * as webpushNs from 'web-push'

const webpush: typeof import('web-push') = ((webpushNs as any).default ?? webpushNs) as typeof import('web-push')
const keys = webpush.generateVAPIDKeys()
console.log('# Salin ke .env (rahasia — jangan di-commit)')
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`)
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`)
console.log('VAPID_SUBJECT=mailto:support@toeflynk.id')
