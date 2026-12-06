# Rencana Frontend — Kirim (dibangun 14–17 Des 2026)

> Catatan rencana saja. Frontend TIDAK dibangun pada prep 6 Des 2026;
> folder ini sengaja hanya berisi rencana, supaya jendela bangun 8 Des
> dimulai dari kontrak + pipeline yang sudah terverifikasi.

## Tujuan

Halaman demo sederhana (satu halaman cukup) untuk juri:

1. **Kirim** — formulir: alamat penerima, jumlah USDC, tampilkan kurs IDR
   (snapshot dari kontrak) + perkiraan IDR yang diterima.
2. **Status** — daftar escrow: id, pengirim, penerima, jumlah, IDR,
   status (Active / Released / Cancelled).
3. **Terima** — tombol konfirmasi untuk penerima (memanggil `release`),
   tombol batal untuk pengirim (memanggil `cancel`).

## Pilihan teknologi (diputuskan saat bangun)

- Halaman statis + Stellar SDK JS (`@stellar/stellar-sdk`) memanggil
  kontrak testnet lewat RPC — tanpa backend sendiri.
- Wallet: Freighter (ekstensi browser) untuk tanda tangan transaksi
  testnet; fallback: tampilkan instruksi CLI bila Freighter tidak ada.
- Kurs IDR: snapshot kurs diambil dari kontrak saat deposit; sumber kurs
  live (mis. API publik) diputuskan saat bangun — bila tidak ada sumber
  yang andal, kurs dimasukkan manual saat deposit dan tercatat sebagai
  snapshot (sudah sesuai desain kontrak).

## Kriteria selesai

- Demo end-to-end di testnet: kirim → status Active → penerima
  konfirmasi → status Released, semua terlihat di halaman.
- Video demo direkam 18 Des.
