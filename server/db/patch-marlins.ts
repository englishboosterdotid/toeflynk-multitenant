/**
 * Menambahkan data Marlins (Seafarers) ke database yang sudah berjalan.
 *
 * Jalankan: bun run db:marlins (atau otomatis lewat `bun run db:scoring`)
 *
 * Idempoten — hanya membuat profil penilaian, family, bank soal, dan template
 * yang belum ada. Data yang sudah diubah admin tidak ditimpa.
 */
import { eq, sql } from 'drizzle-orm'
import { db, sql as pg } from './client'
import * as s from './schema'
import { newId } from '../lib/ids'
import type { Option, QuestionExtra, QuestionType, SectionKind } from '../../shared/types'

interface SeedQuestion {
  type?: QuestionType
  stem: string
  options?: Option[]
  correct: string[]
  extra?: QuestionExtra | null
  explanation?: string
  groupTitle?: string
  groupBody?: string
}

const KEYS = 'ABCDEFGH'

function opts(...texts: string[]): Option[] {
  return texts.map((text, index) => ({ key: KEYS[index], text }))
}

function mc(stem: string, texts: string[], correctIndex: number, explanation?: string): SeedQuestion {
  return { stem, options: opts(...texts), correct: [KEYS[correctIndex]], explanation }
}

const MARLINS_FAMILIES: { code: string; skill: SectionKind; name: string }[] = [
  { code: 'marlins.listening', skill: 'listening', name: 'Marlins Part 1 — Listening' },
  { code: 'marlins.grammar', skill: 'grammar', name: 'Marlins Part 2 — Grammar' },
  { code: 'marlins.vocabulary', skill: 'vocabulary', name: 'Marlins Part 3 — Vocabulary' },
  { code: 'marlins.pronunciation', skill: 'pronunciation', name: 'Marlins Part 4 — Sounds & Pronunciation' },
  { code: 'marlins.reading', skill: 'reading', name: 'Marlins Part 5 — Reading' },
  { code: 'marlins.numbers', skill: 'numbers', name: 'Marlins Part 6 — Time & Numbers' },
]

const MARLINS_QUESTIONS: Record<string, SeedQuestion[]> = {
  'marlins.listening': [
    mc(
      'You hear the officer say: "Stand by the mooring winch." What should you do?',
      ['Move to the winch and get ready to moor', 'Start the main engine', 'Go to the mess room for breakfast', 'Launch the lifeboat'],
      0,
      'Stand by = bersiap di posisi; mooring winch = mesin derek tali tambat.',
    ),
    mc(
      'You hear: "The pilot is on his way. Prepare the pilot ladder on the port side." Which side should the ladder be rigged?',
      ['Starboard side', 'Stern', 'Port side', 'Bow'],
      2,
      'Port side = sisi kiri kapal.',
    ),
    mc(
      'You hear: "We are expecting heavy weather tonight. Check that everything on deck is secured." What is the crew asked to do?',
      ['Paint the deck', 'Secure all deck equipment', 'Load the cargo holds', 'Test the general alarm'],
      1,
    ),
    mc(
      'You hear: "Engine room, bridge. Reduce speed to dead slow ahead." What does the bridge want?',
      ['Full speed astern', 'Stop engines', 'Dead slow ahead', 'Increase speed'],
      2,
      'Dead slow ahead = maju sangat pelan.',
    ),
    mc(
      'You hear: "Man overboard on the starboard side! Muster at the rescue boat." What has happened?',
      ['A person has fallen into the sea', 'A fire has started in the engine room', 'The hull has a leak', 'A cargo crane has failed'],
      0,
      'Man overboard = orang jatuh ke laut.',
    ),
    mc(
      'You hear: "All crew to abandon ship drill at 1400 hours." What is happening at 2 p.m.?',
      ['A fire drill', 'A safety inspection', 'A cargo operation', 'An abandon ship drill'],
      3,
      '1400 hours = pukul 14.00; abandon ship drill = latihan meninggalkan kapal.',
    ),
    mc(
      'You hear: "The anchor is dragging. Stand by to let go the second anchor." What is the problem?',
      ['The anchor chain is rusted', 'The anchor is not holding', 'The ship is too close to the berth', 'The windlass is broken'],
      1,
      'Anchor dragging = jangkar tidak menahan kapal (terseret).',
    ),
    mc(
      'You hear: "Please keep the VHF channel 16 clear for distress traffic." What is channel 16 used for?',
      ['Routine chat between ships', 'Cargo planning', 'Distress and calling', 'Weather forecasts only'],
      2,
      'VHF channel 16 adalah kanal panggilan dan darurat.',
    ),
  ],
  'marlins.grammar': [
    mc(
      'The chief engineer ___ the main engine when the alarm sounded.',
      ['overhauls', 'was overhauling', 'overhaul', 'has overhauled'],
      1,
      'Past continuous untuk aksi yang sedang berlangsung saat kejadian lain terjadi.',
    ),
    mc(
      'All crew members must wear a helmet ___ working on deck.',
      ['during', 'for', 'while', 'since'],
      2,
      '"while + V-ing" menyatakan kegiatan yang sedang berlangsung.',
    ),
    mc(
      'The vessel ___ the port of Singapore yesterday morning.',
      ['leaves', 'has left', 'leaving', 'left'],
      3,
      'Simple past dengan keterangan waktu "yesterday morning".',
    ),
    mc(
      'If the alarm rings, ___ the bridge immediately.',
      ['reporting', 'report', 'reports', 'to report'],
      1,
      'Kalimat perintah (imperative) memakai bentuk dasar kata kerja.',
    ),
    mc(
      'The cargo ___ before the ship sails.',
      ['must be secured', 'must secure', 'must securing', 'must to secure'],
      0,
      'Passive voice dengan modal: must + be + past participle.',
    ),
    mc(
      'Neither the captain nor the officers ___ aware of the change.',
      ['was', 'is', 'has', 'were'],
      3,
      'Dengan "neither … nor …", kata kerja mengikuti subjek terdekat (officers → jamak).',
    ),
    {
      type: 'cloze',
      stem: "The second officer [[1]] the watch at midnight and [[2]] the ship's position in the logbook.",
      options: opts('took', 'recorded', 'painted', 'drained'),
      correct: ['A', 'B'],
      explanation: '"take the watch" = mengambil giliran jaga; "record the position" = mencatat posisi.',
    },
    {
      type: 'cloze',
      stem: 'The ship arrived [[1]] Rotterdam [[2]] Tuesday morning.',
      options: [],
      correct: ['at', 'on'],
      explanation: '"arrive at" untuk tempat/kota; "on" untuk hari.',
    },
    {
      type: 'matching',
      stem: "Match each crew member with their main responsibility.",
      options: opts('Master', 'Chief Engineer', 'Bosun', 'Cook'),
      extra: {
        right: opts(
          'Responsible for the main engine and machinery',
          'Prepares meals for the crew',
          'In charge of the vessel and her crew',
          'Supervises the deck crew and deck maintenance',
        ),
      },
      correct: ['A:C', 'B:A', 'C:D', 'D:B'],
    },
    {
      type: 'ordering',
      stem: 'Put the words in the correct order to make a sentence.',
      options: opts('must', 'all officers', 'report', 'to', 'the bridge'),
      correct: ['B', 'A', 'C', 'D', 'E'],
      explanation: 'Susunan: All officers must report to the bridge.',
    },
  ],
  'marlins.vocabulary': [
    mc(
      'The ___ is in overall command of the vessel.',
      ['bosun', 'cadet', 'steward', 'master'],
      3,
    ),
    mc(
      'The ___ is the back part of a ship.',
      ['bow', 'stern', 'keel', 'hold'],
      1,
    ),
    mc(
      'To ___ a ship means to fasten it to the quay with ropes.',
      ['moor', 'launch', 'salvage', 'trim'],
      0,
    ),
    mc(
      'The ___ is the kitchen on board a ship.',
      ['cabin', 'mess', 'galley', 'bridge'],
      2,
    ),
    {
      type: 'matching',
      stem: 'Match each nautical term with its meaning.',
      options: opts('Gangway', 'Hawser', 'Bollard', 'Funnel'),
      extra: {
        right: opts(
          'Thick rope used for mooring',
          'Metal post on the quay where mooring ropes are made fast',
          'Short movable bridge used to board a ship',
          'Structure that carries exhaust smoke from the engine',
        ),
      },
      correct: ['A:C', 'B:A', 'C:B', 'D:D'],
    },
    {
      type: 'cloze',
      stem: "The duty officer checks the [[1]] to confirm the ship's position and the [[2]] to check the weather.",
      options: opts('chart', 'forecast', 'engine', 'menu'),
      correct: ['A', 'B'],
    },
  ],
  'marlins.pronunciation': [
    mc(
      "Which word has the same vowel sound as 'ship'?",
      ['sheep', 'chip', 'shape', 'shop'],
      1,
      "ship /ʃɪp/ dan chip /tʃɪp/ memakai vokal pendek /ɪ/.",
    ),
    mc(
      "Which word rhymes with 'port'?",
      ['part', 'pot', 'sort', 'put'],
      2,
    ),
    mc(
      "In which word is the letter 'b' silent?",
      ['doubt', 'bridge', 'cabin', 'berth'],
      0,
      'doubt /daʊt/ — huruf b tidak dilafalkan.',
    ),
    mc(
      "Which syllable is stressed in the word 'navigation'?",
      ['NA-', '-vi-', '-ga-', '-tion'],
      2,
      'nav-i-GA-tion.',
    ),
  ],
  'marlins.reading': [
    mc(
      'What must be done before entering a cargo hold?',
      ['Test and ventilate the space', 'Inform the cook', 'Sign the logbook on the bridge', 'Start the main engine'],
      0,
      undefined,
    ),
    mc(
      'Who must sign the entry permit?',
      ['Any cadet', 'The cook', 'The rescue team', 'A responsible officer'],
      3,
      undefined,
    ),
    mc(
      'What should you do if the gas detector alarms?',
      ['Continue working', 'Leave the space immediately', 'Open the ballast valve', 'Wait for the captain'],
      1,
      undefined,
    ),
  ],
  'marlins.numbers': [
    mc(
      "The ship's ETA is 06:30 local time. What does ETA mean?",
      ['Engine test approval', 'Emergency towing arrangement', 'Estimated time of arrival', 'Electronic tracking alarm'],
      2,
    ),
    {
      type: 'cloze',
      stem: 'A ship sails at 12 [[1]] and the voyage is 60 nautical miles, so the passage takes [[2]] hours.',
      options: opts('knots', 'metres', 'hours', 'litres'),
      correct: ['A', 'C'],
      explanation: '12 knots = 12 mil laut per jam, sehingga 60 mil memerlukan 5 jam.',
    },
    {
      type: 'ordering',
      stem: 'Arrange these numbers from the smallest to the largest.',
      options: opts('twelve', 'three', 'twenty', 'nine'),
      correct: ['B', 'D', 'A', 'C'],
      explanation: 'three (3) < nine (9) < twelve (12) < twenty (20).',
    },
  ],
}

// Soal reading berada dalam satu grup bacaan.
for (const question of MARLINS_QUESTIONS['marlins.reading']) {
  question.groupTitle = 'Safety Notice: Enclosed Space Entry Procedure'
  question.groupBody = `SAFETY NOTICE — ENCLOSED SPACE ENTRY

No person may enter a cargo hold, ballast tank, or pump room unless the space has been ventilated and tested. The atmosphere must contain at least 20.9% oxygen and no harmful gas. A responsible officer must complete and sign an entry permit before entry. One crew member remains at the entrance with a means of communication, and a rescue team stands by. If the gas detector alarms, leave the space immediately and report to the bridge. Never use the breathing apparatus of the rescue team for routine work.`
}

const MARLINS_TEMPLATE_SECTIONS: {
  skill: SectionKind
  durationMin: number
  instructions?: string
  parts: {
    code: string
    questionCount?: number
    groupMode?: string
    groupCount?: number
    questionsPerGroup?: number
    audioMode?: string
  }[]
}[] = [
  {
    skill: 'listening',
    durationMin: 12,
    instructions: 'Listen to each short situation and choose the best answer.',
    parts: [{ code: 'marlins.listening', questionCount: 8 }],
  },
  {
    skill: 'grammar',
    durationMin: 15,
    instructions: 'Choose the correct answer. Some questions use matching, gap-fill, or ordering.',
    parts: [{ code: 'marlins.grammar', questionCount: 10 }],
  },
  {
    skill: 'vocabulary',
    durationMin: 8,
    instructions: 'Choose the word or meaning that best fits.',
    parts: [{ code: 'marlins.vocabulary', questionCount: 6 }],
  },
  {
    skill: 'pronunciation',
    durationMin: 6,
    instructions: 'Choose the word with the correct sound or stress.',
    parts: [{ code: 'marlins.pronunciation', questionCount: 4 }],
  },
  {
    skill: 'reading',
    durationMin: 9,
    instructions: 'Read the notice carefully and answer the questions.',
    parts: [{ code: 'marlins.reading', groupMode: 'passage', groupCount: 1, questionsPerGroup: 3 }],
  },
  {
    skill: 'numbers',
    durationMin: 10,
    instructions: 'Answer the questions about time, numbers, and measurements.',
    parts: [{ code: 'marlins.numbers', questionCount: 3 }],
  },
]

export async function patchMarlins() {
  const now = new Date()
  const result = { profile: false, families: 0, questions: 0, template: false }

  /* ------------------------- profil penilaian ------------------------- */
  let [profile] = await db.select().from(s.scoringProfiles).where(eq(s.scoringProfiles.examType, 'marlins')).limit(1)
  if (!profile) {
    const id = newId('scp')
    await db.insert(s.scoringProfiles).values({
      id,
      examType: 'marlins',
      name: 'Marlins (0–100%)',
      configJson: { total: 'percentage' },
    })
    profile = { id } as typeof profile
    result.profile = true
  }

  /* ----------------------------- families ----------------------------- */
  const familyIds = new Map<string, string>()
  for (const family of MARLINS_FAMILIES) {
    const [existing] = await db
      .select()
      .from(s.partFamilies)
      .where(eq(s.partFamilies.code, family.code))
      .limit(1)
    if (existing) {
      familyIds.set(family.code, existing.id)
      continue
    }
    const id = newId('fam')
    await db.insert(s.partFamilies).values({
      id,
      examType: 'marlins',
      skill: family.skill,
      code: family.code,
      name: family.name,
    })
    familyIds.set(family.code, id)
    result.families += 1
  }

  /* ----------------------------- bank soal ----------------------------- */
  for (const [code, questions] of Object.entries(MARLINS_QUESTIONS)) {
    const familyId = familyIds.get(code)
    if (!familyId) continue
    const [countRow] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.questionBank)
      .where(eq(s.questionBank.familyId, familyId))
    if ((countRow?.n ?? 0) > 0) continue

    const groupIds = new Map<string, string>()
    for (const [index, question] of questions.entries()) {
      let groupId: string | null = null
      if (question.groupTitle) {
        if (!groupIds.has(question.groupTitle)) {
          const gid = newId('grp')
          await db.insert(s.questionGroups).values({
            id: gid,
            familyId,
            title: question.groupTitle,
            body: question.groupBody ?? null,
            position: groupIds.size,
          })
          groupIds.set(question.groupTitle, gid)
        }
        groupId = groupIds.get(question.groupTitle)!
      }
      await db.insert(s.questionBank).values({
        id: newId('qst'),
        familyId,
        groupId,
        type: question.type ?? 'mc',
        stem: question.stem,
        optionsJson: question.options ?? [],
        correctJson: question.correct,
        extraJson: question.extra ?? null,
        difficulty: index % 3 === 0 ? 'easy' : index % 3 === 1 ? 'medium' : 'hard',
        explanation: question.explanation ?? null,
        tags: [],
      })
      result.questions += 1
    }
  }

  /* ------------------------------ template ------------------------------ */
  const [existingTemplate] = await db
    .select()
    .from(s.examTemplates)
    .where(eq(s.examTemplates.examType, 'marlins'))
    .limit(1)

  if (!existingTemplate) {
    const [maxRow] = await db
      .select({ v: sql<number>`coalesce(max(version),0)::int` })
      .from(s.examTemplates)
      .where(eq(s.examTemplates.examType, 'marlins'))
    const templateId = newId('tpl')
    await db.insert(s.examTemplates).values({
      id: templateId,
      examType: 'marlins',
      name: 'Marlins — Simulasi',
      version: (maxRow?.v ?? 0) + 1,
      status: 'active',
      scoringProfileId: profile.id,
      publishedAt: now,
      settingsJson: {
        shuffleQuestions: true,
        shuffleOptions: true,
        allowBack: true,
        maxViolations: 5,
        showResult: true,
        excludeLastAttempts: 3,
      },
    })

    for (const [i, section] of MARLINS_TEMPLATE_SECTIONS.entries()) {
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
          poolMin: 0,
          onShortfall: 'fail',
        })
      }
    }
    result.template = true
  }

  return result
}

if (import.meta.main) {
  patchMarlins()
    .then(async (result) => {
      console.log(
        `✓ data Marlins siap: profil ${result.profile ? 'dibuat' : 'ada'}, ${result.families} family baru, ${result.questions} soal baru, template ${result.template ? 'dibuat' : 'ada'}`,
      )
      await pg.end()
      process.exit(0)
    })
    .catch(async (error) => {
      console.error('✗ gagal:', error)
      await pg.end().catch(() => {})
      process.exit(1)
    })
}
