# Alarm sounds

The 18 sounds are not covered by the MIT license of this app. They come from the Android Open Source Project ([frameworks/base, data/sounds/alarms/material/ogg](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/data/sounds/alarms/material/ogg/)), Copyright The Android Open Source Project, under the Apache License 2.0 ([LICENSE](LICENSE)).

- The `.ogg` files here are unchanged. Some have a shorter name: `Awaken.ogg` is Android's `Awaken_OG7_1ch_48k.ogg`, for example.
- The `.snd` files in `src/sounds/`, which the app plays, are changed: cut to at most 5 seconds with a short fade at the end, and converted to raw 44.1 kHz mono 16-bit PCM.

```sh
ffmpeg -i sounds/X.ogg -t 5 -af afade=t=out:st=4.7:d=0.3 -ar 44100 -ac 1 -f s16le -acodec pcm_s16le src/sounds/X.snd
```

To add a sound, convert it like this, then add its name to `CUSTOM_SOUNDS` in `src/main.ts` and to the options of `sound` in `src/appmeta/settings.json`. If it is shorter than 5 seconds, add its length to `SOUND_SECONDS` in `src/main.ts` too.
