/**
 * Mengisi blog platform dengan artikel awal (konten SEO seed).
 *
 * Jalankan: bun run db:blog (atau otomatis lewat `bun run db:scoring`)
 *
 * Idempoten: artikel dicocokkan per (tenant, locale, slug). Artikel yang sudah
 * ada TIDAK ditimpa — edit manual admin/superadmin tetap aman. Semua artikel
 * milik platform (tenant_id NULL), bahasa Indonesia dulu, dua topik juga
 * tersedia dalam bahasa Inggris dengan slug sama (pasangan hreflang).
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db } from './client'
import * as s from './schema'
import { newId } from '../lib/ids'
import { slugify, readingMinutes, autoExcerpt } from '../../shared/blog'

interface SeedArticle {
  locale: 'id' | 'en'
  slug: string
  title: string
  category: string
  tags: string[]
  excerpt?: string
  seoTitle?: string
  seoDescription?: string
  publishedAt: string // ISO tanggal
  content: string
}

const AUTHOR = 'Tim Toeflynk'

const ARTICLES: SeedArticle[] = [
  {
    locale: 'id',
    slug: 'perbedaan-toefl-itp-toefl-ibt-dan-toeic',
    title: 'Perbedaan TOEFL ITP, TOEFL iBT, dan TOEIC',
    category: 'Panduan',
    tags: ['TOEFL ITP', 'TOEFL iBT', 'TOEIC'],
    seoTitle: 'TOEFL ITP vs iBT vs TOEIC: Beda Format, Biaya, dan Kegunaan',
    seoDescription:
      'Bingung pilih TOEFL ITP, iBT, atau TOEIC? Panduan ringkas perbedaan format, skor, dan kegunaan masing-masing untuk beasiswa, kampus, dan kerja.',
    publishedAt: '2026-12-05',
    content: `Hampir setiap pekan ada pertanyaan yang sama masuk ke layanan pelanggan: "saya diminta Toefl 450, yang mana yang harus saya ambil?" Pertanyaan sepele, tapi jawabannya menentukan uang dan waktu Anda. Tes yang salah pilih tidak akan diterima pemberi kerja atau kampus — walau skornya bagus.

Tiga tes paling sering dicampuradukkan di Indonesia adalah TOEFL ITP, TOEFL iBT, dan TOEIC. Ketiganya benar-benar berbeda, bukan sekadar versi baru-lama dari tes yang sama.

## TOEFL ITP: paling umum untuk kebutuhan domestik

TOEFL ITP (Institutional Testing Program) adalah tes berbasis kertas yang dijalankan lembaga atau institusi, bukan langsung oleh ETS. Skornya berkisar **310–677** dan menguji tiga bagian: Listening, Structure & Written Expression, dan Reading. Tidak ada bagian berbicara atau menulis esai di format standarnya.

Karena harganya jauh lebih murah dan hasilnya keluar cepat, ITP menjadi standar de facto untuk:

- syarat kelulusan atau sidang skripsi di banyak universitas,
- syarat administrasi pelamar kerja (biasanya diminta minimal 450–500),
- seleksi internal perusahaan dan instansi pemerintah.

Yang perlu dicatat: ITP **bukan** tes yang diterima untuk pendaftaran universitas luar negeri. Kalau targetnya beasiswa ke luar, ini bukan pilihan yang tepat.

## TOEFL iBT: untuk beasiswa dan kuliah di luar negeri

TOEFL iBT (internet-based test) adalah versi resmi ETS untuk keperluan internasional. Skornya **0–120** dan mencakup empat keterampilan penuh: Reading, Listening, Speaking, dan Writing — masing-masing 30 poin. Durasi tesnya sekitar dua jam, dijalankan di pusat tes resmi atau dari rumah (Home Edition) dengan pengawasan kamera.

Nilainya diakui hampir semua universitas luar negeri. Konsekuensinya: biaya tes jauh lebih mahal (sekitar USD 180–205 untuk Indonesia) dan hasil keluar dalam 4–8 hari.

## TOEIC: tes bahasa Inggris untuk dunia kerja

TOEIC (Test of English for International Communication) menguji bahasa Inggris konteks kantor: rapat, surel, perjalanan bisnis, pengadaan. Format standarnya hanya Listening dan Reading, skor **10–990**. Ada modul Speaking & Writing terpisah bila perusahaan memintanya.

Perusahaan multinasional, penerbangan, dan perhotelan adalah pengguna terbesar TOEIC. Beberapa instansi juga mengganti syarat TOEFL dengan TOEIC karena konten tesnya lebih dekat dengan pekerjaan sehari-hari.

## Ringkasan pilihan

- **Kelulusan kampus, syarat kerja, administrasi di dalam negeri** → TOEFL ITP.
- **Beasiswa, kuliah, atau pindah ke luar negeri** → TOEFL iBT (atau IELTS).
- **Karier di perusahaan internasional** → TOEIC.

Masih ragu? Cek dulu dokumen yang meminta skor: perhatikan rentang skornya. Kalau tertulis "minimum 500" berformat 310–677, itu ITP. Kalau tertulis "band 6.5" itu IELTS, dan kalau "80 dari 120" itu iBT.

Untuk persiapan ITP, mulailah dari [struktur tes TOEFL ITP](/blog/struktur-tes-toefl-itp) agar Anda tahu apa yang dihadapi, lalu [lakukan simulasi ujian](/blog/manfaat-simulasi-ujian-toefl-sebelum-hari-h) sebelum tes sesungguhnya.`,
  },
  {
    locale: 'id',
    slug: 'struktur-tes-toefl-itp',
    title: 'Struktur Tes TOEFL ITP: Listening, Structure, dan Reading',
    category: 'Panduan',
    tags: ['TOEFL ITP', 'struktur tes', 'persiapan ujian'],
    seoTitle: 'Struktur Tes TOEFL ITP: Jumlah Soal, Waktu, dan Tipe Soal',
    seoDescription:
      'Panduan struktur tes TOEFL ITP: 50 soal Listening, 40 Structure, 50 Reading, durasi sekitar dua jam, dan bagaimana setiap bagian dinilai.',
    publishedAt: '2026-12-12',
    content: `Menghadapi tes tanpa tahu bentuk soalnya itu seperti naik gunung tanpa peta. TOEFL ITP sebenarnya konsisten formatnya sudah bertahun-tahun, jadi sekali Anda paham strukturnya, tidak ada kejutan di hari tes.

## Gambaran umum

TOEFL ITP adalah tes berbasis kertas dengan tiga bagian, total sekitar **115 menit** dan **140 soal pilihan ganda**. Skor akhir berada di rentang 310–677 dan dihitung dari skor tiap bagian yang sudah dikonversi — bukan jumlah jawaban benar langsung (lihat [cara menghitung skor TOEFL ITP](/blog/cara-menghitung-skor-toefl-itp)).

## Bagian 1: Listening Comprehension (50 soal, ±35 menit)

Listening dibagi tiga jenis soal:

1. **Part A** (30 soal) — percakapan pendek antara dua orang, satu pertanyaan per percakapan. Biasanya menanyakan apa topik, maksud, atau kelanjutan pembicaraan.
2. **Part B** (8 soal) — percakapan lebih panjang, dua sampai tiga pertanyaan per percakapan.
3. **Part C** (12 soal) — ceramah atau pidato pendek, masing-masing diikuti tiga sampai empat pertanyaan.

Audio hanya diputar **sekali**. Ini alasan utama banyak peserta kehilangan poin di bagian ini: mereka mencoba menerjemahkan setiap kata dan tertinggal di kalimat berikutnya. Latih telinga untuk menangkap ide utama, bukan kata per kata.

## Bagian 2: Structure & Written Expression (40 soal, 25 menit)

Bagian ini menguji tata bahasa lewat dua format:

- **Structure** (15 soal) — kalimat rumpang dengan pilihan kata atau frasa yang tepat. Dominan menguji pilihan kata ganti, kesesuaian subjek-predikat, dan urutan kata.
- **Written Expression** (25 soal) — empat bagian kalimat diberi garis bawah, pilih mana yang salah. Biasanya masalah kesesuaian jumlah kata benda, bentuk kata kerja, dan perangkai kalimat.

25 menit untuk 40 soal terasa cepat. Peserta yang hafal pola kesalahan yang paling sering muncul (kata ganti, kata kerja, kata sandang, urutan kata sifat) biasanya menyelesaikan bagian ini paling efisien.

## Bagian 3: Reading Comprehension (50 soal, 55 menit)

Lima teks bacaan akademik dengan sekitar sepuluh pertanyaan per teks. Jenis pertanyaannya:

- ide pokok dan judul yang cocok,
- detail tertentu (sering dengan kata kunci yang bisa dicari di teks),
- kosakata dalam konteks,
- referensi kata ganti,
- inferensi atau "apa yang dapat disimpulkan".

Strategi yang paling banyak dipakai: baca pertanyaan dulu, temukan kata kuncinya, lalu cari bagian teks yang relevan. Membaca seluruh teks secara teliti sebelum melihat soal jarang selesai tepat waktu.

## Persiapan yang sesuai struktur

Bagi waktu latihan sesuai bobot tes: Listening dapat porsi paling besar (35 menit ujian, 50 soal), lalu Reading, lalu Structure. Setelah paham formatnya, langkah berikutnya adalah [melakukan simulasi dengan kondisi tes sesungguhnya](/blog/manfaat-simulasi-ujian-toefl-sebelum-hari-h) — dua jam penuh tanpa jeda, tanpa kamus, dengan timer.`,
  },
  {
    locale: 'id',
    slug: 'cara-menghitung-skor-toefl-itp',
    title: 'Cara Menghitung Skor TOEFL ITP dengan Benar',
    category: 'Skor',
    tags: ['skor TOEFL', 'TOEFL ITP', 'konversi skor'],
    seoTitle: 'Cara Menghitung Skor TOEFL ITP: 310–677 dari Tiga Bagian',
    seoDescription:
      'Skor TOEFL ITP bukan jumlah jawaban benar dikali tiga. Pelajari cara konversi skor per bagian (31–68) menjadi skor total 310–677 beserta contohnya.',
    publishedAt: '2026-12-18',
    content: `Salah satu miskonsepsi paling umum soal TOEFL ITP: "saya benar 90 dari 140, berarti skor saya 643?" Tidak begitu. Skor ITP dihitung lewat konversi, dan memahami mekanismenya membantu Anda tahu bagian mana yang paling menggerakkan skor total.

## Tiga skor bagian, satu skor total

Setiap bagian tes diberi **skor konversi** dalam rentang 31–68 (Reading maksimal 67). Rentang mentahnya (jumlah soal) dikonversi lewat tabel konversi yang berbeda untuk setiap bentuk tes. Skor total kemudian dihitung:

> (Listening + Structure & Written Expression + Reading) × 10 ÷ 3

Hasilnya dibulatkan ke bawah ke kelipatan tiga terdekat. Rentang totalnya **310–677**.

## Contoh perhitungan

Anggap hasil Anda:

- Listening: 40 benar dari 50 → skor konversi 56
- Structure: 32 benar dari 40 → skor konversi 58
- Reading: 42 benar dari 50 → skor konversi 53

Skor total = (56 + 58 + 53) × 10 ÷ 3 = 556,67 → dibulatkan ke kelipatan 3 → **555**.

Perlu ditekankan: angka "benar → skor konversi" di atas hanya ilustrasi. Tabel konversi resmi berbeda antar bentuk tes, dan yang menentukan adalah bentuk tes yang Anda kerjakan. Yang konstan adalah rentangnya (31–68 per bagian) dan rumus penggabungannya.

## Bagian mana yang paling berpengaruh?

Semua bagian bobotnya sama di rumus total. Artinya, menambah 10 poin skor konversi di bagian terlemah Anda sama nilainya dengan di bagian terkuat. Dalam praktiknya, bagi kebanyakan orang Indonesia bagian yang paling cepat naik adalah Structure — pola tata bahasanya terbatas dan bisa dipelajari langsung, sedangkan Listening dan Reading menuntut akumulasi jam latihan.

## Kesalahpahaman yang sering terjadi

- **"Skor saya 450 berarti persentase 66%"** — tidak ada dasarnya. 450 adalah posisi pada skala 310–677, bukan persentase jawaban benar.
- **"Soal yang sulit bernilai lebih besar"** — di ITP semua soal berbobot sama; yang berbeda adalah kurva konversi per bentuk tes.
- **"Skor bagian bisa dibandingkan antar orang"** — bisa, tapi hanya lewat skor konversi, bukan jumlah benar.

## Cara praktis mengecek kesiapan

Latihan dengan sistem yang langsung menghitung skor konversi, bukan sekadar jumlah benar. Saat mengikuti [simulasi ujian TOEFL](/blog/manfaat-simulasi-ujian-toefl-sebelum-hari-h) di platform yang benar, Anda akan melihat skor total format ITP langsung setelah submit — dan tahu persis berapa yang perlu ditambah untuk mencapai target, misalnya [skor 500 untuk melamar kerja](/blog/tips-skor-toefl-500-untuk-melamar-kerja).`,
  },
  {
    locale: 'id',
    slug: 'tips-skor-toefl-500-untuk-melamar-kerja',
    title: 'Tips Mencapai Skor TOEFL 500 untuk Melamar Kerja',
    category: 'Tips',
    tags: ['skor 500', 'melamar kerja', 'persiapan'],
    seoTitle: '7 Langkah Menembus Skor TOEFL 500 untuk Syarat Kerja',
    seoDescription:
      'Skor TOEFL 500 adalah syarat umum pelamar kerja di Indonesia. Panduan realistis dari menilai posisi awal, jadwal belajar, sampai hari tes.',
    publishedAt: '2026-12-23',
    content: `Ambang skor 500 mungkin muncul paling sering di lowongan kerja Indonesia: BUMN, perbankan, perusahaan manufaktur, sampai sebagian instansi kementerian. Angkanya terkesan sembarang, tapi posisinya di skala 310–677 membuatnya bisa dicapai siapa pun dengan persiapan yang terstruktur — termasuk yang bahasa Inggrisnya berkarat sejak kuliah.

## 1. Ukur posisi awal sebelum belajar apa pun

Latihan satu set penuh (140 soal, dua jam) dan lihat skornya. Hasilnya menentukan strategi:

- di bawah 400 → mulai dari fondasi kosakata dan tata bahasa dasar, siapkan 8–12 pekan,
- 400–470 → perbaikan terarah di dua bagian terlemah, 4–8 pekan,
- di atas 470 → fokus simulasi dan manajemen waktu, 2–4 pekan.

Tanpa titik awal, semua rencana belajar hanya tebakan.

## 2. Targetkan Structure dulu

Dari tiga bagian, Structure & Written Expression paling murah dalam arti tenaga per poin. Kesalahannya berulang dari tahun ke tahun: kesesuaian subjek dan predikat, kata ganti, bentuk kata kerja setelah to be, perangkai kalimat, dan urutan kata sifat. Menghafal dua lusin pola ini biasanya menaikkan skor bagian ini 5–10 poin konversi dalam hitungan pekan.

## 3. Bangun kosakata lewat listening, bukan daftar kata

Menghafal daftar 2.000 kata jarang berhasil untuk orang sibuk. Yang lebih bertahan: dengar percakapan dan ceramah bahasa Inggris secara rutin (podcast, rekaman kuliah) sambil mencatat kata yang tertangkap sebagian. Kata yang Anda dengar berulang dalam konteks masuk jauh lebih cepat daripada yang dihafal dari daftar — dan bagian Listening ITP memang berbentuk percakapan dan ceramah.

## 4. Latih pace, bukan cuma ketepatan

Di bagian Reading, 50 soal dalam 55 menit berarti sekitar satu menit per soal. Banyak peserta dengan kemampuan baca bagus tetap kehabisan waktu karena membaca teks terlalu rapi. Latihan dengan timer sejak awal — bukan menjelang tes.

## 5. Jadwal yang realistis mengalahkan jadwal yang ideal

Satu jam sehari, lima hari sepekan, lebih efektif daripada enam jam sekali sepekan. Blok waktunya pendek dan spesifik: Senin–Rabu Structure, Kamis Listening, Jumat Reading, akhir pekan review kesalahan. Buku catatan kesalahan (setiap soal yang salah ditulis ulang dengan alasannya) adalah alat paling sederhana yang paling sering diabaikan.

## 6. Dua simulasi penuh minimum

Sebelum hari tes, minimal dua kali simulasi lengkap dua jam. Yang diukur bukan hanya skor, tapi keluhan fisik: mata lelah, fokus turun di bagian terakhir, panik saat audio lewat. Semuanya bisa dikurangi dengan latihan [simulasi yang menyerupai kondisi tes](/blog/manfaat-simulasi-ujian-toefl-sebelum-hari-h).

## 7. Hari tes

Tidur cukup malam sebelumnya (menghafal malam tes tidak menambah apa pun), datang lebih awal, dan jangan menghabiskan waktu di satu soal. Bagian Structure misalnya: 25 menit untuk 40 soal berarti soal yang macet lebih dari setengah menit lebih baik ditandai dan dilewati.

Kalau syaratnya tercantum "TOEFL 500" dan Anda sudah mengukur posisi awal di kisaran 430, realistisnya butuh tiga sampai enam pekan persiapan. Mulai dari mengukur, lalu kerjakan sesuai jadwal — bukan sesuai mood.`,
  },
  {
    locale: 'id',
    slug: 'manfaat-simulasi-ujian-toefl-sebelum-hari-h',
    title: 'Kenapa Simulasi Ujian TOEFL Berpengaruh ke Hasil Akhir',
    category: 'Persiapan',
    tags: ['simulasi ujian', 'persiapan', 'TOEFL ITP'],
    seoTitle: 'Manfaat Simulasi Ujian TOEFL Sebelum Tes Sesungguhnya',
    seoDescription:
      'Simulasi ujian bukan cuma latihan soal: melatih daya tahan dua jam, manajemen waktu per bagian, dan menurunkan kecemasan di hari tes. Ini alasannya.',
    publishedAt: '2026-12-28',
    content: `Ada dua jenis peserta yang datang dengan kemampuan bahasa setara, tapi hasilnya berbeda jauh: yang satu pernah mengerjakan tes penuh dua jam berkali-kali, satunya baru latihan soal per bagian. Selisihnya biasanya bukan soal kemampuan bahasa — melainkan daya tahan dan pengelolaan waktu. Keduanya hanya bisa dilatih lewat simulasi.

## Empat hal yang hanya terlatih lewat simulasi penuh

**Daya tahan fokus.** TOEFL ITP berlangsung sekitar dua jam dengan 140 soal. Bagian Reading datang saat konsentrasi sudah menurun. Tanpa latihan penuh, banyak peserta yang bagus di dua bagian pertama menurun tajam di Reading. Fokus dua jam itu otot — yang hanya terbentuk dengan melatihnya penuh.

**Manajemen waktu nyata.** Mengerjakan bagian Structure dalam isolasi dengan waktu santai berbeda rasanya dengan mengerjakannya setelah 35 menit listening. Angka pace yang Anda butuhkan (sekitar satu menit per soal di Reading, setengah menit di Structure) hanya teruji dalam kondisi penuh.

**Mengenal alur tes.** Instruksi bagian, cara audio diputar, perpindahan antar bagian — semua ini sebaiknya sudah familiar sebelum hari tes. Kejutan kecil di ruang tes menghabiskan energi mental yang seharusnya dipakai untuk menjawab.

**Menurunkan kecemasan.** Sebagian besar kepanikan hari-H bukan karena soalnya sulit, tapi karena tidak tahu apa yang akan terjadi berikutnya. Peserta yang sudah tahu persis formatnya datang dengan suasana hati yang berbeda — dan itu berpengaruh pada kecepatan membaca dan pengambilan keputusan.

## Yang dianalisis setelah simulasi

Skor simulasi memang penting, tapi data yang lebih berguna ada di dalamnya:

- **Pola jawaban salah per jenis soal** — misalnya selalu salah di soal kosakata Reading, atau Part B listening. Itu target latihan berikutnya.
- **Soal yang ditinggalkan** — posisi soal yang kosong biasanya menunjukkan di mana waktu habis.
- **Waktu per bagian** — kalau Structure selesai di 15 menit tapi Reading tidak tuntas, pembagian waktu perlu diatur ulang.

Simulasi sekali tanpa analisis hanya mengukur; simulasi berulang dengan perbaikan antar sesi yang benar-benar menaikkan skor. Dua sampai tiga sesi dengan jeda satu pekan biasanya cukup untuk melihat tren.

## Cara menjalankan simulasi yang benar

- Kondisi serupa tes: dua jam tanpa jeda, tanpa kamus, tanpa kabur ke media sosial di tengah tes.
- Waktu yang sama dengan jadwal tes Anda bila memungkinkan — tubuh punya ritme fokus.
- Sistem yang menghitung [skor format ITP](/blog/cara-menghitung-skor-toefl-itp) langsung, bukan sekadar jumlah jawaban benar.

Platform [Toeflynk](/) menyediakan simulasi TOEFL ITP lengkap 140 soal dengan skor otomatis, review jawaban per soal, dan sertifikat — dirancang persis untuk jenis latihan di atas. Sebelum mengambil tes resmi, satu atau dua simulasi di sini jauh lebih murah daripada tes resmi yang harus diulang.`,
  },
  {
    locale: 'id',
    slug: 'panduan-persiapan-ielts-untuk-pemula',
    title: 'Panduan Persiapan IELTS untuk Pemula',
    category: 'Panduan',
    tags: ['IELTS', 'beasiswa', 'persiapan'],
    seoTitle: 'Mulai Belajar IELTS: Panduan Persiapan dari Nol',
    seoDescription:
      'Baru mau mulai IELTS? Panduan pemula: pilih Academic atau General Training, memahami band 0–9, jadwal belajar per keterampilan, dan hari tes.',
    publishedAt: '2026-12-31',
    content: `Berbeda dengan TOEFL ITP yang skornya satu angka, IELTS menilai empat keterampilan terpisah — Listening, Reading, Writing, Speaking — masing-masing dengan band 0–9, lalu dirata-rata menjadi skor keseluruhan. Beasiswa biasanya meminta keseluruhan minimal 6.0–7.0 dengan tidak ada komponen di bawah ambang tertentu. Artinya Anda tidak boleh lemah di satu keterampilan saja; nilai rata-rata yang bagus bisa terkunci karena Speaking 5.5.

## Academic atau General Training?

- **Academic** — untuk pendaftaran kuliah dan beasiswa studi. Reading dan Writing berisi materi akademik.
- **General Training** — untuk migrasi kerja atau imigrasi. Materinya konteks sehari-hari dan kantor.

Cek dulu persyaratan institusi tujuan sebelum memilih; keduanya tidak saling dipertukarkan.

## Peta jalan untuk pemula

**Minggu 1–2: kenali format.** Kerjakan satu set contoh penuh (tanpa menghafal apa pun dulu). Tujuannya bukan skor, tapi tahu bentuk soal: Listening empat bagian, Reading tiga teks, Writing dua tugas, Speaking tiga bagian wawancara.

**Minggu 3–6: keterampilan terlemah dulu.** Untuk kebanyakan orang Indonesia, dua titik beratnya Writing dan Speaking:

- *Writing Task 1* (Academic) meminta mendeskripsikan grafik atau tabel dalam 150 kata — latih pola: perkenalan, gambaran umum, detail. *Task 2* esai 250 kata dengan struktur yang konsisten.
- *Speaking* dinilai kelancaran, kosakata, tata bahasa, dan pelafalan. Cara latihannya satu: bicara. Rekam jawaban Anda untuk pertanyaan umum (hobi, kota asal, rencana studi), dengarkan kembali, ulangi.

**Minggu 7–8: set penuh berkala.** Satu set penuh sepekan dengan kondisi tes, sisanya latihan terarah dari kesalahan yang tercatat.

## Beberapa kesalahan yang hemat waktu dihindari

- Menghafal esai atau jawaban template. Penguji menandai jawaban yang terdengar dihafal dan menilainya lebih rendah.
- Memakai kata rumit yang penggunaannya keliru. Band Writing naik dari kosakata yang **dipakai tepat**, bukan yang terdengar canggih.
- Menunda latihan Speaking sampai menjelang tes. Ini keterampilan yang paling lambat naik dan paling menghukum bila disiapkan mendadak.

## Kapan tesnya?

Ambil tes saat hasil set penuh Anda stabil di target atau sedikit di atasnya — bukan saat "merasa siap". Tes IELTS mahal dan hasilnya butuh beberapa hari; mengambilnya terlalu dulu hanya membuang kesempatan.

Kalau target Anda masih TOEFL ITP untuk keperluan dalam negeri, mulailah dari [perbedaan ITP, iBT, dan TOEIC](/blog/perbedaan-toefl-itp-toefl-ibt-dan-toeic) untuk memastikan pilihan tesnya — dan [struktur TOEFL ITP](/blog/struktur-tes-toefl-itp) bila ternyata ITP yang Anda butuhkan.`,
  },

  /* --------------------------- versi bahasa Inggris --------------------------- */
  {
    locale: 'en',
    slug: 'perbedaan-toefl-itp-toefl-ibt-dan-toeic',
    title: 'TOEFL ITP vs TOEFL iBT vs TOEIC: What Is the Difference?',
    category: 'Guide',
    tags: ['TOEFL ITP', 'TOEFL iBT', 'TOEIC'],
    seoTitle: 'TOEFL ITP vs iBT vs TOEIC: Format, Scores, and Use Cases',
    seoDescription:
      'TOEFL ITP, iBT, and TOEIC serve different purposes. A short guide to their formats, score ranges, and which test fits study, work, or visa goals.',
    publishedAt: '2026-12-05',
    content: `Every week, someone asks us the same question: "I need a TOEFL score of 450 — which test should I take?" It sounds trivial, but choosing the wrong test means wasted money and a score nobody accepts.

The three tests most often confused in Indonesia are TOEFL ITP, TOEFL iBT, and TOEIC. They are genuinely different exams, not old and new versions of the same one.

## TOEFL ITP: the common choice for domestic requirements

TOEFL ITP (Institutional Testing Program) is a paper-based test administered by local institutions rather than directly by ETS. Scores range from **310 to 677** across three sections: Listening, Structure & Written Expression, and Reading. The standard format has no speaking or essay section.

Because it is inexpensive and results come back quickly, ITP has become the de facto standard for:

- graduation requirements at many Indonesian universities,
- job application requirements (typically a 450–500 minimum),
- internal selections by companies and government agencies.

One caveat: ITP is **not** accepted for admission to universities abroad. If your target is an overseas scholarship, this is the wrong test.

## TOEFL iBT: for scholarships and study abroad

TOEFL iBT (internet-based test) is the official ETS version for international purposes. Scores range from **0 to 120** and cover all four skills — Reading, Listening, Speaking, and Writing — worth 30 points each. The test runs about two hours at an authorized center or at home (Home Edition) with camera monitoring.

Virtually every university abroad accepts it. The trade-offs are a much higher fee (around USD 180–205 for Indonesia) and results within 4–8 days.

## TOEIC: English for the workplace

TOEIC (Test of English for International Communication) measures English in office contexts: meetings, emails, business travel, procurement. The standard format covers Listening and Reading only, scored **10–990**. Separate Speaking & Writing modules exist when employers request them.

Multinational companies, airlines, and hospitality chains are the largest TOEIC users. Some agencies have replaced TOEFL requirements with TOEIC because its content is closer to daily work.

## A quick decision guide

- **Graduation, domestic job requirements, internal administration** → TOEFL ITP.
- **Scholarships or studying abroad** → TOEFL iBT (or IELTS).
- **Careers at international companies** → TOEIC.

Still unsure? Check the document that requires the score and look at the range. A "minimum 500" on the 310–677 scale means ITP; a "band 6.5" means IELTS; "80 out of 120" means iBT.

If you are preparing for ITP, start with the [TOEFL ITP test structure](/blog/struktur-tes-toefl-itp), then [run a full practice test](/blog/manfaat-simulasi-ujian-toefl-sebelum-hari-h) before the real one.`,
  },
  {
    locale: 'en',
    slug: 'struktur-tes-toefl-itp',
    title: 'TOEFL ITP Test Structure: Listening, Structure, and Reading',
    category: 'Guide',
    tags: ['TOEFL ITP', 'test structure', 'preparation'],
    seoTitle: 'TOEFL ITP Structure: Question Counts, Timing, and Types',
    seoDescription:
      'The TOEFL ITP test structure explained: 50 Listening, 40 Structure, 50 Reading questions, roughly two hours total, and how each section is scored.',
    publishedAt: '2026-12-12',
    content: `Walking into a test without knowing its format is like climbing a mountain without a map. TOEFL ITP has kept the same format for years, so once you understand the structure, there are no surprises on test day.

## Overview

TOEFL ITP is a paper-based test with three sections — about **115 minutes** and **140 multiple-choice questions** in total. The final score ranges from 310 to 677 and is computed from converted section scores, not raw correct counts (see [how TOEFL ITP scores are calculated](/blog/cara-menghitung-skor-toefl-itp)).

## Section 1: Listening Comprehension (50 questions, ~35 minutes)

Listening has three question types:

1. **Part A** (30 questions) — short conversations between two speakers, one question each, usually about topic, purpose, or what comes next.
2. **Part B** (8 questions) — longer conversations with two to three questions each.
3. **Part C** (12 questions) — short talks or lectures followed by three to four questions.

The audio plays **once**. This is why so many test-takers lose points here: they try to translate every word and fall behind. Train yourself to catch the main idea instead of individual words.

## Section 2: Structure & Written Expression (40 questions, 25 minutes)

This section tests grammar through two formats:

- **Structure** (15 questions) — incomplete sentences where you choose the word or phrase that fits. It mostly tests pronoun choice, subject–verb agreement, and word order.
- **Written Expression** (25 questions) — four parts of a sentence are underlined; pick the one that is wrong. Common issues: noun count, verb forms, and adjective order.

Twenty-five minutes for 40 questions goes fast. Candidates who know the most frequent error patterns usually finish this section most comfortably.

## Section 3: Reading Comprehension (50 questions, 55 minutes)

Five academic passages with roughly ten questions each. Question types include:

- main idea and best title,
- specific details (often searchable by keyword),
- vocabulary in context,
- pronoun reference,
- inference ("what can be concluded").

The most common strategy: read the questions first, find the keywords, then locate the relevant part of the passage. Reading every passage carefully before seeing the questions rarely finishes on time.

## Preparation that matches the structure

Divide practice time by section weight: Listening gets the largest share (35 minutes, 50 questions), then Reading, then Structure. Once the format is familiar, the next step is a [full-length simulation under real test conditions](/blog/manfaat-simulasi-ujian-toefl-sebelum-hari-h) — two hours straight, no dictionary, with a timer.`,
  },
]

export interface PatchBlogResult {
  inserted: number
  skipped: number
  slugs: string[]
}

/** Sisipkan artikel seed yang belum ada. Tidak pernah menimpa artikel yang sudah ada. */
export async function patchBlog(): Promise<PatchBlogResult> {
  let inserted = 0
  let skipped = 0
  const slugs: string[] = []

  for (const article of ARTICLES) {
    const existing = await db
      .select({ id: s.blogPosts.id })
      .from(s.blogPosts)
      .where(
        and(
          isNull(s.blogPosts.tenantId),
          eq(s.blogPosts.locale, article.locale),
          eq(s.blogPosts.slug, article.slug),
        ),
      )
      .limit(1)

    if (existing.length > 0) {
      skipped += 1
      continue
    }

    await db.insert(s.blogPosts).values({
      id: newId('blg'),
      tenantId: null,
      locale: article.locale,
      slug: article.slug,
      title: article.title,
      excerpt: article.excerpt ?? autoExcerpt(article.content),
      content: article.content,
      category: article.category,
      categorySlug: slugify(article.category),
      tagsJson: article.tags,
      authorName: AUTHOR,
      seoTitle: article.seoTitle ?? null,
      seoDescription: article.seoDescription ?? null,
      status: 'published',
      publishedAt: new Date(article.publishedAt),
      readingMinutes: readingMinutes(article.content),
    })

    inserted += 1
    slugs.push(article.slug)
  }

  return { inserted, skipped, slugs }
}
