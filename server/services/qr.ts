import QRCode from 'qrcode'
import { config } from '../config'

export async function qrDataUrl(text: string) {
  return QRCode.toDataURL(text, { width: 512, margin: 1, errorCorrectionLevel: 'M' })
}

export async function qrPngBuffer(text: string) {
  return QRCode.toBuffer(text, { width: 512, margin: 1, errorCorrectionLevel: 'M' })
}

export function verifyUrl(code: string) {
  return `${config.publicBaseUrl}/v/${code}`
}
