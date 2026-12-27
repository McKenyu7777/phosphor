# Phosphor: design (approved 2026-12-27)

**Why:** a personal twist on Muriel (MIT, based on Riff) for Windows and Android: one name, one Z31-dash look, devices that can be brought level, and autoplay that behaves like YouTube Music.

**Goals**
1. Name "Phosphor" on every platform, own app ID and data folders, installs next to Muriel. Original copyright notices stay.
2. Nissan 300ZX (Z31) digital-dash interface: black glass, VFD glow, segmented digits, unlit segments faintly visible, tell-tale buttons. Blue-green by default; the existing accent picker recolors the whole display. Song lists use a readable font. Stacks vertically on phones.
3. A search click plays that one song, then a radio: same artist and same album first, drifting to similar songs. Other versions of a song just heard are skipped. Playlists/albums keep playing in order.
4. One paste-a-link box: YouTube or Spotify track, album or playlist, with Play / Save / Download.
5. Download matching is manual: press Check, see what each device lacks, confirm, then download. No automatic comparison.

**Non-goals:** remote control, moving files between devices (each fetches its own copy), decrypting Spotify audio (songs are matched on YouTube), iOS builds.

**Approaches for matching downloads:** (a) automatic on connect: least effort, surprises on mobile data; (b) manual check then confirm: **chosen by the user**; (c) direct file transfer: heavy, needs both open for the whole transfer.

**Builder's calls:** playlists/favorites/history keep syncing automatically as before; only downloads are manual. The other device must be open to answer a check.
