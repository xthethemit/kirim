# Kirim — Remitansi mini di Stellar (Build Your Bridge Hackathon)

**Trek:** 1 — Payments & Remittances (Rise In x Stellar, Build Your Bridge)
**Tim:** xthethemit (solo)
**Status:** prep 6 Des 2026 — kontrak escrow + pipeline testnet siap; frontend dibangun 14–17 Des.

## Masalah

Mengirim uang lintas negara itu mahal dan lambat: biaya perantara tinggi,
kurs tidak transparan, dan penerima tidak tahu kapan uang benar-benar sampai.
Untuk pekerja migran Indonesia, selisih beberapa persen saja berarti besar.

## Solusi

**Kirim** adalah aplikasi remitansi mini di Stellar:

1. Pengirim mengirim USDC (testnet) lewat kontrak escrow Soroban.
2. Kontrak mengunci dana dan menyimpan snapshot kurs IDR saat pengiriman.
3. Penerima di Indonesia melihat jumlah IDR yang akan diterima + status payout.
4. Dana lepas ke penerima saat ia mengonfirmasi terima; pengirim bisa
   membatalkan sebelum rilis dan dananya kembali.

## Arsitektur

```
kirim/
├── contracts/escrow/        # Kontrak Soroban (Rust)
│   └── src/lib.rs           # deposit / release / cancel / get / idr_value
├── frontend/                # Dibangun 14–17 Des (lihat frontend/PLAN.md)
└── Cargo.toml               # Workspace
```

### Kontrak `escrow`

| Fungsi | Siapa | Efek |
|---|---|---|
| `deposit(sender, receiver, amount, idr_rate) -> u64` | pengirim | Buat escrow `Active`, kembalikan id |
| `release(id)` | penerima | `Active` → `Released` (dana lepas) |
| `cancel(id)` | pengirim | `Active` → `Cancelled` (dana kembali) |
| `get(id) -> Escrow` | siapa saja | Baca satu escrow |
| `idr_value(id) -> i128` | siapa saja | Perkiraan nilai IDR (`amount * idr_rate / 10_000_000`) |

Satu `Escrow` menyimpan: `id`, `sender`, `receiver`, `amount` (stroop USDC,
1 USDC = 10.000.000), `idr_rate` (snapshot kurs IDR per 1 USDC),
`status` (`Active` / `Released` / `Cancelled`).

Setiap perubahan status menuntut otorisasi alamat yang tercatat
(`require_auth`) — pengirim tidak bisa merilis, penerima tidak bisa
membatalkan, dan escrow yang sudah rilis/batal tidak bisa diubah lagi.

**Catatan kejujuran:** pada tahap prep ini kontrak menyimpan pencatatan
escrow di storage-nya sendiri. Pemindahan USDC sungguhan lewat Stellar
Asset Contract (token USDC testnet) disambungkan pada tahap bangun 10–13 Des.

## Alat Stellar yang dipakai

- **Soroban** — smart contract Rust (soroban-sdk 30.0.0, CLI stellar/soroban 30.0.1)
- **Stellar testnet** — deploy + uji end-to-end (bukan mainnet)
- **Friendbot** — pendanaan akun testnet
- **Stellar Passport** — profil builder @xthethemit (repo ini tertaut sebelum 20 Des)

## Cara jalan

Prasyarat: Rust 1.100.1+, target `wasm32-unknown-unknown`,
Soroban CLI 30.x (`soroban --version`).

```sh
# 1. Tes unit (semua fungsi + jalur gagal)
cargo test

# 2. Build WASM kontrak
soroban contract build

# 3. Deploy ke testnet (identitas testnet, lihat PREP-2026-12-06.md)
soroban keys generate kirim-test --network testnet
soroban keys fund kirim-test --network testnet
soroban contract deploy \
  --wasm target/wasm32-unknown-unknown/release/escrow.wasm \
  --source kirim-test --network testnet

# 4. Coba deposit di testnet
soroban contract invoke --id <CONTRACT_ID> --source kirim-test \
  --network testnet -- deposit \
  --sender <ALAMAT_PENGIRIM> --receiver <ALAMAT_PENERIMA> \
  --amount 50000000 --idr_rate 16500
```

## Rencana bangun 8–20 Des

- 8–9 Des: setup (selesai di prep 6 Des) + repo tertaut di Passport
- 10–13 Des: sambung token USDC testnet ke escrow + tes
- 14–17 Des: frontend demo (kirim → status → terima)
- 18 Des: demo end-to-end di testnet + video demo
- 19 Des: isi Submission Draft
- 20 Des: submit pagi
