import { customAlphabet } from 'nanoid'

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
const nano = customAlphabet(alphabet, 16)
const short = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 10)

export const newId = (prefix: string) => `${prefix}_${nano()}`
export const newCode = () => short()
export const newToken = () => `${nano()}${nano()}`
