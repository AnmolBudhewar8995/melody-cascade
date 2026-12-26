# Tile Symphony

A piano-tile rhythm game for Android, with iPhone to follow. "Tile Symphony" is a working name, and the APK and app id still use the earlier one.

- `www/` is the whole game: `songs.js` holds the tunes, `engine.js` the rules, `audio.js` the piano sound.
- Every push to `main` tests the game, builds an APK, plays it on an Android emulator and, if all of that passes, publishes the APK under Releases.
- Latest APK: `https://github.com/AnmolBudhewar8995/sur-tap/releases/latest/download/SurTap.apk`

The tunes are public-domain compositions played by the in-game synth. No recordings are included.

Never commit signing keys or passwords. The test signing key lives in the GitHub Actions cache; if the cache expires, uninstall the old test app before installing a new one. `com.surtap.game` cannot be changed after the first Play Store upload.
