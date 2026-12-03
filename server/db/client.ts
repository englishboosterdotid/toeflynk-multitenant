import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { config } from '../config'
import * as schema from './schema'

const globalForDb = globalThis as unknown as { __toeflynkSql?: ReturnType<typeof postgres> }

export const sql =
  globalForDb.__toeflynkSql ??
  postgres(config.databaseUrl, {
    max: config.isProd ? 10 : 4,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
  })

if (!config.isProd) globalForDb.__toeflynkSql = sql

export const db = drizzle(sql, { schema })
export { schema }
