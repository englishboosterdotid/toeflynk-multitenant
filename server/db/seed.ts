import { eq, sql } from 'drizzle-orm'
import { db, sql as pg } from './client'
import * as s from './schema'
import { defaultSiteDocument } from '../../shared/blocks'
import { hashPassword } from '../lib/password'
import { newCode, newId } from '../lib/ids'
import { signPayload } from '../services/certificate'
import { ITP_FULL_RAW, itpMap, toeicMap } from '../services/conversion'
import { patchBlog } from './patch-blog'
import { patchMarlins } from './patch-marlins'
import type { ExamType, Option } from '../../shared/types'

const PASSWORD = 'Demo1234!'

const FAMILIES: { code: string; examType: ExamType; skill: any; name: string }[] = [
  { code: 'itp.listening.short', examType: 'toefl_itp', skill: 'listening', name: 'Listening Part A — Short Conversations' },
  { code: 'itp.listening.long', examType: 'toefl_itp', skill: 'listening', name: 'Listening Part B — Longer Conversations' },
  { code: 'itp.listening.talk', examType: 'toefl_itp', skill: 'listening', name: 'Listening Part C — Talks' },
  { code: 'itp.structure.completion', examType: 'toefl_itp', skill: 'structure', name: 'Structure — Sentence Completion' },
  { code: 'itp.structure.written', examType: 'toefl_itp', skill: 'structure', name: 'Written Expression' },
  { code: 'itp.reading.passage', examType: 'toefl_itp', skill: 'reading', name: 'Reading Comprehension' },
  { code: 'toeic.listening.photo', examType: 'toeic_lr', skill: 'listening', name: 'Part 1 — Photographs' },
  { code: 'toeic.listening.response', examType: 'toeic_lr', skill: 'listening', name: 'Part 2 — Question Response' },
  { code: 'toeic.listening.conversation', examType: 'toeic_lr', skill: 'listening', name: 'Part 3 — Conversations' },
  { code: 'toeic.listening.talk', examType: 'toeic_lr', skill: 'listening', name: 'Part 4 — Talks' },
  { code: 'toeic.reading.sentence', examType: 'toeic_lr', skill: 'reading', name: 'Part 5 — Incomplete Sentences' },
  { code: 'toeic.reading.text', examType: 'toeic_lr', skill: 'reading', name: 'Part 6 — Text Completion' },
  { code: 'toeic.reading.comprehension', examType: 'toeic_lr', skill: 'reading', name: 'Part 7 — Reading Comprehension' },
  { code: 'ielts.listening.part1', examType: 'ielts_academic', skill: 'listening', name: 'Listening Part 1 — Everyday Conversation' },
  { code: 'ielts.listening.part2', examType: 'ielts_academic', skill: 'listening', name: 'Listening Part 2 — Everyday Monologue' },
  { code: 'ielts.listening.part3', examType: 'ielts_academic', skill: 'listening', name: 'Listening Part 3 — Academic Discussion' },
  { code: 'ielts.listening.part4', examType: 'ielts_academic', skill: 'listening', name: 'Listening Part 4 — Academic Lecture' },
  { code: 'ielts.reading.passage', examType: 'ielts_academic', skill: 'reading', name: 'Reading — Academic Passages' },
  { code: 'ielts.writing.task1', examType: 'ielts_academic', skill: 'writing', name: 'Writing Task 1 — Report' },
  { code: 'ielts.writing.task2', examType: 'ielts_academic', skill: 'writing', name: 'Writing Task 2 — Essay' },
  { code: 'ielts.speaking.part1', examType: 'ielts_academic', skill: 'speaking', name: 'Speaking Part 1 — Introduction' },
  { code: 'ielts.speaking.part2', examType: 'ielts_academic', skill: 'speaking', name: 'Speaking Part 2 — Cue Card' },
  { code: 'ielts.speaking.part3', examType: 'ielts_academic', skill: 'speaking', name: 'Speaking Part 3 — Discussion' },
]

function optionsFor(correctIndex = 0): { options: Option[]; correct: string[] } {
  const keys = ['A', 'B', 'C', 'D']
  const texts = [
    'pilihan yang paling tepat secara tata bahasa',
    'pilihan yang tidak sesuai konteks kalimat',
    'pilihan yang salah karena bentuk kata',
    'pilihan yang tidak lengkap',
  ]
  return {
    options: keys.map((key, i) => ({ key, text: `${key}. ${texts[(i + correctIndex) % 4]}` })),
    correct: [keys[correctIndex]],
  }
}

const READING_PASSAGES = [
  {
    title: 'The Rise of Urban Farming',
    body: `Urban farming has grown rapidly in cities around the world. Residents convert rooftops, vacant lots, and schoolyards into productive gardens. Supporters argue that local food production reduces transport emissions, improves access to fresh produce, and strengthens community ties. Critics, however, point to contaminated soil, limited growing space, and the high cost of rooftop infrastructure. Many municipalities now offer tax incentives and training programs, hoping that small-scale agriculture can complement, rather than replace, conventional supply chains.`,
  },
  {
    title: 'Coral Reef Restoration',
    body: `Coral reefs support roughly a quarter of all marine species while covering less than one percent of the ocean floor. Warming water causes corals to expel the algae that provide both colour and nutrients, a process known as bleaching. Restoration projects now grow coral fragments in nurseries and transplant them onto damaged reefs. Scientists caution that transplantation cannot offset global emissions; it buys time, but only rapid decarbonisation can secure reefs in the long term.`,
  },
  {
    title: 'The Economics of Sleep',
    body: `Economists have begun treating sleep as a form of capital. Studies estimate that insufficient sleep costs national economies hundreds of billions of dollars annually through lost productivity, absenteeism, and workplace accidents. Later school start times and flexible work schedules have been shown to improve both sleep duration and output. The findings suggest that policies once considered personal matters have measurable public consequences.`,
  },
]

const CONVERSATIONS = [
  {
    title: 'Conversation: Library Card',
    body: `Student: Excuse me, I'd like to apply for a library card.
Librarian: Certainly. Do you have proof of address with you?
Student: I have my dormitory letter, will that work?
Librarian: Yes, that's fine. Fill in this form and I'll issue the card right away.`,
  },
  {
    title: 'Conversation: Missed Lecture',
    body: `Anna: Did you manage to attend Professor Lane's lecture yesterday?
Ben: No, my train was delayed by almost an hour.
Anna: You should ask him for the slides. He usually posts them online, but this week the system was down.`,
  },
  {
    title: 'Talk: Campus Orientation',
    body: `Welcome to the orientation session. Over the next two days you will tour the laboratories, meet your academic advisers, and complete your registration. Please keep your student identification card visible at all times. The health centre is located behind the main library and opens at eight in the morning.`,
  },
]

const TOEIC_TEXTS = [
  {
    title: 'Email: Schedule Change',
    body: `Subject: Change to Thursday meeting

Dear team,

The quarterly review originally scheduled for Thursday at 10 a.m. has been moved to Friday at 2 p.m. in Conference Room B. Please bring the updated sales figures. If you cannot attend, send your report to me by Thursday afternoon.

Regards,
Maya`,
  },
  {
    title: 'Notice: Office Maintenance',
    body: `NOTICE

The east elevator will be out of service from Monday to Wednesday for scheduled maintenance. Please use the west elevator or the stairs. We apologise for any inconvenience.`,
  },
]

async function clearAll() {
  const order = [
    s.certificates, s.answers, s.attemptItems, s.attemptGroups, s.attemptViolations, s.attemptEvents,
    s.attempts, s.entitlements, s.payments, s.orders, s.ledger, s.payouts, s.webhookEvents,
    s.siteRevisions, s.siteDocuments, s.packages, s.exams, s.templateParts, s.templateSections,
    s.examTemplates, s.questionBank, s.questionGroups, s.partFamilies, s.scoreBands, s.scoringProfiles,
    s.tenantMembers, s.tenants, s.sessions, s.passwordResets, s.uploads, s.auditLog, s.settings, s.users,
  ]
  for (const table of order) await db.delete(table)
}

export async function seed() {
  await clearAll()
  const passwordHash = await hashPassword(PASSWORD)
  const now = new Date()

  /* ----------------------------- akun ----------------------------- */
  const superId = newId('usr')
  const ownerA = newId('usr')
  const ownerB = newId('usr')
  await db.insert(s.users).values([
    { id: superId, email: 'super@toeflynk.id', passwordHash, name: 'Super Admin', isSuperadmin: true },
    { id: ownerA, email: 'owner@lpkcerdas.id', passwordHash, name: 'Rani Kusuma' },
    { id: ownerB, email: 'owner@briton.id', passwordHash, name: 'Daniel Pratama' },
  ])

  const tenantA = newId('tnt')
  const tenantB = newId('tnt')
  await db.insert(s.tenants).values([
    {
      id: tenantA, slug: 'lpkcerdas', name: 'LPK Cerdas', ownerUserId: ownerA,
      commissionBps: 500, balanceIdr: 0, defaultLocale: 'id',
      description: 'Lembaga pelatihan bahasa Inggris dengan program TOEFL, TOEIC, dan IELTS.',
      brandJson: { primary: '#1d4ed8', secondary: '#0f172a', accent: '#f59e0b', font: 'plus-jakarta', radius: 16, mode: 'light' },
      contactJson: { whatsapp: '6281234567890', email: 'halo@lpkcerdas.id', address: 'Jl. Merdeka 12, Bandung' },
    },
    {
      id: tenantB, slug: 'briton', name: 'Briton English', ownerUserId: ownerB,
      commissionBps: 700, balanceIdr: 0, defaultLocale: 'en',
      description: 'English test preparation centre for university admission and career development.',
      brandJson: { primary: '#0f766e', secondary: '#042f2e', accent: '#f97316', font: 'manrope', radius: 12, mode: 'light' },
      contactJson: { whatsapp: '6289876543210', email: 'hello@briton.id' },
    },
  ])

  await db.insert(s.tenantMembers).values([
    { id: newId('tmb'), tenantId: tenantA, userId: ownerA, role: 'owner' },
    { id: newId('tmb'), tenantId: tenantB, userId: ownerB, role: 'owner' },
  ])

  const studentIds = [newId('usr'), newId('usr'), newId('usr'), newId('usr'), newId('usr'), newId('usr')]
  const names = ['Ayu Lestari', 'Bagas Nugroho', 'Citra Halim', 'Dimas Saputra', 'Eka Putri', 'Fajar Ramadhan']
  await db.insert(s.users).values(
    studentIds.map((id, i) => ({
      id,
      email: `siswa${i + 1}@lpkcerdas.id`,
      passwordHash,
      name: names[i],
      phone: `62812000000${i}`,
    })),
  )
  await db.insert(s.tenantMembers).values(
    studentIds.map((id) => ({ id: newId('tmb'), tenantId: tenantA, userId: id, role: 'student' as const })),
  )

  /* --------------------------- scoring --------------------------- */
  const profileItp = newId('scp')
  const profileToeic = newId('scp')
  const profileIelts = newId('scp')
  await db.insert(s.scoringProfiles).values([
    { id: profileItp, examType: 'toefl_itp', name: 'TOEFL ITP (310–677)', configJson: { total: 'average*10' } },
    { id: profileToeic, examType: 'toeic_lr', name: 'TOEIC L&R (10–990)', configJson: { total: 'sum' } },
    { id: profileIelts, examType: 'ielts_academic', name: 'IELTS Academic (band 0–9)', configJson: { total: 'average-band' } },
  ])

  // Tabel konversi ITP & TOEIC (lookup, dikalibrasi untuk tes penuh).
  // `rawMax` = panjang tes penuh; attempt yang lebih pendek diproyeksikan dulu.
  const lookupBand = (
    profileId: string,
    partKey: string,
    rawMax: number,
    outMin: number,
    outMax: number,
    mapJson: Record<string, number>,
  ) => ({ id: newId('sbd'), profileId, partKey, level: 'section', rawMin: 0, rawMax, outMin, outMax, mode: 'lookup', mapJson })

  await db.insert(s.scoreBands).values([
    lookupBand(profileItp, 'listening', ITP_FULL_RAW.listening, 31, 68, itpMap('listening')),
    lookupBand(profileItp, 'structure', ITP_FULL_RAW.structure, 31, 68, itpMap('structure')),
    lookupBand(profileItp, 'reading', ITP_FULL_RAW.reading, 31, 68, itpMap('reading')),
    lookupBand(profileToeic, 'listening', 100, 5, 495, toeicMap('listening')),
    lookupBand(profileToeic, 'reading', 100, 5, 495, toeicMap('reading')),
  ])

  const ieltsMap: Record<string, number> = {}
  const ieltsTable: [number, number][] = [
    [40, 9], [39, 9], [38, 8.5], [37, 8.5], [36, 8], [35, 8], [34, 7.5], [33, 7.5], [32, 7.5],
    [31, 7], [30, 7], [29, 6.5], [28, 6.5], [27, 6.5], [26, 6.5], [25, 6], [24, 6], [23, 6],
    [22, 5.5], [21, 5.5], [20, 5.5], [19, 5.5], [18, 5.5], [17, 5], [16, 5], [15, 4.5], [14, 4.5],
    [13, 4.5], [12, 4], [11, 4], [10, 4], [9, 3.5], [8, 3.5], [7, 3], [6, 3], [5, 2.5], [4, 2.5],
    [3, 2], [2, 1.5], [1, 1], [0, 0],
  ]
  for (const [raw, bandValue] of ieltsTable) ieltsMap[String(raw)] = Math.round(bandValue * 10)

  await db.insert(s.scoreBands).values([
    { id: newId('sbd'), profileId: profileIelts, partKey: 'listening', level: 'section', rawMin: 0, rawMax: 40, outMin: 0, outMax: 90, mode: 'lookup', mapJson: ieltsMap },
    { id: newId('sbd'), profileId: profileIelts, partKey: 'reading', level: 'section', rawMin: 0, rawMax: 40, outMin: 0, outMax: 90, mode: 'lookup', mapJson: ieltsMap },
  ])

  /* -------------------------- families -------------------------- */
  const familyIds = new Map<string, string>()
  await db.insert(s.partFamilies).values(
    FAMILIES.map((f) => {
      const id = newId('fam')
      familyIds.set(f.code, id)
      return { id, ...f }
    }),
  )

  /* ------------------------- bank soal ------------------------- */
  const insertQuestions = async (
    code: string,
    count: number,
    groupId: string | null,
    make: (index: number) => { stem: string; options: Option[]; correct: string[]; type?: any; explanation?: string },
  ) => {
    const familyId = familyIds.get(code)!
    await db.insert(s.questionBank).values(
      Array.from({ length: count }).map((_, i) => {
        const q = make(i)
        return {
          id: newId('qst'),
          familyId,
          groupId,
          type: q.type ?? 'mc',
          stem: q.stem,
          optionsJson: q.options,
          correctJson: q.correct,
          difficulty: i % 3 === 0 ? 'easy' : i % 3 === 1 ? 'medium' : 'hard',
          explanation: q.explanation ?? null,
          tags: [],
        }
      }),
    )
  }

  // Listening: short conversations
  await insertQuestions('itp.listening.short', 10, null, (i) => ({
    stem: `Part A — Conversation ${i + 1}: What does the woman suggest the man do?`,
    ...optionsFor(i % 4),
    explanation: 'Fokus pada kata kerja yang digunakan penutur kedua.',
  }))
  await insertQuestions('itp.structure.completion', 8, null, (i) => ({
    stem: `Structure ${i + 1}: The committee decided ___ the proposal until next month.`,
    ...optionsFor(i % 4),
  }))
  await insertQuestions('itp.structure.written', 8, null, (i) => ({
    stem: `Written Expression ${i + 1}: Identify the incorrect part — "The number of students (A) who applies (B) for the scholarship (C) have increased (D)."`,
    ...optionsFor(i % 4),
  }))

  for (const [idx, conv] of CONVERSATIONS.entries()) {
    const groupId = newId('grp')
    await db.insert(s.questionGroups).values({
      id: groupId,
      familyId: familyIds.get(idx === 2 ? 'itp.listening.talk' : 'itp.listening.long')!,
      title: conv.title,
      body: conv.body,
      position: idx,
    })
    await insertQuestions(idx === 2 ? 'itp.listening.talk' : 'itp.listening.long', 4, groupId, (i) => ({
      stem: `${conv.title} — Question ${i + 1}: What is the main topic of the conversation?`,
      ...optionsFor((i + idx) % 4),
    }))
  }

  for (const [idx, passage] of READING_PASSAGES.entries()) {
    const groupId = newId('grp')
    await db.insert(s.questionGroups).values({
      id: groupId,
      familyId: familyIds.get(idx === 0 ? 'itp.reading.passage' : idx === 1 ? 'toeic.reading.comprehension' : 'ielts.reading.passage')!,
      title: passage.title,
      body: passage.body,
      position: idx,
    })
    await insertQuestions(
      idx === 0 ? 'itp.reading.passage' : idx === 1 ? 'toeic.reading.comprehension' : 'ielts.reading.passage',
      5,
      groupId,
      (i) => ({
        stem: `${passage.title} — Question ${i + 1}: According to the passage, which statement is true?`,
        ...optionsFor((i + 1) % 4),
      }),
    )
  }

  // TOEIC listening
  await insertQuestions('toeic.listening.photo', 6, null, (i) => ({
    stem: `Part 1 — Photograph ${i + 1}: Which statement best describes the picture?`,
    ...optionsFor(i % 4),
  }))
  await insertQuestions('toeic.listening.response', 8, null, (i) => ({
    stem: `Part 2 — Question ${i + 1}: "Where is the nearest station?"`,
    ...optionsFor((i + 2) % 4),
  }))
  const toeicConvGroup = newId('grp')
  await db.insert(s.questionGroups).values({
    id: toeicConvGroup,
    familyId: familyIds.get('toeic.listening.conversation')!,
    title: 'Conversation: Project Deadline',
    body: CONVERSATIONS[1].body,
    position: 0,
  })
  await insertQuestions('toeic.listening.conversation', 6, toeicConvGroup, (i) => ({
    stem: `Part 3 — Question ${i + 1}: What are the speakers discussing?`,
    ...optionsFor(i % 4),
  }))

  const toeicTalkGroup = newId('grp')
  await db.insert(s.questionGroups).values({
    id: toeicTalkGroup,
    familyId: familyIds.get('toeic.listening.talk')!,
    title: 'Talk: Orientation Announcement',
    body: CONVERSATIONS[2].body,
    position: 0,
  })
  await insertQuestions('toeic.listening.talk', 6, toeicTalkGroup, (i) => ({
    stem: `Part 4 — Question ${i + 1}: What is the purpose of the announcement?`,
    ...optionsFor((i + 1) % 4),
  }))

  await insertQuestions('toeic.reading.sentence', 8, null, (i) => ({
    stem: `Part 5 — Question ${i + 1}: The manager asked the team to ___ the report by Friday.`,
    ...optionsFor(i % 4),
  }))

  for (const [idx, text] of TOEIC_TEXTS.entries()) {
    const groupId = newId('grp')
    await db.insert(s.questionGroups).values({
      id: groupId,
      familyId: familyIds.get('toeic.reading.text')!,
      title: text.title,
      body: text.body,
      position: idx,
    })
    await insertQuestions('toeic.reading.text', 4, groupId, (i) => ({
      stem: `${text.title} — Question ${i + 1}: What is the purpose of this document?`,
      ...optionsFor((i + 2) % 4),
    }))
  }

  // IELTS listening
  const ieltsListening = [
    { code: 'ielts.listening.part1', title: 'Part 1 — Booking a Course', body: CONVERSATIONS[0].body, mode: 'conversation' },
    { code: 'ielts.listening.part2', title: 'Part 2 — Campus Tour', body: CONVERSATIONS[2].body, mode: 'talk' },
    { code: 'ielts.listening.part3', title: 'Part 3 — Tutorial Discussion', body: CONVERSATIONS[1].body, mode: 'conversation' },
    { code: 'ielts.listening.part4', title: 'Part 4 — Lecture on Sleep', body: READING_PASSAGES[2].body, mode: 'talk' },
  ]
  for (const [idx, part] of ieltsListening.entries()) {
    const groupId = newId('grp')
    await db.insert(s.questionGroups).values({
      id: groupId,
      familyId: familyIds.get(part.code)!,
      title: part.title,
      body: part.body,
      position: idx,
    })
    await insertQuestions(part.code, 6, groupId, (i) => ({
      stem: `${part.title} — Question ${i + 1}: Choose the correct answer based on the recording.`,
      ...optionsFor((i + idx) % 4),
    }))
  }

  // IELTS writing & speaking (manual)
  await insertQuestions('ielts.writing.task1', 2, null, (i) => ({
    type: 'essay',
    stem: i === 0
      ? 'Task 1: The chart below shows the percentage of households with internet access in four countries between 2000 and 2020. Summarise the information by selecting and reporting the main features (min. 150 words).'
      : 'Task 1: The diagram illustrates the process of recycling plastic bottles. Summarise the information (min. 150 words).',
    options: [],
    correct: [],
  }))
  await insertQuestions('ielts.writing.task2', 2, null, (i) => ({
    type: 'essay',
    stem: i === 0
      ? 'Task 2: Some people believe that university education should be free for everyone. To what extent do you agree or disagree? (min. 250 words)'
      : 'Task 2: Discuss the advantages and disadvantages of working from home. (min. 250 words)',
    options: [],
    correct: [],
  }))
  await insertQuestions('ielts.speaking.part1', 2, null, (i) => ({
    type: 'speaking',
    stem: i === 0
      ? 'Part 1: Let\'s talk about your hometown. Where is it, and what do you like most about it?'
      : 'Part 1: Do you prefer studying in the morning or in the evening? Why?',
    options: [],
    correct: [],
  }))
  await insertQuestions('ielts.speaking.part2', 2, null, () => ({
    type: 'speaking',
    stem: 'Part 2: Describe a skill you learned recently. You should say what it is, how you learned it, and why it is useful. (1–2 minutes)',
    options: [],
    correct: [],
  }))
  await insertQuestions('ielts.speaking.part3', 2, null, () => ({
    type: 'speaking',
    stem: 'Part 3: Do you think schools should teach practical skills alongside academic subjects? Why?',
    options: [],
    correct: [],
  }))

  /* ------------------------- templates ------------------------- */
  const makeTemplate = async (params: {
    examType: ExamType
    name: string
    status: 'active' | 'draft'
    scoringProfileId: string
    sections: {
      skill: any
      durationMin: number
      instructions?: string
      parts: { code: string; questionCount?: number; groupMode?: string; groupCount?: number; questionsPerGroup?: number; poolMin?: number; audioMode?: string }[]
    }[]
  }) => {
    const [maxRow] = await db
      .select({ v: sql<number>`coalesce(max(version),0)::int` })
      .from(s.examTemplates)
      .where(eq(s.examTemplates.examType, params.examType))
    const templateId = newId('tpl')
    await db.insert(s.examTemplates).values({
      id: templateId,
      examType: params.examType,
      name: params.name,
      version: (maxRow?.v ?? 0) + 1,
      status: params.status,
      scoringProfileId: params.scoringProfileId,
      publishedAt: params.status === 'active' ? now : null,
      settingsJson: { shuffleQuestions: true, shuffleOptions: true, allowBack: false, maxViolations: 5, showResult: true, excludeLastAttempts: 3 },
    })

    for (const [i, section] of params.sections.entries()) {
      const sectionId = newId('sec')
      await db.insert(s.templateSections).values({
        id: sectionId,
        templateId,
        skill: section.skill,
        position: i,
        durationMin: section.durationMin,
        instructions: section.instructions,
      })
      for (const [j, part] of section.parts.entries()) {
        await db.insert(s.templateParts).values({
          id: newId('prt'),
          sectionId,
          familyId: familyIds.get(part.code)!,
          position: j,
          questionCount: part.questionCount ?? 0,
          groupMode: part.groupMode ?? 'single',
          groupCount: part.groupCount ?? 0,
          questionsPerGroup: part.questionsPerGroup ?? 0,
          audioMode: part.audioMode ?? 'per_question',
          poolMin: part.poolMin ?? 0,
          onShortfall: 'fail',
        })
      }
    }
    return templateId
  }

  const itpMini = await makeTemplate({
    examType: 'toefl_itp',
    name: 'TOEFL ITP — Simulasi Mini',
    status: 'active',
    scoringProfileId: profileItp,
    sections: [
      { skill: 'listening', durationMin: 8, parts: [
        { code: 'itp.listening.short', questionCount: 6, audioMode: 'per_question' },
        { code: 'itp.listening.long', groupMode: 'conversation', groupCount: 1, questionsPerGroup: 2, audioMode: 'per_group' },
        { code: 'itp.listening.talk', groupMode: 'talk', groupCount: 1, questionsPerGroup: 2, audioMode: 'per_group' },
      ] },
      { skill: 'structure', durationMin: 5, parts: [
        { code: 'itp.structure.completion', questionCount: 3 },
        { code: 'itp.structure.written', questionCount: 3 },
      ] },
      { skill: 'reading', durationMin: 10, parts: [
        { code: 'itp.reading.passage', groupMode: 'passage', groupCount: 1, questionsPerGroup: 5, audioMode: 'section' },
      ] },
    ],
  })

  await makeTemplate({
    examType: 'toefl_itp',
    name: 'TOEFL ITP — Format Lengkap',
    status: 'draft',
    scoringProfileId: profileItp,
    sections: [
      { skill: 'listening', durationMin: 35, parts: [
        { code: 'itp.listening.short', questionCount: 30, poolMin: 120 },
        { code: 'itp.listening.long', groupMode: 'conversation', groupCount: 2, questionsPerGroup: 4, poolMin: 16 },
        { code: 'itp.listening.talk', groupMode: 'talk', groupCount: 3, questionsPerGroup: 4, poolMin: 24 },
      ] },
      { skill: 'structure', durationMin: 25, parts: [
        { code: 'itp.structure.completion', questionCount: 15, poolMin: 60 },
        { code: 'itp.structure.written', questionCount: 25, poolMin: 100 },
      ] },
      { skill: 'reading', durationMin: 55, parts: [
        { code: 'itp.reading.passage', groupMode: 'passage', groupCount: 5, questionsPerGroup: 10, poolMin: 100 },
      ] },
    ],
  })

  const toeicMini = await makeTemplate({
    examType: 'toeic_lr',
    name: 'TOEIC L&R — Simulasi Mini',
    status: 'active',
    scoringProfileId: profileToeic,
    sections: [
      { skill: 'listening', durationMin: 10, parts: [
        { code: 'toeic.listening.photo', questionCount: 3 },
        { code: 'toeic.listening.response', questionCount: 4 },
        { code: 'toeic.listening.conversation', groupMode: 'conversation', groupCount: 1, questionsPerGroup: 3, audioMode: 'per_group' },
        { code: 'toeic.listening.talk', groupMode: 'talk', groupCount: 1, questionsPerGroup: 3, audioMode: 'per_group' },
      ] },
      { skill: 'reading', durationMin: 12, parts: [
        { code: 'toeic.reading.sentence', questionCount: 3 },
        { code: 'toeic.reading.text', groupMode: 'passage', groupCount: 1, questionsPerGroup: 3 },
        { code: 'toeic.reading.comprehension', groupMode: 'passage', groupCount: 1, questionsPerGroup: 4 },
      ] },
    ],
  })

  await makeTemplate({
    examType: 'toeic_lr',
    name: 'TOEIC L&R — Format Lengkap',
    status: 'draft',
    scoringProfileId: profileToeic,
    sections: [
      { skill: 'listening', durationMin: 45, parts: [
        { code: 'toeic.listening.photo', questionCount: 6, poolMin: 24 },
        { code: 'toeic.listening.response', questionCount: 25, poolMin: 100 },
        { code: 'toeic.listening.conversation', groupMode: 'conversation', groupCount: 13, questionsPerGroup: 3, poolMin: 200 },
        { code: 'toeic.listening.talk', groupMode: 'talk', groupCount: 10, questionsPerGroup: 3, poolMin: 150 },
      ] },
      { skill: 'reading', durationMin: 75, parts: [
        { code: 'toeic.reading.sentence', questionCount: 30, poolMin: 120 },
        { code: 'toeic.reading.text', groupMode: 'passage', groupCount: 4, questionsPerGroup: 4, poolMin: 64 },
        { code: 'toeic.reading.comprehension', groupMode: 'passage', groupCount: 15, questionsPerGroup: 4, poolMin: 240 },
      ] },
    ],
  })

  const ieltsMini = await makeTemplate({
    examType: 'ielts_academic',
    name: 'IELTS Academic — Simulasi Mini',
    status: 'active',
    scoringProfileId: profileIelts,
    sections: [
      { skill: 'listening', durationMin: 12, parts: [
        { code: 'ielts.listening.part1', groupMode: 'conversation', groupCount: 1, questionsPerGroup: 4, audioMode: 'per_group' },
        { code: 'ielts.listening.part2', groupMode: 'talk', groupCount: 1, questionsPerGroup: 4, audioMode: 'per_group' },
        { code: 'ielts.listening.part3', groupMode: 'conversation', groupCount: 1, questionsPerGroup: 4, audioMode: 'per_group' },
        { code: 'ielts.listening.part4', groupMode: 'talk', groupCount: 1, questionsPerGroup: 4, audioMode: 'per_group' },
      ] },
      { skill: 'reading', durationMin: 15, parts: [
        { code: 'ielts.reading.passage', groupMode: 'passage', groupCount: 1, questionsPerGroup: 5 },
      ] },
      { skill: 'writing', durationMin: 20, parts: [
        { code: 'ielts.writing.task1', questionCount: 1 },
        { code: 'ielts.writing.task2', questionCount: 1 },
      ] },
      { skill: 'speaking', durationMin: 8, parts: [
        { code: 'ielts.speaking.part1', questionCount: 1 },
        { code: 'ielts.speaking.part2', questionCount: 1 },
      ] },
    ],
  })

  /* ------------------------ Marlins (Seafarers) ------------------------ */
  await patchMarlins()
  await patchBlog()

  /* --------------------------- offering --------------------------- */
  const examA = newId('exm')
  const examA2 = newId('exm')
  const examA3 = newId('exm')
  const examB = newId('exm')
  await db.insert(s.exams).values([
    { id: examA, tenantId: tenantA, templateVersionId: itpMini, examType: 'toefl_itp', title: 'TOEFL ITP Simulation Test', description: 'Simulasi lengkap dengan format resmi.' },
    { id: examA2, tenantId: tenantA, templateVersionId: toeicMini, examType: 'toeic_lr', title: 'TOEIC Listening & Reading Test' },
    { id: examA3, tenantId: tenantA, templateVersionId: ieltsMini, examType: 'ielts_academic', title: 'IELTS Academic Simulation' },
    { id: examB, tenantId: tenantB, templateVersionId: itpMini, examType: 'toefl_itp', title: 'TOEFL ITP Placement Test' },
  ])

  const pkgA1 = newId('pkg')
  const pkgA2 = newId('pkg')
  const pkgA3 = newId('pkg')
  const pkgB1 = newId('pkg')
  await db.insert(s.packages).values([
    { id: pkgA1, tenantId: tenantA, examId: examA, examType: 'toefl_itp', name: 'TOEFL ITP — 1 Percobaan', priceIdr: 75000, durationDays: 30, attemptLimit: 1, featuresJson: ['1x simulasi penuh', 'Skor otomatis', 'Sertifikat digital'], sort: 1 },
    { id: pkgA2, tenantId: tenantA, examId: examA, examType: 'toefl_itp', name: 'TOEFL ITP — 3 Percobaan', priceIdr: 150000, durationDays: 60, attemptLimit: 3, featuresJson: ['3x simulasi', 'Analisis per section', 'Sertifikat digital'], sort: 2 },
    { id: pkgA3, tenantId: tenantA, examId: examA3, examType: 'ielts_academic', name: 'IELTS Academic Simulation', priceIdr: 250000, durationDays: 30, attemptLimit: 1, featuresJson: ['Listening & Reading', 'Writing dinilai pengajar', 'Sertifikat digital'], sort: 3 },
    { id: pkgB1, tenantId: tenantB, examId: examB, examType: 'toefl_itp', name: 'TOEFL ITP Trial', priceIdr: 50000, durationDays: 14, attemptLimit: 1, featuresJson: ['1 simulation', 'Instant score'], sort: 1 },
  ])

  /* ------------------------ website builder ------------------------ */
  await db.insert(s.siteDocuments).values([
    {
      id: newId('doc'), tenantId: tenantA,
      draftJson: defaultSiteDocument('LPK Cerdas'),
      publishedJson: defaultSiteDocument('LPK Cerdas'),
      version: 1, publishedAt: now,
    },
    {
      id: newId('doc'), tenantId: tenantB,
      draftJson: defaultSiteDocument('Briton English'),
      publishedJson: defaultSiteDocument('Briton English'),
      version: 1, publishedAt: now,
    },
  ])

  /* --------------------------- transaksi --------------------------- */
  const orderId = newId('ord')
  const invoiceNo = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-000001`
  await db.insert(s.orders).values({
    id: orderId, invoiceNo, tenantId: tenantA, userId: studentIds[0], packageId: pkgA1,
    amountIdr: 75000, commissionBps: 500, commissionIdr: 3750, resellerNetIdr: 71250,
    status: 'fulfilled', provider: 'mock', providerRef: `MOCK-${invoiceNo}`, paidAt: now,
    expiresAt: new Date(now.getTime() + 86400000),
  })
  await db.insert(s.payments).values({
    id: newId('pay'), orderId, provider: 'mock', providerTxnId: `MOCK-${invoiceNo}`,
    method: 'mock', amountIdr: 75000, status: 'paid',
  })
  await db.update(s.tenants).set({ balanceIdr: 71250 }).where(eq(s.tenants.id, tenantA))
  await db.insert(s.ledger).values({
    id: newId('led'), tenantId: tenantA, type: 'sale', orderId, amountIdr: 71250,
    balanceAfter: 71250, memo: 'Penjualan TOEFL ITP — 1 Percobaan',
  })
  await db.insert(s.entitlements).values({
    id: newId('ent'), tenantId: tenantA, userId: studentIds[0], packageId: pkgA1, examId: examA,
    orderId, examType: 'toefl_itp', attemptsTotal: 1, attemptsUsed: 1,
    startsAt: now, expiresAt: new Date(now.getTime() + 30 * 86400000), status: 'active',
  })
  await db.insert(s.payouts).values({
    id: newId('pyt'), tenantId: tenantA, amountIdr: 50000, method: 'bank_transfer',
    accountJson: { bank: 'BCA', number: '1234567890', holder: 'Rani Kusuma' },
    status: 'pending', requestedBy: ownerA,
  })

  /* ------------------- attempt + sertifikat demo ------------------- */
  const certSeeds = [
    { userId: studentIds[1], name: names[1], score: 587, serial: 'TLK-2026-000001', revoked: false },
    { userId: studentIds[2], name: names[2], score: 523, serial: 'TLK-2026-000002', revoked: true },
  ]
  for (const item of certSeeds) {
    const attemptId = newId('att')
    await db.insert(s.attempts).values({
      id: attemptId, tenantId: tenantA, userId: item.userId, examId: examA,
      templateVersionId: itpMini, status: 'graded', attemptToken: newCode(),
      randomSeed: newCode(), blueprintJson: { sections: [] },
      startedAt: new Date(now.getTime() - 3600000), deadlineAt: now,
      submittedAt: now, totalScore: item.score,
      scaledJson: { sections: [
        { skill: 'listening', raw: 40, maxRaw: 50, score: 58, label: '58' },
        { skill: 'structure', raw: 32, maxRaw: 40, score: 59, label: '59' },
        { skill: 'reading', raw: 41, maxRaw: 50, score: 59, label: '59' },
      ] },
      integrityScore: 96,
    })
    const issuedAt = new Date(now.getTime() - 7 * 86400000)
    const payload = {
      serial: item.serial,
      holderName: item.name,
      examTitle: 'TOEFL ITP Simulation Test',
      scoreLabel: String(item.score),
      issuedAt: issuedAt.toISOString(),
    }
    const { payloadHash, signature } = signPayload(payload)
    await db.insert(s.certificates).values({
      id: newId('crt'), attemptId, tenantId: tenantA, serial: item.serial,
      verifyCode: item.revoked ? 'REVOKED001' : 'VALID00001',
      holderName: item.name, examTitle: payload.examTitle, examType: 'toefl_itp',
      scoreLabel: payload.scoreLabel, issuedAt, payloadHash, signature,
      status: item.revoked ? 'revoked' : 'valid',
      revokedAt: item.revoked ? now : null,
      revokedReason: item.revoked ? 'Data peserta tidak valid' : null,
    })
  }

  return {
    accounts: {
      superadmin: 'super@toeflynk.id',
      ownerA: 'owner@lpkcerdas.id',
      ownerB: 'owner@briton.id',
      student: 'siswa1@lpkcerdas.id',
      password: PASSWORD,
    },
    tenants: ['lpkcerdas', 'briton'],
    verifyCodes: ['VALID00001', 'REVOKED001'],
  }
}

if (import.meta.main) {
  seed()
    .then(async (info) => {
      console.log('✓ seed selesai')
      console.log(JSON.stringify(info, null, 2))
      await pg.end()
      process.exit(0)
    })
    .catch(async (err) => {
      console.error('✗ seed gagal:', err)
      await pg.end()
      process.exit(1)
    })
}
