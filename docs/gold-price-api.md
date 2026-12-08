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
