-- Database lama membatasi kolom brand pada ANTAM dan UBS. Kedua perintah aman dijalankan
-- berulang kali di H2 dan PostgreSQL, dan tidak mengubah isi data.
ALTER TABLE IF EXISTS official_gold_snapshot DROP CONSTRAINT IF EXISTS official_gold_snapshot_brand_check;
ALTER TABLE IF EXISTS official_gold_snapshot ALTER COLUMN brand SET DATA TYPE VARCHAR(32);
