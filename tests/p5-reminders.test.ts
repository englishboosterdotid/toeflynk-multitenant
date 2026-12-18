import { describe, expect, test } from 'bun:test'
import { shouldRemindExamStart } from '../server/services/exam-reminders'

describe('pengingat jadwal ujian', () => {
  const now = new Date('2026-12-18T08:00:00Z')

  test('mengingatkan bila ujian dibuka dalam 65 menit ke depan', () => {
    expect(shouldRemindExamStart(new Date('2026-12-18T08:30:00Z'), now)).toBe(true)
    expect(shouldRemindExamStart(new Date('2026-12-18T09:05:00Z'), now)).toBe(true)
  })

  test('tidak mengingatkan bila terlalu jauh, sudah lewat, atau tanpa jadwal', () => {
    expect(shouldRemindExamStart(new Date('2026-12-18T09:06:00Z'), now)).toBe(false)
    expect(shouldRemindExamStart(new Date('2026-12-18T07:59:00Z'), now)).toBe(false)
    expect(shouldRemindExamStart(now, now)).toBe(false)
    expect(shouldRemindExamStart(null, now)).toBe(false)
  })
})
