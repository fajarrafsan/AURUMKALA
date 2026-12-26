# AURUMKALA

AURUMKALA adalah API dan dashboard untuk melihat, menyimpan, dan
memantau harga emas Antam di toko Galeri 24 (Pegadaian) serta harga resmi UBS.

Namanya berasal dari *aurum* — emas, lambang unsur Au — dan *kala*, yaitu waktu.
Gabungan keduanya berarti "emas pada waktunya", sesuai tugas aplikasi ini: menyimpan
harga emas persis seperti yang berlaku pada satu titik waktu, lalu menjaganya
tetap bisa ditelusuri.

Fitur utama:

- harga terbaru per merek dan pecahan;
- harga buyback sesuai data yang diterbitkan sumber;
- harga buyback per gram, kalkulator berat, dan target harga perhiasan dari Jakarta Signature;
- cache agar situs sumber tidak dipanggil berlebihan;
- riwayat snapshot di database;
- pembaruan otomatis harga batangan Senin–Sabtu dan pemantauan buyback perhiasan setiap hari;
- sinkronisasi manual dari dashboard admin;
- ekspor Excel dan CSV, serta dokumentasi OpenAPI.

## Menjalankan aplikasi

Prasyarat: Java 21.

```powershell
$env:APP_ADMIN_PASSWORD='buat-kata-sandi-kuat'
.\mvnw.cmd spring-boot:run
```

Buka:

- API publik: http://localhost:8080/gold-price
- Login admin: http://localhost:8080/auth/login
- Dokumentasi API: http://localhost:8080/swagger-ui/index.html

Nama pengguna admin default adalah `admin`. Ubah dengan
`APP_ADMIN_USERNAME`. Jika `APP_ADMIN_PASSWORD` belum diisi, aplikasi membuat
kata sandi sementara dan menampilkannya sekali pada log saat mulai.

Secara bawaan, data tersimpan di database H2 pada folder `data`. Untuk
PostgreSQL, isi `DATABASE_URL`, `DATABASE_USERNAME`, dan
`DATABASE_PASSWORD`.

Saat aplikasi dipasang di internet, isi `APP_ADMIN_PASSWORD`, aktifkan
`COOKIE_SECURE=true`, dan batasi percobaan login pada reverse proxy. CORS
dinonaktifkan secara bawaan; isi `GOLD_PRICE_CORS_ALLOWED_ORIGINS` hanya bila
API publik memang akan dipakai oleh frontend dari domain lain.

Rincian endpoint, arti harga, cache, dan jadwal tersedia di
[`docs/gold-price-api.md`](docs/gold-price-api.md).

Dashboard menampilkan harga Antam di Galeri 24 dan UBS berdampingan. Pilih salah
satu kartu untuk membuka grafik, harga per pecahan, dan riwayatnya. Riwayat dan
grafik menggabungkan pengambilan yang isinya sama menjadi satu publikasi; setiap
pengambilan tetap dapat dilihat di **Log pengambilan**.

Di menu **Perhiasan**, pilih kadar dan masukkan berat dalam gram untuk
menghitung estimasi buyback. Simpan target rupiah per gram untuk mengetahui
kapan publikasi berikutnya mencapai target. Target tersimpan di browser ini.
Dashboard memeriksa target selama halamannya terbuka, juga saat Anda berpindah ke
tab lain. Jika browser mendukung notifikasi dan Anda memberi izin, pemberitahuan
juga muncul di perangkat.

## Hosting dev di Render

Blueprint di [render.yaml](render.yaml) membangun backend dari branch
`codex/render-dev` sebagai Web Service Docker dan membuat PostgreSQL di
region Singapura. Keduanya memakai paket Free. Render mengisi
`APP_ADMIN_PASSWORD` dengan kata sandi acak yang dapat diperiksa di tab
**Environment** pada layanan. Basis data hanya dapat diakses melalui jaringan
internal Render dan mulai dengan riwayat kosong.

Pakai URL HTTPS Web Service sebagai `EXPO_PUBLIC_AURUMKALA_API_URL`
ketika membangun APK. Render Free tidur setelah 15 menit tanpa trafik.
PostgreSQL Free berlaku 30 hari. [Batas paket Free](https://render.com/docs/free)

## Aplikasi mobile

Aplikasi React Native untuk Android dan iOS ada di folder
[`AURUMKALA-MOBILE`](../AURUMKALA-MOBILE/README.md), sejajar dengan folder backend.
Aplikasi memakai API Spring Boot untuk memantau harga, membuka riwayat, dan
mengekspor harga per pecahan. Panduan mobile menjelaskan cara menyambungkan
emulator atau ponsel ke backend.

## Pengujian

```powershell
.\mvnw.cmd test
node --test src/test/js/*.test.cjs
```
