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
- cache agar situs sumber tidak dipanggil berlebihan;
- riwayat snapshot di database;
- pembaruan otomatis Senin–Sabtu;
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

## Pengujian

```powershell
.\mvnw.cmd test
node --test src/test/js/*.test.cjs
```
