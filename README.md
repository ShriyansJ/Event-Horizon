<img src="installer/icon.png" width="64" height="64" alt="">

# Event Horizon

A storage manager for Windows whose whole interface is a black hole. The files, folders and apps on your drives orbit it as planets: the larger the planet, the more space it takes, and the closer it is, the longer it has gone unchanged. Drag one into the hole and it goes to the Recycle Bin.

**[See the website](https://event-horizon.eventhorizonapp.workers.dev)**

![Three planets are chosen, dragged into the black hole together, and land in the Recycle Bin. Then the app is asked to free up 50 GB.](docs/clip.webp)

*The interface is the real one. The files in these pictures are invented, so that nobody's own files are on show.*

## Open it

Download the installer from the [latest release](../../releases/latest) and run it. It needs 64-bit Windows 10 or 11 and no administrator rights. The installer isn't signed yet, so Windows may warn that it comes from an unknown publisher.

When there is a newer version, the app tells you. Press **Update now** and it downloads the update, closes, installs it and opens again. It never updates without that click.

## What it does

- **Frees up the amount you ask for.** Say 50 GB, and it ticks the safest things that add up to it. You look through the list and decide.
- **Takes several things at once.** Hold Ctrl and click planets, or draw a box around them, then drag one into the hole and they all go.
- **Shows what grew.** Compare a drive with yesterday, last week or last month.
- **Keeps what you want kept.** Anything on your keep list is never suggested.
- **Finds photos that look alike**, such as five shots of the same moment, and lets you leaf through them before anything goes.
- **Goes back in time.** Slide through your earlier scans and watch planets grow and shrink.
- **Says which programs you don't use**, with when you last opened each one and its own uninstaller.
- **Moves large things to another drive** when they don't have to go.
- **Tells you how the drive is doing** when you open it: what it gained, mostly from what, and when it will be full.
- **Finds identical files**, old installers, caches, leftovers and large things you haven't touched in years.
- **Shows the same drive in other ways:** as galaxies by type, as a list, or as a map of blocks.

| Free up space | What grew |
| --- | --- |
| ![A list of safe things to delete that add up to 25 GB](docs/free-up.webp) | ![The folders that gained the most in the last seven days](docs/what-grew.webp) |
| **Time travel** | **Four colours for the disc** |
| ![The drive as it was two months ago, with a chart to slide along](docs/time-travel.webp) | ![The same drive around a blue disc](docs/blue.webp) |
| **Right-click a planet** | **Galaxies by type** |
| ![The menu for a planet: look inside, show in File Explorer, keep, move, delete](docs/menu.webp) | ![Pictures, videos, games and the rest, each as a galaxy](docs/galaxy.webp) |

## What it will and won't do to your files

- It never deletes anything by itself.
- What you delete goes to the Recycle Bin, where you can restore it. Emptying the bin always asks first, and so does deleting something the bin has no room for.
- Windows' own files and installed programs can't be thrown in. Programs are removed with their own uninstaller.
- When files are identical, or photos look alike, one of them always stays.

## Privacy

What the app finds on your drives stays on your PC, together with its settings, earlier scans and the clean-up history, in `%LocalAppData%\EventHorizon`. The app goes online for one thing: once a day it asks GitHub whether there is a newer version. It sends nothing about you or your files, and you can turn it off in Settings. If you press Update now, it downloads the installer from this project's releases, and runs it only if it matches the fingerprint GitHub lists for it.

## Build it

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download) and [Node.js](https://nodejs.org) 22 or newer.

| To | Run |
| --- | --- |
| Start it | `dotnet run --project src/EventHorizon -c Release` |
| Run the tests | `dotnet run --project tests/EventHorizon.Tests -c Release` |
| Make `dist\app` and the installer | `dotnet build installer` |
| Make the pictures on this page | `node docs/example/record.mjs` |

[docs/SIGNING.md](docs/SIGNING.md) says how to sign the installer once there is a certificate.

## Where things are

- `src/EventHorizon.Core` reads the drives, sorts what it finds, looks for identical files, and is the only part that changes files. `Files/Protection.cs` decides what may be deleted or moved.
- `src/EventHorizon` is the window. `ui/src` is the interface in TypeScript, and `ui/src/space` draws the hole and the planets.
- `tests` holds the checks. They only ever delete files they made themselves.
- `docs/example` holds the invented files for the pictures. The app never loads them.
- `design` keeps the mock-ups the app was built from.
- `website` builds and publishes [the website](https://event-horizon.eventhorizonapp.workers.dev). Its design is in `design/website`.

## Licence

[MIT](LICENSE): use, change and share it as you like. The typeface, Geist, has a licence of its own, the SIL Open Font License, which comes with the app as `fonts-license.txt`.

Created in [T3 Code](https://t3.codes).
