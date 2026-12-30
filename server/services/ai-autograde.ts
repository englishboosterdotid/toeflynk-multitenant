/**
 * Nilai esai otomatis dengan AI saat peserta mengumpulkan ujian.
 *
 * Opsional per tenant (`tenant_ai_settings.auto_grade`). Hanya berjalan bila
 * konfigurasi AI efektif (kunci tenant atau fallback env). Bila AI gagal untuk
 * suatu butir, butir itu dibiarkan kosong sehingga tetap menunggu penilaian guru
 * — auto-grade tidak pernah memblokir pengumpulan ujian.
 */
import { and, asc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { answers as answersTable, attemptEvents, attemptItems, attempts, questionBank, tenants } from '../db/schema'
import { newId } from '../lib/ids'
import { recordAudit } from './audit'
import { AiGraderError, gradeWithProvider, isAiConfigured } from './ai-grader'
import { getTenantAiRow, resolveTenantAiConfig, tenantAiQuota } from './ai-settings'

export interface AutoGradeResult {
  skipped: 'not_found' | 'not_pending' | 'disabled' | 'not_configured' | null
  graded: number
  failed: number
  quotaStopped: boolean
}

/**
 * Jalankan auto-grade untuk attempt berstatus `submitted` (menunggu nilai manual).
 * `finalize` dipanggil setelah ada butir yang berhasil dinilai agar skor total,
 * status attempt, dan sertifikat dihitung ulang.
 */
export async function autoGradeAttempt(
  attemptId: string,
  finalize?: (attemptId: string) => Promise<unknown>,
): Promise<AutoGradeResult> {
  const result: AutoGradeResult = { skipped: null, graded: 0, failed: 0, quotaStopped: false }

  const [attempt] = await db.select().from(attempts).where(eq(attempts.id, attemptId)).limit(1)
  if (!attempt) return { ...result, skipped: 'not_found' }
  if (attempt.status !== 'submitted') return { ...result, skipped: 'not_pending' }

  const row = await getTenantAiRow(attempt.tenantId)
  if (!row?.autoGrade) return { ...result, skipped: 'disabled' }

  const { config: aiConfig, source } = await resolveTenantAiConfig(attempt.tenantId)
  if (!isAiConfigured(aiConfig)) return { ...result, skipped: 'not_configured' }

  const [tenant] = await db
    .select({ locale: tenants.defaultLocale })
    .from(tenants)
    .where(eq(tenants.id, attempt.tenantId))
    .limit(1)
  const language = tenant?.locale === 'en' ? 'en' : 'id'

  const items = await db
    .select({ item: attemptItems, question: questionBank, answer: answersTable })
    .from(attemptItems)
    .innerJoin(questionBank, eq(questionBank.id, attemptItems.questionId))
    .leftJoin(answersTable, eq(answersTable.attemptItemId, attemptItems.id))
    .where(and(eq(attemptItems.attemptId, attemptId), eq(questionBank.type, 'essay')))
    .orderBy(asc(attemptItems.position))

  for (const { item, question, answer } of items) {
    // Sudah dinilai (guru/AI) atau kosong → biarkan.
    if (answer?.scoreRaw != null) continue
    const text = typeof answer?.responseJson?.text === 'string' ? answer.responseJson.text.trim() : ''
    if (!text) continue

    const quota = await tenantAiQuota(attempt.tenantId)
    if (quota.exceeded) {
      result.quotaStopped = true
      break
    }

    try {
      const suggestion = await gradeWithProvider(
        {
          stem: question.stem,
          instructions: question.explanation,
          rubric: answer?.rubricJson ?? null,
          answer: text,
          language,
        },
        aiConfig,
      )
      const scoreRaw = Math.round(suggestion.band * 10)
      const now = new Date()
      if (answer) {
        await db
          .update(answersTable)
          .set({ scoreRaw, gradedBy: 'ai', gradedAt: now })
          .where(eq(answersTable.id, answer.id))
      } else {
        await db.insert(answersTable).values({
          id: newId('ans'),
          attemptId,
          attemptItemId: item.id,
          questionId: item.questionId,
          responseJson: { text },
          scoreRaw,
          maxPoints: 10,
          gradedBy: 'ai',
          gradedAt: now,
        })
      }
      await db.insert(attemptEvents).values({
        id: newId('aev'),
        attemptId,
        type: 'ai_auto_grade',
        payloadJson: {
          itemId: item.id,
          band: suggestion.band,
          provider: suggestion.provider,
          model: suggestion.model,
          rationale: suggestion.rationale,
          source,
        },
      })
      await recordAudit({
        tenantId: attempt.tenantId,
        actorId: null,
        action: 'attempt.ai_auto_grade',
        entity: 'attempt',
        entityId: attemptId,
        after: {
          itemId: item.id,
          band: suggestion.band,
          provider: suggestion.provider,
          model: suggestion.model,
        },
      })
      result.graded += 1
    } catch (error) {
      result.failed += 1
      if (error instanceof AiGraderError) {
        console.error(`[ai-autograde] ${attemptId}: ${error.code} — ${error.message}`)
        // Gangguan provider/konfigurasi: hentikan sisa butir, jangan hammer API.
        if (error.code !== 'invalid_response') break
      } else {
        console.error('[ai-autograde]', error)
        break
      }
    }
  }

  if (result.graded > 0 && finalize) {
    try {
      await finalize(attemptId)
    } catch (error) {
      console.error('[ai-autograde] finalize gagal:', error)
    }
  }

  return result
}
