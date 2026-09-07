# API harga emas resmi

API membaca halaman publik resmi Antam dan UBS, menyimpan snapshot per merek,
dan menyediakan riwayat untuk dashboard. Nilai harga tetap mengikuti pecahan
dan istilah yang digunakan masing-masing penerbit.

## Endpoint

- `GET /gold-price`: daftar endpoint dan keterangan singkat.
- `GET /gold-price/latest?brand=ANTAM`: data resmi Antam terbaru.
- `GET /gold-price/latest?brand=UBS`: data resmi UBS terbaru.
- `GET /gold-price/fetch-external?brand=ANTAM`: alias untuk data terbaru.
- `GET /gold-price/history?brand=ANTAM&page=0&size=10`: riwayat snapshot.
- `POST /admin/api/gold-price/refresh?brand=ANTAM`: sinkronisasi manual dari
  sesi admin.

Parameter `brand` menerima `ANTAM` atau `UBS` tanpa membedakan huruf besar.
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

Antam dibaca dari:

- https://www.logammulia.com/id/harga-emas-hari-ini
- https://www.logammulia.com/id/sell/gold

API memakai tabel Emas Batangan standar. `sellPrice` adalah Harga Dasar,
`sellPriceWithTax` adalah kolom harga dengan pajak dari sumber, dan
`buybackPricePerGram` adalah buyback per gram. Aplikasi tidak mencampurkan
Gift Series, Batik, perak, atau perhiasan.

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

Sinkronisasi otomatis berjalan Senin–Sabtu pukul 08.45, 12.45, dan 16.45 WIB.
Konfigurasinya:

- `GOLD_PRICE_OFFICIAL_CACHE_SECONDS`
- `GOLD_PRICE_OFFICIAL_FAILURE_RETRY_SECONDS`
- `GOLD_PRICE_OFFICIAL_SCHEDULER_ENABLED`
- `GOLD_PRICE_OFFICIAL_SCHEDULE`
- `GOLD_PRICE_OFFICIAL_ZONE`

Antam dan UBS diproses terpisah agar kegagalan satu sumber tidak menghentikan
sumber lainnya.

## Dashboard admin

Dashboard tersedia di `/admin/harga-emas`. Login menggunakan
`APP_ADMIN_USERNAME` dan `APP_ADMIN_PASSWORD`. Sinkronisasi manual memakai
sesi admin dan perlindungan CSRF.

Dashboard menampilkan status sumber, seluruh pecahan, metadata publikasi,
perbandingan nilai satu gram, riwayat, grafik, pagination, dan ekspor CSV.

## Pengujian

```powershell
.\mvnw.cmd test
node --test src/test/js/*.test.cjs
```

Fixture parser memeriksa struktur publikasi kedua sumber. Pengujian lain
memeriksa cache, fallback per merek, penyimpanan riwayat, jadwal, kontrak API,
akses admin, perlindungan CSRF, serta perilaku dashboard.
