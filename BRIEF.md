BRIEF BANGUN — TAMENG (entri SLAY HACKS 2026, Devpost)
Mandor: Muse. Pembangun: Xingchi (OpenCode, gpt-6.1-sol) di VPS Instabox blacktoshi-1.
Repo kerja: /data/workspace/tameng (disk persisten). Tenggat submisi: Selasa 8 Des 2026 05:00 WIB. Target internal: produk bisa didemo penuh paling lambat 6 Des 2026.

== PRODUK ==
TAMENG adalah perisai anti-penipuan untuk komunitas online (grup Telegram/Discord kripto dan umum).
Pengguna menempel tautan, alamat dompet/kontrak BSC, atau isi pesan mencurigakan; TAMENG memberi vonis
AMAN / WASPADA / SCAM dengan skor risiko 0-100 dan daftar bukti yang bisa dibaca manusia awam.
Nilai jual: bukan satu model AI, melainkan DEWAN beberapa pemeriksa (heuristik lokal + cek on-chain +
lapisan AI bila kunci tersedia) yang masing-masing memberi suara beserta alasannya — vonis selalu
menyebutkan buktinya, dan keputusan akhir untuk grup tetap di tangan admin manusia.

== ARSITEKTUR (wajib) ==
- Node.js 22 murni, TANPA dependensi berbayar; server HTTP bawaan Node + berkas statis. Tanpa database
  eksternal: penyimpanan JSON di folder data/ (log vonis + statistik).
- Berjalan lokal di VPS: `node server.js` membuka http://localhost:3001 (port dari env PORT, bawaan 3001).
- Struktur modul:
  server.js          — HTTP server + API
  lib/urlcheck.js    — analisis tautan: punycode/homograf, domain mirip merek terkenal (jarak edit),
                       pemendek URL, TLD/ekstensi mencurigakan, kata kunci phishing (login, verify,
                       claim, airdrop, seed, dsb.), skema non-https untuk halaman login.
  lib/chaincheck.js  — cek alamat BSC via RPC publik https://bsc-mainnet.public.blastapi.io:
                       alamat valid, kontrak atau dompet biasa, nama/simbol token bila kontrak token,
                       umur kode tidak dinilai (jangan mengarang data yang tidak bisa diambil).
  lib/msgcheck.js    — analisis isi pesan: pola "gandakan uang", admin palsu, minta seed phrase/
                       private key, hadiah palsu, tekanan waktu, tautan di dalam pesan (diekstrak
                       lalu dinilai urlcheck).
  lib/council.js     — menggabungkan semua pemeriksa menjadi vonis: skor tertimbang, daftar bukti
                       per pemeriksa, vonis akhir AMAN (<35) / WASPADA (35-64) / SCAM (>=65).
  lib/aicouncil.js   — lapisan AI OPSIONAL: hanya aktif bila env AI_BASE_URL + AI_API_KEY terisi
                       (endpoint kompatibel OpenAI). Meminta sampai 3 pendapat model dan merangkum;
                       bila tidak terisi, fungsi ini diam dan vonis heuristik tetap lengkap.
  lib/store.js       — simpan setiap pemeriksaan ke data/checks.json (waktu, jenis, ringkasan aman
                       TANPA menyimpan seed phrase/kunci apa pun secara utuh — sensor pola sensitif),
                       dan hitung statistik sederhana.
  public/            — halaman web checker (satu halaman, Bahasa Inggris dengan istilah jelas):
                       kotak tempel besar, tombol Check, kartu vonis berwarna (hijau/kuning/merah),
                       daftar bukti, contoh uji sekali klik, panel statistik (total cek, jumlah SCAM).
  bot/telegram.js    — bot Telegram opsional: hanya jalan bila env TELEGRAM_BOT_TOKEN terisi.
                       Perintah /cek <teks|tautan|alamat> membalas vonis ringkas; di grup, pesan yang
                       mengandung tautan/alamat otomatis diperiksa dan dibalas peringatan bila SCAM.
                       Long polling, tanpa webhook.
  test/cases.json    — minimal 12 kasus uji berlabel (tautan resmi aman, domain mirip merek, pesan
                       gandakan uang, minta seed phrase, alamat kontrak BNBbaby, alamat dompet biasa,
                       pesan netral, dsb.) + test/run.mjs yang menjalankan mesin terhadap kasus dan
                       mencetak PASS/FAIL per kasus.
  README.md          — nama, masalah, solusi, cara jalan (node server.js), cara mengaktifkan lapisan
                       AI dan bot Telegram, tangkapan layar disebut sebagai placeholder, lisensi MIT.

== ATURAN KERJA ==
- Semua dalam Bahasa Inggris di dalam produk (UI, README) kecuali istilah vonis boleh dwibahasa seperlunya.
- JANGAN memasukkan kunci API/token apa pun ke dalam kode atau repo. Semua rahasia lewat env.
- JANGAN mengarang kemampuan: pemeriksa hanya boleh mengklaim sinyal yang benar-benar ia hitung.
- Setiap modul harus bisa jalan walau jaringan mati, kecuali chaincheck (gagal jaringan = bukti
  "tidak dapat diverifikasi", bukan vonis aman).
- Selesai tiap sesi: tulis STATUS.txt di root repo: yang sudah jadi, cara menjalankan, hasil
  test/run.mjs terakhir (jumlah PASS/FAIL), dan sisa pekerjaan. Jangan menghapus STATUS.txt sesi
  sebelumnya — tambahkan bagian baru bertanggal.

== DEFINISI SELESAI (gerbang mandor) ==
1. `node server.js` jalan dan halaman checker terbuka.
2. `node test/run.mjs` minimal 10 dari 12 kasus PASS.
3. API POST /api/check menerima {input} dan membalas JSON {verdict, score, evidence[]} untuk
   tiga jenis masukan: tautan, alamat BSC, teks pesan.
4. README lengkap. STATUS.txt terbaru ada.
