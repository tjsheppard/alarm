# Alarm

A calm bedside alarm clock for the [BUSY Bar](https://busy.app): the time in warm amber, with the weather, the sunrise or the sunset behind it if you like.

![The clock moving between its views, then its background being faded](docs/alarm.gif)

- Set the alarm with the wheel; a quick spin moves in bigger steps.
- 18 alarm sounds, which you can hear on the bar before you choose, and a snooze of 1 to 30 minutes.
- 13 animated weather scenes that move for a few seconds and then stand still, so nothing moves beside someone asleep.
- The next sunrise or sunset before the alarm, with the sun moving in real time.
- The brightness and the strength of the background, set from the wheel.
- 24-hour or AM/PM, Celsius or Fahrenheit.

![Six of the views: sunrise, a clear night, sunset, snow, a thunderstorm and the plain clock](docs/views.png)

## Controls

| Screen | Wheel | OK | Start | Back |
| --- | --- | --- | --- | --- |
| Setting the time | Changes the alarm time | Turns the alarm on. Held: choose a sound | Turns the alarm on | Goes back to the current time, then quits |
| Choosing a sound | Next or previous sound, played once the wheel rests | Chooses it | Chooses it | Leaves without a change |
| Alarm on | Next view: the time alone, with the alarm, the temperature, or the sunrise or sunset | The wheel sets the background, then the brightness, then the view again | | Turns the alarm off |
| Setting the background or brightness | Changes it | Goes on to the next | | Done; so are 5 seconds without a turn |
| Ringing | | Snoozes | Stops the alarm | Stops the alarm |

The first start asks for the clock style and the sound. After that, both can be changed in the app's settings, called Setup in the BUSY Bar's menu, with the location, the weather, the snooze length and the progress line.

## Good to know

- The alarm only rings while the app is running. The BUSY Bar does not start apps by itself, so after a restart or a power cut the app has to be opened and the alarm turned on again.
- It plays at the volume the bar is set to, and stops by itself after 10 minutes.
- It keeps to the time of day when the clocks change overnight. A snooze keeps its length.
- The weather needs the bar to be on Wi-Fi; a phone connected over Bluetooth is not enough. Without it the back display says so, and the alarm, the sunrise and the sunset work as always.

## Privacy

The weather comes from [Open-Meteo](https://open-meteo.com). It is sent the location rounded to about a kilometer, when the app opens and every 30 minutes while an alarm is on. With the location on Auto, that is the main city of the bar's time zone, whose position the app knows itself. The sunrise and sunset are worked out on the bar. Nothing else leaves it.

## How it works

The app is TypeScript, run by the BUSY Bar's own JavaScript engine.

| File | What is in it |
| --- | --- |
| `src/main.ts` | The app: its screens, the buttons and the wheel, the alarm itself |
| `src/appmeta/` | The manifest, the settings screen and the icons |
| `src/animations/`, `src/images/`, `src/sounds/` | The weather scenes, two small pictures and the sounds that go into the app |
| `shared/device.ts` | The few calls to the bar's HTTP API the app makes |
| `shared/settings.ts` | Reads the app's settings |
| `shared/sun.ts` | Sunrise and sunset, worked out from the location |
| `shared/weather.ts` | The weather, from Open-Meteo |
| `shared/cities.ts` | Where the cities of the bar's time zones are |
| `tools/bar-fetch.mjs` | Lets `npm run app:install` and the like talk to the bar on Node 26 |
| `tools/weather-art.py` | Draws the scenes and the pictures: `python3 tools/weather-art.py` |
| `sounds/` | The original sounds, where they come from and how to add one |

A few things that are not obvious from the code:

- **Two layers.** The front display is a background (black, the weather, or the sun's sky) with information over it. The wheel sets how strong the background is, and the information turns from amber to cream with a dark outline so that it always reads.
- **Brightness.** It belongs to the whole bar, so the app puts it back when the alarm is turned off, or at its next start if it was closed before it could.
- **Settings.** An app can read its settings but not write them, and the bar's settings screen cannot play a sound. That is why the sound and the clock style are chosen in the app and kept there. One picked in the settings wins, and the app then stops offering the choice.
- **Weather.** Open-Meteo has no codes for haze and wind, so they are worked out from the visibility and the gusts. After 2 hours without an answer the weather goes until there is a new one.
- **Speed.** The bar's processor is small. It reads the app's code every time the app opens, which takes about a second for 28 KB and much longer for more, so the app talks to the bar's API directly and takes only types from BUSY's library. Drawing is slow too: the app sends only what changed, the front display first, and skips pictures it has no time for when the wheel turns quickly. The emulator is far faster than a real bar, so judge speed on a bar.
- **Scenes.** Each weather scene is an animation the bar plays by itself. It stops on its last picture, and plays again only as a new element, so the app switches between two.
- **Pictures.** The bar takes none larger than its display, 72x16, and keeps one in memory by its name until it restarts. Restart it after redrawing a picture.

## Build it

With Node 26 (24 works too) and a BUSY Bar connected over USB:

```sh
npm ci
npm run typecheck
npm run build         # dist/app.tom_sheppard.alarm.tgz
npm run app:install
npm run app:run
```

For a bar on Wi-Fi, add `-- --addr <host>` to the last two. The app needs firmware 1.3.1 or later.

Pushing a git tag that matches the `version` in `src/appmeta/manifest.json` builds the app and attaches it to a GitHub release.

## License

The app is under the [MIT License](LICENSE). The alarm sounds are not: they come from the Android Open Source Project, under the [Apache License 2.0](sounds/LICENSE), as [sounds/README.md](sounds/README.md) says. The weather data is by [Open-Meteo](https://open-meteo.com), under CC BY 4.0, and free for apps without ads or subscriptions.
