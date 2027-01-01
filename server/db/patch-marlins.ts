/**
 * Menambahkan data Marlins (Seafarers) ke database yang sudah berjalan.
 *
 * Jalankan: bun run db:marlins (atau otomatis lewat `bun run db:scoring`)
 *
 * Idempoten — hanya membuat profil penilaian, family, bank soal, template,
 * dan offering demo yang belum ada. Soal dicocokkan berdasarkan stem sehingga
 * bank yang sudah ada dilengkapi tanpa duplikasi. Data yang diubah admin tidak
 * ditimpa (template hasil seed lama di-upgrade sekali bila masih sesuai pola seed).
 */
import { and, eq, sql } from 'drizzle-orm'
import { db, sql as pg } from './client'
import * as s from './schema'
import { newId } from '../lib/ids'
import { DEFAULT_MARLINS_LEVELS } from '../../shared/constants'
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

/** Pisahkan ucapan yang didengar (transcript) dari pertanyaan untuk soal listening. */
function listeningAudio(stem: string): { transcript: string; prompt: string } | null {
  const match = stem.match(/"([^"]+)"/)
  if (!match) return null
  const at = stem.indexOf(match[0])
  const prompt = stem.slice(at + match[0].length).trim()
  return { transcript: match[1].trim(), prompt: prompt || stem }
}

const MARLINS_FAMILIES: { code: string; skill: SectionKind; name: string }[] = [
  { code: 'marlins.listening', skill: 'listening', name: 'Marlins Part 1 — Listening' },
  { code: 'marlins.grammar', skill: 'grammar', name: 'Marlins Part 2 — Grammar' },
  { code: 'marlins.vocabulary', skill: 'vocabulary', name: 'Marlins Part 3 — Vocabulary' },
  { code: 'marlins.pronunciation', skill: 'pronunciation', name: 'Marlins Part 4 — Sounds & Pronunciation' },
  { code: 'marlins.reading', skill: 'reading', name: 'Marlins Part 5 — Reading' },
  { code: 'marlins.numbers', skill: 'numbers', name: 'Marlins Part 6 — Time & Numbers' },
]

/**
 * Komposisi bank soal mengikuti format resmi ICS Marlins:
 * Listening 25, Grammar 30, Vocabulary 15, Sounds & Pronunciation 9,
 * Reading 1 (satu teks, diambil dari grup bacaan), Time & Numbers 5.
 * Bank membaca memiliki 3 soal dalam satu passage agar bisa dipakai latihan,
 * sedangkan template simulasi resmi mengambil 1 soal sesuai format.
 */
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
    mc(
      'You hear: "Bridge to deck, secure the gangway before departure." What should the deck crew do?',
      ['Fasten the gangway safely', 'Open the gangway wider', 'Paint the gangway', 'Remove the gangway rails'],
      0,
      'Secure the gangway = mengamankan tangga darurat agar tidak lepas saat kapal berangkat.',
    ),
    mc(
      'You hear: "We are entering the lock. Keep clear of the mooring lines." What is the warning about?',
      ['Stay away from the mooring ropes', 'Stand near the winch', 'Do not use the radio', 'Close all portholes'],
      0,
      'Keep clear = jauhi; mooring lines = tali tambat yang bisa menegang tiba-tiba.',
    ),
    mc(
      'You hear: "The fire alarm has been activated in the galley. Muster at fire station two." Where should the crew go?',
      ['The mess room', 'Fire station two', 'The engine room', 'The bridge'],
      1,
    ),
    mc(
      'You hear: "Please switch to VHF channel 12 for pilotage." What should the officer do?',
      ['Change the radio to channel 12', 'Turn off the radio', 'Call the engine room', 'Switch on the deck lights'],
      0,
      'Pilotage = pandu; perintahnya pindah ke kanal VHF 12 untuk komunikasi pandu.',
    ),
    mc(
      'You hear: "The tide is falling. Delay the cargo operation for two hours." What does the message mean?',
      ['Wait two hours before cargo work', 'Finish the cargo work in two hours', 'Load cargo at high tide', 'Cancel the cargo operation permanently'],
      0,
      'Delay = tunda; tunggu dua jam karena air surut.',
    ),
    mc(
      'You hear: "Chief officer, check the draft marks before loading." What is the officer asked to check?',
      ['The depth markings on the hull', 'The crew list', 'The fuel tank levels', 'The cargo invoices'],
      0,
      'Draft marks = tanda sarat air pada lambung kapal.',
    ),
    mc(
      'You hear: "The lifeboat drill will take place after lunch." When is the drill?',
      ['In the morning', 'In the afternoon', 'At midnight', 'Before breakfast'],
      1,
    ),
    mc(
      'You hear: "Watch out for the forklift on the quay." What is the danger?',
      ['A moving vehicle on the quay', 'A fire on the deck', 'A leak in the hull', 'A storm at sea'],
      0,
      'Quay = dermaga; forklift = kendaraan pengangkat barang.',
    ),
    mc(
      'You hear: "Keep the watertight door closed during the crossing." Why must the door stay closed?',
      ['To keep water out of the compartments', 'To keep the cabin warm', 'To reduce engine noise', 'To save electricity'],
      0,
      'Watertight door = pintu kedap air untuk menjaga integritas lambung.',
    ),
    mc(
      'You hear: "We need to change the lookout at 0400." What does the bridge want?',
      ['Replace the crew member on watch at 4 a.m.', 'Start the main engine at 4 p.m.', 'Change the ship course at noon', 'Call the pilot at 4 a.m.'],
      0,
      'Lookout = pengawas jaga; 0400 = pukul 04.00.',
    ),
    mc(
      'You hear: "The bosun wants two hands to help with the hatch covers." Who is needed?',
      ['Two deck crew members', 'Two engineers', 'Two cooks', 'Two passengers'],
      0,
      'Two hands = dua orang anak buah kapal (ABK) bagian dek.',
    ),
    mc(
      'You hear: "Please confirm the number of persons on board." What information is requested?',
      ['The total number of people on the ship', 'The number of lifeboats', 'The amount of cargo', 'The ship registration number'],
      0,
      'Persons on board = jumlah orang di kapal.',
    ),
    mc(
      'You hear: "There is a small oil leak on deck. Contain it before it reaches the sea." What should the crew do?',
      ['Stop the oil from entering the water', 'Wash the oil overboard', 'Ignore it until the next port', 'Start the main engine'],
      0,
      'Contain = bendung/kumpulkan agar minyak tidak mencemari laut.',
    ),
    mc(
      'You hear: "The ship will bunker fuel at 0800 tomorrow." What will happen tomorrow morning?',
      ['Fuel will be loaded onto the ship', 'The cargo will be unloaded', 'The crew will be inspected', 'The ship will be painted'],
      0,
      'Bunker fuel = mengisi bahan bakar kapal.',
    ),
    mc(
      'You hear: "Switch on the deck lights for the night operation." What is the order?',
      ['Turn on the lights on deck', 'Turn off the deck lights', 'Close the deck hatches', 'Start the deck crane'],
      0,
    ),
    mc(
      'You hear: "Do not use the elevator during the abandon ship drill." What should the crew avoid?',
      ['Using the lift during the drill', 'Wearing life jackets', 'Going to the muster station', 'Listening to the alarm'],
      0,
      'Elevator/lift tidak boleh dipakai saat latihan darurat karena bisa berhenti mendadak.',
    ),
    mc(
      'You hear: "The pilot boat is approaching the starboard side." Which side should be ready?',
      ['Starboard side', 'Port side', 'Stern', 'Bow'],
      0,
      'Starboard side = sisi kanan kapal.',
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
    mc(
      'The officer of the watch ___ the radar every fifteen minutes.',
      ['checks', 'check', 'checking', 'is checked'],
      0,
      'Subjek tunggal (the officer) memakai kata kerja bentuk -s pada simple present.',
    ),
    mc(
      'The crew ___ the lifeboat on Tuesday, so the boat is now ready for inspection.',
      ['tested', 'were testing', 'have tested', 'testing'],
      0,
      'Simple past "tested" dengan keterangan waktu "on Tuesday".',
    ),
    mc(
      'The captain asked the third officer ___ the logbook before midnight.',
      ['to sign', 'signing', 'sign', 'signed'],
      0,
      'Pola "ask someone to do something".',
    ),
    mc(
      '___ the storm, the vessel stayed at anchor for two days.',
      ['Because', 'Because of', 'Although', 'Due'],
      1,
      '"Because of" diikuti kata benda (the storm); "because" diikuti klausa.',
    ),
    mc(
      'The cargo is too heavy ___ the crane to lift.',
      ['for', 'to', 'that', 'so'],
      0,
      'Pola "too + adjective + for + object + to + verb".',
    ),
    mc(
      'The engine room is ___ than the deck department.',
      ['noisy', 'noisier', 'noisiest', 'more noise'],
      1,
      'Komparatif untuk kata sifat berakhiran -y: noisy → noisier.',
    ),
    mc(
      'If the wind ___ stronger, we will cancel the lifting operation.',
      ['gets', 'got', 'will get', 'getting'],
      0,
      'Conditional type 1: if + simple present, will + verb.',
    ),
    mc(
      'The lifeboats ___ every month by the crew.',
      ['are checked', 'checks', 'is checking', 'checked'],
      0,
      'Passive voice present: are + past participle (lifeboats = jamak).',
    ),
    mc(
      'Neither the ship nor the crew ___ allowed to leave without clearance.',
      ['is', 'are', 'was', 'be'],
      1,
      'Dengan "neither … nor …", kata kerja mengikuti subjek terdekat (crew → jamak).',
    ),
    mc(
      'The chief officer has worked on this vessel ___ 2019.',
      ['since', 'for', 'from', 'during'],
      0,
      '"Since" dipakai dengan titik waktu; "for" dengan durasi.',
    ),
    mc(
      'By the time the tug arrived, the ship ___ already left the berth.',
      ['has', 'had', 'have', 'was'],
      1,
      'Past perfect untuk aksi yang selesai sebelum aksi lampau lainnya.',
    ),
    mc(
      'The new safety officer is the person ___ checks the fire equipment.',
      ['which', 'whose', 'who', 'whom'],
      2,
      '"Who" adalah relative pronoun untuk orang sebagai subjek.',
    ),
    {
      type: 'cloze',
      stem: 'The duty officer must [[1]] the engine room before the ship sails and [[2]] any problems to the chief engineer.',
      options: opts('inspect', 'report', 'paint', 'ignore'),
      correct: ['A', 'B'],
      explanation: 'must + infinitive: must inspect … and (must) report ….',
    },
    {
      type: 'cloze',
      stem: 'The vessel is moored [[1]] the quay and the crew is ready [[2]] cargo operations.',
      options: [],
      correct: ['at', 'for'],
      explanation: '"moored at the quay" dan "ready for" (siap untuk).',
    },
    {
      type: 'cloze',
      stem: 'All crew members are responsible [[1]] their own safety and must look [[2]] their shipmates.',
      options: opts('for', 'after', 'at', 'on'),
      correct: ['A', 'B'],
      explanation: '"responsible for" dan "look after" (menjaga).',
    },
    {
      type: 'matching',
      stem: 'Match each question word with the answer that fits it.',
      options: opts('How long', 'How often', 'How far', 'How much'),
      extra: {
        right: opts('Twice a day', 'It takes three hours', 'Five hundred litres', 'About twenty nautical miles'),
      },
      correct: ['A:B', 'B:A', 'C:D', 'D:C'],
    },
    {
      type: 'ordering',
      stem: 'Arrange the words to make a correct sentence about keeping a lookout.',
      options: opts('The officer of the watch', 'must', 'keep', 'a careful lookout'),
      correct: ['A', 'B', 'C', 'D'],
      explanation: 'Susunan: The officer of the watch must keep a careful lookout.',
    },
    {
      type: 'ordering',
      stem: 'Arrange the words to make a correct sentence about securing cargo.',
      options: opts('All cargo', 'must be secured', 'before', 'the ship sails'),
      correct: ['A', 'B', 'C', 'D'],
      explanation: 'Susunan: All cargo must be secured before the ship sails.',
    },
    {
      type: 'cloze',
      stem: 'The captain is [[1]] charge of the vessel, and the chief engineer is responsible [[2]] the main engine.',
      options: opts('in', 'for', 'on', 'at'),
      correct: ['A', 'B'],
      explanation: '"in charge of" dan "responsible for".',
    },
    mc(
      'The alarm rang ___ the crew were having lunch.',
      ['while', 'during', 'for', 'since'],
      0,
      '"While" diikuti klausa (the crew were having lunch).',
    ),
  ],
  'marlins.vocabulary': [
    mc('The ___ is in overall command of the vessel.', ['bosun', 'cadet', 'steward', 'master'], 3),
    mc('The ___ is the back part of a ship.', ['bow', 'stern', 'keel', 'hold'], 1),
    mc('To ___ a ship means to fasten it to the quay with ropes.', ['moor', 'launch', 'salvage', 'trim'], 0),
    mc('The ___ is the kitchen on board a ship.', ['cabin', 'mess', 'galley', 'bridge'], 2),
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
    mc('The ___ is the front part of a ship.', ['stern', 'bow', 'keel', 'deck'], 1),
    mc('A ___ is a trainee officer learning seamanship on board.', ['cadet', 'bosun', 'cook', 'master'], 0),
    mc("The ___ is the lower part of the ship's hull that touches the water.", ['keel', 'funnel', 'bridge', 'mast'], 0),
    mc('The ___ is the area from which the ship is steered and commanded.', ['bridge', 'galley', 'hold', 'cabin'], 0),
    mc('The ___ is the large open space below deck where goods are carried.', ['hold', 'bridge', 'galley', 'funnel'], 0),
    mc('A ___ is a small boat carried on board for emergencies.', ['lifeboat', 'tug', 'barge', 'ferry'], 0),
    mc('To ___ means to unload cargo from a ship.', ['discharge', 'load', 'moor', 'tow'], 0),
    {
      type: 'cloze',
      stem: 'The [[1]] plans the cargo, and the [[2]] prepares the food.',
      options: opts('chief officer', 'cook', 'engineer', 'cadet'),
      correct: ['A', 'B'],
    },
    {
      type: 'matching',
      stem: 'Match each place on board with its description.',
      options: opts('Bridge', 'Galley', 'Hold', 'Engine room'),
      extra: {
        right: opts(
          'Where the main engine is operated',
          'Where the ship is steered',
          'Where cargo is stored',
          'Where meals are prepared',
        ),
      },
      correct: ['A:B', 'B:D', 'C:C', 'D:A'],
    },
  ],
  'marlins.pronunciation': [
    mc(
      "Which word has the same vowel sound as 'ship'?",
      ['sheep', 'chip', 'shape', 'shop'],
      1,
      "ship /ʃɪp/ dan chip /tʃɪp/ memakai vokal pendek /ɪ/.",
    ),
    mc("Which word rhymes with 'port'?", ['part', 'pot', 'sort', 'put'], 2),
    mc("In which word is the letter 'b' silent?", ['doubt', 'bridge', 'cabin', 'berth'], 0, 'doubt /daʊt/ — huruf b tidak dilafalkan.'),
    mc("Which syllable is stressed in the word 'navigation'?", ['NA-', '-vi-', '-ga-', '-tion'], 2, 'nav-i-GA-tion.'),
    mc('Which word has a long vowel sound?', ['ship', 'sheep', 'chip', 'sit'], 1, 'sheep /ʃiːp/ memakai vokal panjang /iː/.'),
    mc("Which word begins with the same sound as 'ship'?", ['sugar', 'chair', 'joke', 'top'], 0, "ship dan sugar diawali bunyi /ʃ/."),
    mc("Which syllable is stressed in 'engineer'?", ['EN-', '-gi-', '-NEER', 'semua sama'], 2, 'en-gi-NEER.'),
    mc("In which word is the letter 'k' silent?", ['knot', 'kettle', 'kitchen', 'deck'], 0, 'knot /nɒt/ — huruf k tidak dilafalkan.'),
    mc('Which word has the stress on the first syllable?', ['cargo', 'machine', 'report', 'control'], 0, 'CAR-go; tiga kata lain bertekanan di suku kata kedua.'),
  ],
  'marlins.reading': [
    mc(
      'What must be done before entering a cargo hold?',
      ['Test and ventilate the space', 'Inform the cook', 'Sign the logbook on the bridge', 'Start the main engine'],
      0,
      undefined,
    ),
    mc('Who must sign the entry permit?', ['Any cadet', 'The cook', 'The rescue team', 'A responsible officer'], 3, undefined),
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
    mc(
      "The watchkeeper reports 'two bells in the afternoon watch'. What time is it?",
      ['12:30', '13:00', '14:00', '14:30'],
      1,
      'Jam jaga sore (afternoon watch) dimulai pukul 12.00; tiap lonceng 30 menit, jadi dua lonceng = 13.00.',
    ),
    mc(
      'A voyage of 120 nautical miles at a speed of 15 knots takes how many hours?',
      ['6', '8', '10', '12'],
      1,
      'Waktu = jarak ÷ kecepatan = 120 ÷ 15 = 8 jam.',
    ),
  ],
}

// Soal reading berada dalam satu grup bacaan.
for (const question of MARLINS_QUESTIONS['marlins.reading']) {
  question.groupTitle = 'Safety Notice: Enclosed Space Entry Procedure'
  question.groupBody = `SAFETY NOTICE — ENCLOSED SPACE ENTRY

No person may enter a cargo hold, ballast tank, or pump room unless the space has been ventilated and tested. The atmosphere must contain at least 20.9% oxygen and no harmful gas. A responsible officer must complete and sign an entry permit before entry. One crew member remains at the entrance with a means of communication, and a rescue team stands by. If the gas detector alarms, leave the space immediately and report to the bridge. Never use the breathing apparatus of the rescue team for routine work.`
}

interface TemplatePartDef {
  code: string
  questionCount?: number
  groupMode?: string
  groupCount?: number
  questionsPerGroup?: number
  audioMode?: string
}

interface TemplateSectionDef {
  skill: SectionKind
  durationMin: number
  instructions?: string
  parts: TemplatePartDef[]
}

/** Format resmi: 85 soal, 6 bagian, 60 menit. */
const MARLINS_SIMULATION_SECTIONS: TemplateSectionDef[] = [
  {
    skill: 'listening',
    durationMin: 20,
    instructions: 'Listen to each short situation and choose the best answer.',
    parts: [{ code: 'marlins.listening', questionCount: 25 }],
  },
  {
    skill: 'grammar',
    durationMin: 15,
    instructions: 'Choose the correct answer. Some questions use matching, gap-fill, or ordering.',
    parts: [{ code: 'marlins.grammar', questionCount: 30 }],
  },
  {
    skill: 'vocabulary',
    durationMin: 8,
    instructions: 'Choose the word or meaning that best fits.',
    parts: [{ code: 'marlins.vocabulary', questionCount: 15 }],
  },
  {
    skill: 'pronunciation',
    durationMin: 6,
    instructions: 'Choose the word with the correct sound or stress.',
    parts: [{ code: 'marlins.pronunciation', questionCount: 9 }],
  },
  {
    skill: 'reading',
    durationMin: 4,
    instructions: 'Read the notice carefully and answer the question.',
    parts: [{ code: 'marlins.reading', groupMode: 'passage', groupCount: 1, questionsPerGroup: 1 }],
  },
  {
    skill: 'numbers',
    durationMin: 7,
    instructions: 'Answer the questions about time, numbers, and measurements.',
    parts: [{ code: 'marlins.numbers', questionCount: 5 }],
  },
]

/** Versi latihan lebih pendek: 34 soal, 30 menit. */
const MARLINS_PRACTICE_SECTIONS: TemplateSectionDef[] = [
  {
    skill: 'listening',
    durationMin: 6,
    instructions: 'Listen to each short situation and choose the best answer.',
    parts: [{ code: 'marlins.listening', questionCount: 8 }],
  },
  {
    skill: 'grammar',
    durationMin: 8,
    instructions: 'Choose the correct answer. Some questions use matching, gap-fill, or ordering.',
    parts: [{ code: 'marlins.grammar', questionCount: 10 }],
  },
  {
    skill: 'vocabulary',
    durationMin: 4,
    instructions: 'Choose the word or meaning that best fits.',
    parts: [{ code: 'marlins.vocabulary', questionCount: 6 }],
  },
  {
    skill: 'pronunciation',
    durationMin: 3,
    instructions: 'Choose the word with the correct sound or stress.',
    parts: [{ code: 'marlins.pronunciation', questionCount: 4 }],
  },
  {
    skill: 'reading',
    durationMin: 4,
    instructions: 'Read the notice carefully and answer the questions.',
    parts: [{ code: 'marlins.reading', groupMode: 'passage', groupCount: 1, questionsPerGroup: 3 }],
  },
  {
    skill: 'numbers',
    durationMin: 5,
    instructions: 'Answer the questions about time, numbers, and measurements.',
    parts: [{ code: 'marlins.numbers', questionCount: 3 }],
  },
]

const TEMPLATE_SETTINGS = {
  shuffleQuestions: true,
  shuffleOptions: true,
  allowBack: true,
  maxViolations: 5,
  showResult: true,
  excludeLastAttempts: 3,
}

async function insertTemplateSections(
  templateId: string,
  sections: TemplateSectionDef[],
  familyIds: Map<string, string>,
) {
  for (const [i, section] of sections.entries()) {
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
}

async function createTemplate(
  name: string,
  sections: TemplateSectionDef[],
  scoringProfileId: string,
  familyIds: Map<string, string>,
  now: Date,
) {
  const [maxRow] = await db
    .select({ v: sql<number>`coalesce(max(version),0)::int` })
    .from(s.examTemplates)
    .where(eq(s.examTemplates.examType, 'marlins'))
  const templateId = newId('tpl')
  await db.insert(s.examTemplates).values({
    id: templateId,
    examType: 'marlins',
    name,
    version: (maxRow?.v ?? 0) + 1,
    status: 'active',
    scoringProfileId,
    publishedAt: now,
    settingsJson: TEMPLATE_SETTINGS,
  })
  await insertTemplateSections(templateId, sections, familyIds)
  return templateId
}

/** Apakah template ini masih persis seperti hasil seed lama (34 soal, 60 menit)? */
async function isOldSeedSimulation(templateId: string): Promise<boolean> {
  const sections = await db
    .select()
    .from(s.templateSections)
    .where(eq(s.templateSections.templateId, templateId))
    .orderBy(s.templateSections.position)
  if (sections.length !== 6) return false
  if (sections.map((row) => row.durationMin).join(',') !== '12,15,8,6,9,10') return false
  const parts = await db
    .select()
    .from(s.templateParts)
    .where(
      sql`${s.templateParts.sectionId} in (${sql.join(
        sections.map((row) => sql`${row.id}`),
        sql`, `,
      )})`,
    )
  const expected = ['8', '10', '6', '4', 'passage:1:3', '3']
  const bySection = sections.map((section) => {
    const own = parts.find((part) => part.sectionId === section.id)
    if (!own) return 'missing'
    if (own.groupMode === 'passage') return `passage:${own.groupCount}:${own.questionsPerGroup}`
    return String(own.questionCount)
  })
  return bySection.join('|') === expected.join('|')
}

async function upgradeTemplateSections(templateId: string, sections: TemplateSectionDef[], familyIds: Map<string, string>) {
  const existing = await db.select().from(s.templateSections).where(eq(s.templateSections.templateId, templateId))
  for (const section of existing) {
    await db.delete(s.templateParts).where(eq(s.templateParts.sectionId, section.id))
  }
  await db.delete(s.templateSections).where(eq(s.templateSections.templateId, templateId))
  await insertTemplateSections(templateId, sections, familyIds)
}

export async function patchMarlins() {
  const now = new Date()
  const result = { profile: false, families: 0, questions: 0, questionsUpdated: 0, templates: 0, offering: false }

  /* ------------------------- profil penilaian ------------------------- */
  let [profile] = await db.select().from(s.scoringProfiles).where(eq(s.scoringProfiles.examType, 'marlins')).limit(1)
  if (!profile) {
    const id = newId('scp')
    await db.insert(s.scoringProfiles).values({
      id,
      examType: 'marlins',
      name: 'Marlins (0–100%)',
      configJson: { total: 'percentage', levels: DEFAULT_MARLINS_LEVELS },
    })
    profile = { id } as typeof profile
    result.profile = true
  } else {
    const config = (profile.configJson ?? {}) as Record<string, unknown>
    if (!Array.isArray(config.levels)) {
      await db
        .update(s.scoringProfiles)
        .set({ configJson: { ...config, total: 'percentage', levels: DEFAULT_MARLINS_LEVELS } })
        .where(eq(s.scoringProfiles.id, profile.id))
    }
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

    const existingRows = await db
      .select({
        id: s.questionBank.id,
        stem: s.questionBank.stem,
        optionsJson: s.questionBank.optionsJson,
        correctJson: s.questionBank.correctJson,
        extraJson: s.questionBank.extraJson,
      })
      .from(s.questionBank)
      .where(eq(s.questionBank.familyId, familyId))
    const signature = (stem: string, options: Option[] | null | undefined, correct: string[] | null | undefined) =>
      `${stem}::${JSON.stringify(options ?? [])}::${JSON.stringify(correct ?? [])}`
    const existingByKey = new Map(existingRows.map((row) => [signature(row.stem, row.optionsJson, row.correctJson), row]))
    const have = new Set(existingByKey.keys())
    const isListening = code === 'marlins.listening'
    const existingGroups = await db
      .select()
      .from(s.questionGroups)
      .where(eq(s.questionGroups.familyId, familyId))
    const groupIds = new Map(existingGroups.map((group) => [group.title ?? '', group.id]))

    for (const [index, question] of questions.entries()) {
      const key = signature(question.stem, question.options ?? [], question.correct)
      const audio = isListening ? listeningAudio(question.stem) : null
      const extra = question.extra ?? (audio ? { transcript: audio.transcript, prompt: audio.prompt } : null)
      if (have.has(key)) {
        // Lengkapi transcript/prompt audio untuk soal listening lama tanpa duplikasi.
        const existing = existingByKey.get(key)
        if (existing && audio && extra) {
          const current = (existing.extraJson ?? {}) as Record<string, unknown>
          const merged = { ...current, ...extra }
          if (JSON.stringify(current) !== JSON.stringify(merged)) {
            await db
              .update(s.questionBank)
              .set({ extraJson: merged })
              .where(eq(s.questionBank.id, existing.id))
            result.questionsUpdated += 1
          }
        }
        continue
      }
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
        extraJson: extra,
        difficulty: index % 3 === 0 ? 'easy' : index % 3 === 1 ? 'medium' : 'hard',
        explanation: question.explanation ?? null,
        tags: [],
      })
      have.add(key)
      result.questions += 1
    }
  }

  /* ------------------------------ templates ------------------------------ */
  const templates = await db.select().from(s.examTemplates).where(eq(s.examTemplates.examType, 'marlins'))
  const existingSimulation = templates.find((row) => row.name === 'Marlins — Simulasi')
  let simulationId: string
  if (!existingSimulation) {
    simulationId = await createTemplate('Marlins — Simulasi', MARLINS_SIMULATION_SECTIONS, profile.id, familyIds, now)
    result.templates += 1
  } else {
    simulationId = existingSimulation.id
    if (await isOldSeedSimulation(simulationId)) {
      await upgradeTemplateSections(simulationId, MARLINS_SIMULATION_SECTIONS, familyIds)
    }
  }

  const practice = templates.find((row) => row.name === 'Marlins — Latihan')
  if (!practice) {
    await createTemplate('Marlins — Latihan', MARLINS_PRACTICE_SECTIONS, profile.id, familyIds, now)
    result.templates += 1
  }

  /* ----------------------- offering demo (tenant) ----------------------- */
  const [tenant] = await db.select().from(s.tenants).where(eq(s.tenants.slug, 'lpkcerdas')).limit(1)
  if (tenant) {
    const [existingExam] = await db
      .select()
      .from(s.exams)
      .where(and(eq(s.exams.tenantId, tenant.id), eq(s.exams.examType, 'marlins')))
      .limit(1)
    if (!existingExam) {
      const examId = newId('exm')
      await db.insert(s.exams).values({
        id: examId,
        tenantId: tenant.id,
        templateVersionId: simulationId,
        examType: 'marlins',
        title: 'Marlins Seafarers Test',
        description: 'Simulasi resmi 85 soal, 6 bagian, skor persentase 0–100.',
      })
      await db.insert(s.packages).values({
        id: newId('pkg'),
        tenantId: tenant.id,
        examId,
        examType: 'marlins',
        name: 'Marlins Preparation — 1 Percobaan',
        priceIdr: 100000,
        durationDays: 30,
        attemptLimit: 1,
        featuresJson: ['1x simulasi 85 soal', 'Skor persentase per bagian', 'Sertifikat digital'],
        sort: 4,
      })
      result.offering = true
    }
  }

  return result
}

if (import.meta.main) {
  patchMarlins()
    .then(async (result) => {
      console.log(
        `✓ data Marlins siap: profil ${result.profile ? 'dibuat' : 'ada'}, ${result.families} family baru, ${result.questions} soal baru, ${result.templates} template baru, offering ${result.offering ? 'dibuat' : 'ada'}`,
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
