<img src="installer/icon.png" width="64" height="64" alt="">

# Event Horizon

A storage manager for Windows whose whole interface is a black hole. The files, folders and apps on your drives orbit it as planets: the larger the planet, the more space it takes, and the closer it is, the longer it has gone unchanged. Drag one into the hole and it goes to the Recycle Bin.

## Open it

Download the installer from the [latest release](../../releases/latest) and run it. It needs 64-bit Windows 10 or 11 and no administrator rights. The installer isn't signed, so Windows may warn that it comes from an unknown publisher.

## Build it

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download) and [Node.js](https://nodejs.org) 22 or newer.

| To | Run |
| --- | --- |
| Start it | `dotnet run --project src/EventHorizon -c Release` |
| Run the tests | `dotnet run --project tests/EventHorizon.Tests -c Release` |
| Make `dist\app` and the installer | `dotnet build installer` |

## Where things are

- `src/EventHorizon.Core` reads the drives, sorts what it finds, looks for identical files, and is the only part that changes files. `Files/Protection.cs` decides what may be deleted or moved.
- `src/EventHorizon` is the window. `ui/src` is the interface in TypeScript, and `ui/src/space` draws the hole and the planets.
- `tests` holds the checks. They only ever delete files they made themselves.
- `design` keeps the mock-ups the app was built from.

The app keeps its settings and the last scan in `%LocalAppData%\EventHorizon`. Nothing leaves the PC.

Created in [T3 Code](https://t3.codes).
