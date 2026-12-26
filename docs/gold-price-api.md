# API harga emas

API membaca harga emas Antam di toko Galeri 24 dan harga resmi UBS, menyimpan
snapshot per sumber, dan menyediakan riwayat untuk dashboard. Harga resmi Antam
tidak tampil di dashboard dan hanya tersedia lewat API. Nilai harga tetap
mengikuti pecahan dan istilah yang digunakan masing-masing penerbit.

## Endpoint

- `GET /gold-price`: daftar endpoint dan keterangan singkat.
- `GET /gold-price/latest?brand=ANTAM`: data resmi Antam terbaru.
- `GET /gold-price/latest?brand=ANTAM_GALERI24`: harga emas Antam di Galeri 24.
- `GET /gold-price/latest?brand=UBS`: data resmi UBS terbaru.
- `GET /gold-price/fetch-external?brand=ANTAM`: alias untuk data terbaru.
- `GET /gold-price/history?brand=ANTAM&page=0&size=10`: riwayat snapshot.
- `GET /gold-price/jewelry/buyback/latest`: harga buyback per gram untuk
  setiap kadar perhiasan yang dipublikasikan Jakarta Signature.
- `GET /gold-price/jewelry/buyback/publications?afterId=0`: perubahan harga yang
  sudah dicatat, untuk memeriksa target buyback yang disimpan di perangkat.
- `POST /admin/api/gold-price/refresh?brand=UBS`: sinkronisasi manual dari
  sesi admin.

Parameter `brand` menerima `ANTAM`, `ANTAM_GALERI24`, atau `UBS` tanpa
membedakan huruf besar. Jika tidak diisi, nilainya `ANTAM`.
`page` dimulai dari 0 dan `size` menerima 1 sampai 100.

Semua respons memakai bentuk:

```json
{
  "success": true,
  "message": "Harga resmi tersedia",
  "data": {}
}
```

Data terbaru berisi `quote`, `fetchedAt`, `cached`, `fallback`, dan
`warning`. Riwayat berisi `content`, `page`, `size`, `totalPages`, dan
`totalElements`.

## Harga buyback perhiasan

Endpoint publik `GET /gold-price/jewelry/buyback/latest` memakai bentuk respons
yang sama dengan harga terbaru. `quote` memuat `sourceName`, `sourceUrl`,
`currency` (`IDR`), `publishedDate` (tanggal sumber dengan format
`YYYY-MM-DD`), dan `prices`. Setiap baris harga berisi kategori `karat`
seperti `22K` atau `18K` dan angka `buybackPricePerGram` dalam rupiah. Ini
adalah harga per gram saat menjual kembali perhiasan ke penerbit.

Data dibaca dari [publikasi Jakarta Signature](https://www.jakartasignature.com/id/daily-buyback-price).
Respons terbaru juga memuat `snapshotId`, ID versi harga yang dapat digunakan
sebagai titik awal target. Backend memeriksa sumber sesuai masa cache harga
resmi (15 menit secara bawaan) ketika penjadwal aktif. Perubahan tanggal atau
harga per gram disimpan di database. Saat sumber gagal diakses, API bisa
mengembalikan harga tersimpan dengan `fallback: true` dan `warning`. Jika belum
ada harga tersimpan, API merespons HTTP 503 dengan `success: false`.

`publications` mengembalikan `data.items` yang berisi `id`, `publishedDate`, dan
`prices` untuk setiap versi yang ID-nya lebih besar daripada `afterId`, dari
yang terlama. `afterId` adalah bilangan bulat nonnegatif. Tiap halaman memuat
maksimal 100 versi. Selama `hasMore` bernilai `true`, gunakan ID item terakhir
sebagai `afterId` berikutnya. Permintaan ini membaca database dan tetap dapat
mengembalikan publikasi yang sebelumnya sudah dicatat saat sumber sedang gagal.
Target menggunakan ID terbaru saat disimpan dan tercapai sekali ketika harga
per gram pada publikasi berikutnya mencapai atau melebihi nominal target.

### Push notifikasi mobile

`PUT /gold-price/jewelry/buyback/push/subscription` menyimpan token Expo dan
mengganti daftar target untuk satu instalasi aplikasi. `DELETE` pada URL yang
sama menghapus pendaftaran dan menghentikan pengiriman berikutnya. Kedua
permintaan memakai `Authorization: Bearer <UUID-instalasi>`. Aplikasi membuat
dan menyimpan UUID acak di perangkat. Backend memakai hash UUID sebagai ID dan
tidak mengembalikan token maupun UUID dalam respons.

```json
{
  "expoPushToken": "ExpoPushToken[contoh-token-hanya-ilustrasi]",
  "targets": [
    {
      "armId": "9ed6f7b2-9c12-4c8d-b156-3f063cdd5065",
      "karat": "22K",
      "pricePerGram": 2000000,
      "afterId": 1,
      "completed": false
    }
  ]
}
```

Gunakan UUID `armId` yang baru setiap kali membuat atau mengganti target.
Pengiriman ulang `armId` yang sama mempertahankan posisi pemeriksaan dan
status pengiriman di backend. `completed: true` mempertahankan target yang
sudah didaftarkan tanpa memulai target lama yang telah tercapai di aplikasi.
Daftar boleh kosong dan menerima paling banyak 32 kadar yang berbeda.
Kadar yang diterima adalah `1K` sampai `24K`, boleh berakhiran `+` seperti
`24K+`. Isi permintaan paling besar 16 KB. Token yang sudah terdaftar pada instalasi lama, misalnya
setelah aplikasi dipasang ulang, dipindahkan ke instalasi yang baru.
Respons sukses menggunakan `data.registered` dan status HTTP 200. UUID yang
hilang atau salah menghasilkan 401, data yang salah 400, permintaan tanpa
`Content-Length` 411, isi yang terlalu besar 413, serta layanan push yang belum
aktif 503. Status 409 berarti pendaftaran yang sama sedang diproses; ulangi
beberapa saat lagi.

`JEWELRY_PUSH_ENABLED=true` mengaktifkan pendaftaran dan pengiriman push.
Backend memantau publikasi yang tersimpan dan mengirim pemberitahuan melalui
Expo ketika sebuah target tercapai. Aktifkan juga penjadwal harga agar
publikasi Jakarta Signature terus diperiksa saat aplikasi tutup. Jika fitur
Enhanced Security dinyalakan pada proyek Expo, atur `EXPO_PUSH_ACCESS_TOKEN`
di backend untuk mengautentikasi permintaan ke Expo.

## Sumber dan arti nilai

Harga resmi Antam (`ANTAM`) dibaca dari:

- https://www.logammulia.com/id/harga-emas-hari-ini
- https://www.logammulia.com/id/sell/gold

API memakai tabel Emas Batangan standar. `sellPrice` adalah Harga Dasar,
`sellPriceWithTax` adalah kolom harga dengan pajak dari sumber, dan
`buybackPricePerGram` adalah buyback per gram. Aplikasi tidak mencampurkan
Gift Series, Batik, perak, atau perhiasan.

Situs Antam saat ini menolak permintaan dari aplikasi (HTTP 403). Karena itu
`ANTAM` tidak ikut jadwal otomatis, dan API mengembalikan salinan terakhir atau
HTTP 503 selama penolakan berlangsung.

Harga Antam di Galeri 24 dibaca dari:

- https://galeri24.co.id/harga-emas

Galeri 24 adalah toko emas anak perusahaan Pegadaian. Nilainya adalah harga toko
tersebut, bukan harga dari Antam, sehingga `priceType` berisi `retailer` dan
riwayatnya terpisah dari `ANTAM`. Hanya bagian ANTAM biasa yang dibaca; Retro,
Batik, dan Non Pegadaian diabaikan. `sellPrice` adalah Harga Jual dan
`buybackPrice` adalah Harga Buyback. Pecahan yang ditulis Rp0 untuk harga jual
berarti sedang tidak dijual dan tidak disimpan.

UBS dibaca dari:

- https://ubslifestyle.com/harga-buyback-hari-ini/

`sellPrice` adalah Harga Beli pada halaman UBS dan `buybackPrice` adalah
Harga Jual (Buyback) untuk pecahan tersebut. Kolom pajak dibiarkan kosong jika
sumber tidak menerbitkannya.

Nominal disajikan sebagai angka JSON dalam IDR per pecahan, kecuali nilai yang
secara eksplisit diberi nama `PerGram`. Riwayat dimulai sejak aplikasi
menyimpan snapshot pertama.

## Cache dan kegagalan sumber

Cache default berlaku 900 detik. Setelah kedaluwarsa, permintaan berikutnya
mencoba membaca sumber dan menyimpan snapshot baru. Bila sumber sementara gagal,
salinan terakhir untuk merek yang sama dapat dikembalikan dengan
`fallback: true` dan sebuah `warning`. Jika belum pernah ada salinan,
responsnya HTTP 503.

Aplikasi tidak mengganti merek, membuat estimasi spot, atau mengisi angka yang
tidak diterbitkan. Perubahan susunan halaman resmi dapat membuat parser menolak
data sampai integrasinya diperbarui.

## Jadwal

Galeri 24 dan UBS disinkronkan otomatis Senin–Sabtu pukul 08.45, 12.45, dan
16.45 WIB.
Konfigurasinya:

- `GOLD_PRICE_OFFICIAL_CACHE_SECONDS`
- `GOLD_PRICE_OFFICIAL_FAILURE_RETRY_SECONDS`
- `GOLD_PRICE_OFFICIAL_SCHEDULER_ENABLED`
- `GOLD_PRICE_OFFICIAL_SCHEDULE`
- `GOLD_PRICE_OFFICIAL_ZONE`

Setiap sumber diproses terpisah agar kegagalan satu sumber tidak menghentikan
sumber lainnya.

## Dashboard admin

Dashboard tersedia di `/admin/harga-emas`. Login menggunakan
`APP_ADMIN_USERNAME` dan `APP_ADMIN_PASSWORD`. Sinkronisasi manual memakai
sesi admin dan perlindungan CSRF.

Dashboard menampilkan status sumber, seluruh pecahan, metadata publikasi,
perbandingan nilai satu gram, riwayat, grafik, dan pagination.
Sumbernya Galeri 24 dan UBS; perbandingan hanya menyebut yang lebih murah bila
tanggal publikasi keduanya sama.

Harga per pecahan dapat diunduh dalam dua format:

- **Excel** (`.xlsx`): tabel berformat dengan selisih, harga per gram, dan
  keterangan sumber.
- **CSV**: isi yang sama tanpa format. Pemisah kolomnya titik koma dan desimalnya
  koma, sesuai pengaturan regional Indonesia.

## Pengujian

```powershell
.\mvnw.cmd test
node --test src/test/js/*.test.cjs
```

Fixture parser memeriksa struktur publikasi setiap sumber. Pengujian lain
memeriksa cache, fallback per merek, penyimpanan riwayat, jadwal, kontrak API,
akses admin, perlindungan CSRF, serta perilaku dashboard.
