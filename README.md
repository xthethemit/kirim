# Kirim — Remitansi mini di Stellar (Build Your Bridge Hackathon)

**Trek:** 1 — Payments & Remittances (Rise In x Stellar, Build Your Bridge)
**Tim:** xthethemit (solo)
**Status:** bangun selesai dimajukan 6 Des 2026 — kontrak escrow **v2** + frontend demo + transaksi Freighter (deposit/release/cancel) **terverifikasi live di testnet** (lihat bawah). Demo memakai aset uji KUSD — klaim USDC Circle 2x tidak pernah mendarat, utas faucet ditutup 8 Des 2026. Jendela bangun resmi: 8–20 Des 2026; submit 20 Des.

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
├── frontend/                # Demo 6 Des 2026 — halaman statis + Freighter (lihat frontend/PLAN.md)
└── Cargo.toml               # Workspace
```

### Kontrak `escrow`

| Fungsi | Siapa | Efek |
|---|---|---|
| `init(admin, token)` | deployer, sekali | Simpan admin + alamat token (SAC) |
| `deposit(sender, receiver, amount, idr_rate) -> u64` | pengirim | Tarik token ke kontrak, buat escrow `Active`, kembalikan id |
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

**Catatan kejujuran (diperbarui 6 Des 2026 malam):** kontrak **v2** sudah
memindahkan token sungguhan lewat Stellar Asset Contract — `deposit`
menarik token dari pengirim, `release` melepas ke penerima, `cancel`
mengembalikan ke pengirim. Siklus hidup terverifikasi di testnet dengan
aset uji KUSD (kontrak v2 `CB4E34S3KBOEQR67Z4AIUTT7G3R3OWWNPYEIYYJ2KGYACLAGPXSBL6QY`:
escrow 0 deposit → release, escrow 1 deposit → cancel, saldo tercek
di tiap langkah). Alamat token disimpan lewat `init(admin, token)` sekali
saat deploy; ganti aset = deploy ulang dengan alamat token berbeda.
USDC testnet bisa dipakai bila terperoleh di kemudian hari — tanpa ubah
logika (ganti alamat token di `init`). Demo memakai aset uji KUSD
(`KUSD:GCXOUJLGZ2TBWTYLQEL3JY5UP7LTANJ4YUCOQ2SEWUC47T4WMC3XNRP6`):
klaim 20 USDC dari faucet Circle 2x (6 Des, "Tokens sent") tidak pernah
mendarat di chain sesudah ±25 jam — utas faucet ditutup 8 Des 2026.
v1 tanpa transfer token tetap hidup di testnet sebagai bukti prep
(`CCIB3AUESQGOVZKD3CZGRGJ6OEWIARHHAOWYZPHFWFYDBX2T3S5TZYBK`).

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
cargo test --release

# 2. Build WASM kontrak
stellar contract build

# 3. Deploy ke testnet (identitas testnet, lihat PREP-2026-12-06.md)
stellar keys generate kirim-test --network testnet
stellar keys fund kirim-test --network testnet
stellar contract deploy \
  --wasm target/wasm32v1-none/release/escrow.wasm \
  --source kirim-test --network testnet

# 3b. Deploy SAC aset bila belum pernah dipakai kontrak mana pun
# (wajib — SAC yang belum di-deploy memberi "Contract not found" /
# "MissingValue" saat dipanggil; lihat V2-2026-12-06.md)
stellar contract asset deploy \
  --source kirim-test --network testnet \
  --asset KUSD:<ISSUER>

# 3c. Init kontrak v2 sekali (admin + alamat token SAC)
stellar contract invoke --id <CONTRACT_ID> --source kirim-test \
  --network testnet -- init \
  --admin <ALAMAT_ADMIN> --token <ALAMAT_SAC>

# 4. Coba deposit di testnet
stellar contract invoke --id <CONTRACT_ID> --source kirim-test \
  --network testnet -- deposit \
  --sender <ALAMAT_PENGIRIM> --receiver <ALAMAT_PENERIMA> \
  --amount 50000000 --idr-rate 16500
```

## Rencana bangun 8–20 Des (aktual vs rencana)

- 8–9 Des: setup — selesai di prep 6 Des (dimajukan)
- 10–13 Des: integrasi token — selesai 6 Des (kontrak v2 + siklus live KUSD)
- 14–17 Des: frontend demo — selesai 6 Des (halaman statis + Freighter;
  deposit/release/cancel via halaman terverifikasi live 6 Des malam:
  escrow 2 deposit → release, escrow 3 deposit → cancel, saldo tercek)
- 18 Des: video demo direkam
- 19 Des: isi Submission Draft
- 20 Des: submit pagi
- Repo tertaut di Stellar Passport — sebelum 20 Des (butuh ketukan pemilik di HP, Passport passkey-only)
