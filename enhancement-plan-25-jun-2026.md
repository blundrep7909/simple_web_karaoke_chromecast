# Enhancement Plan — 25 Jun 2026

## Immediate (after build fix)
- [ ] Search — pas enter/kirim langsung switch ke tab Pencarian ✅ (DONE)

## Audio
- [ ] **Equalizer built-in** — `android.media.audiofx.Equalizer` + `BassBoost` dari audio session ExoPlayer. Slider di soundboard.
- [ ] **Lyrics sync** — fetch dari LRCLib/Genius via server.js → scrolling teks di player container.
- [ ] **Sleep timer** — Stop in 15/30/60m. Coroutine delay + notif.

## Queue
- [ ] **Swipe hapus antrian** — `ItemTouchHelper.SimpleCallback` di RecyclerView. Swipe kiri = remove.

## Player
- [ ] **Gesture player** — double tap kiri/kanan (mundur/maju 10s), swipe up (fullscreen toggle), tap (show/hide timeline overlay).
- [ ] **Background wallpaper blur** — thumbnail blur jadi background player container (Glide + RenderScript). Glassmorphism.
- [ ] **Notification controls** — skip, play/pause dari notification. Pake `MediaSessionService`.
- [ ] **Transisi halus** — `postponeEnterTransition` biar gak kasar pas buka app.

## Visualizer
- [ ] **Warna per genre** — ambil dominan warna thumbnail → apply ke bar visualizer.

## Design
- [ ] **Landscape fullscreen** — player 100% layar, kontrol overlay transparan di bawah (timeline + play/pause + skip). Queue di tab kanan.
- [ ] **Micro-interactions** — tombol scale + alpha animasi pas ditekan.

## Web server (server.js)
- [ ] Endpoint API buat remote control dari web.
- [ ] WebSocket sync status playback ke device lain.
