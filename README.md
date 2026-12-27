# Phosphor

A music player for Windows and Android with a digital dash modelled on the 80s Nissan 300ZX (Z31).

Phosphor is a fork of [Muriel](https://github.com/cloverscripts/riff-muriel) by cloverscripts, which is based on [Riff](https://github.com/rootscripts/riff) by rootscripts. Both are MIT licensed.

> Independent and non-commercial. Not affiliated with Nissan, YouTube, Google, SoundCloud, Spotify or Apple. It hosts no music. Use it for private listening and only download music you have the right to. See [LEGAL.md](LEGAL.md).

## What is different from Muriel

- **The dash.** Segmented digits, a tachometer sweep, a red zone. On Windows the sweep shows the music's spectrum; on the phone it shows the position in the song, and dragging it seeks. Settings > Theme > Accent color recolors all of it.
- **Autoplay.** A song picked from search is followed by its album, its artist, then similar songs. Other versions of the same song are left out.
- **Paste links.** Any number of YouTube and Spotify links at once, to songs, albums or playlists: play, save or download them all. Spotify songs are matched on YouTube.
- **Downloads page.** Every download in one list with its progress. Pause, cancel or retry one song or all of them. The list survives a restart.
- **Your own music.** Android: tick the folders on your phone and all their songs are added at once, played from where they are. Windows: add files or a whole folder.
- **Playlist files.** Opens .m3u and .m3u8 playlists from Musicolet and other players. Files named by yt-dlp are recognised by their YouTube id, so the playlist also works on your other device.
- **Complete files.** Album, year, track number, genre, cover and lyrics (timed ones when there are any) are written into each downloaded file, on Windows and Android.
- **Match downloads.** Press Sync to compare two linked devices, then one button downloads the new songs on each, whichever app saved them. Nothing is compared or downloaded until you press. Each device downloads its own copy.
- **Pick many songs.** Select songs in any list and add them to a playlist together, or press Add songs on the playlist.
- **Recently added.** Files lists what came onto the device in the last 1 to 30 days.

## Get the .exe and .apk

1. Create an empty GitHub repository called `phosphor` and push this folder to it (branch `main`).
2. Open the repository's **Actions** tab. "Windows build" and "Android build" run on every push.
3. The files appear under **Releases**: `Phosphor.exe` in `windows-latest`, `Phosphor.apk` in `android-latest`.

The links in the app point to `McKenyu7777/phosphor`. If your repository is called something else, replace that text in the project.

### Android signing key (do this before you share the APK)

Without a key the APK is test-signed, and Android makes you uninstall the old version before each update. Make a key once, with a password of your own:

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore phosphor.p12 -alias phosphor -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 phosphor.p12 > phosphor.p12.txt
```

In the repository, open Settings > Secrets and variables > Actions and add `PHOSPHOR_KEYSTORE_B64` (the contents of `phosphor.p12.txt`) and `PHOSPHOR_KEYSTORE_PASSWORD`. Keep `phosphor.p12` safe and out of the repository: updates need the same key.

### QR pairing page (optional)

Pairing by code works without this. For the QR code to open the app, turn on Settings > Pages > Source: GitHub Actions, then run the Pages workflow.

## Run it from source (Windows)

Needs Node.js 18 or newer.

```bash
npm install
npm start
```

`npm test` runs the tests. `npm run dist` makes an installer in `dist/`.

## Data

Windows: `%LOCALAPPDATA%\Phosphor`. A Muriel or Riff backup file can be restored in Settings.

## Optional: Discord status

The switch in Settings does nothing until you do this. Create an application named Phosphor at discord.com/developers and put its ID in `discord-presence.js`.

## License

MIT. See [LICENSE](LICENSE). Original Riff code (c) rootscripts; Muriel changes (c) cloverscripts. The Barlow font is under the SIL Open Font License.
