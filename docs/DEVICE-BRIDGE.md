# TJS Device Bridge

Hearing aids, cochlear implants (CI) and auditory brainstem implants (ABI) are programmed in each maker's own software on a Windows PC. For hearing aids that is Phonak Target, Oticon Genie 2, Signia Connexx, ReSound Smart Fit, Widex Compass and others, usually inside **Noah**. For implants it is Cochlear Custom Sound, MED-EL Maestro and AB SoundWave. A web page cannot talk to that software. The **TJS Device Bridge** is a small program on the fitting PC that picks up each fitting session as it is saved and offers it to TJS. TJS is open in the browser on the same PC, and the audiologist checks each session and imports it into the patient's **Devices** tab.

Nothing is saved in TJS without that check, and nothing is ever written back to the fitting software.

## What it needs

- Node.js 18 or later on the fitting PC.
- The TJS repository, or just its `bridge/` folder.
- Somewhere for sessions to come from:
  - **Export folder (works today, no licence).** Set Noah or the fitting software to export session files (XML) to a folder, then run the bridge with `--watch` on that folder.
  - **Live Noah link.** `--noah` needs the HIMSA Noah SDK and a HIMSA licence. Only HIMSA members can get these, so they are not included. `bridge/noah-api.js` is where that SDK plugs in. No hearing aid or implant maker offers a public API that a browser could use.

## Start it

```bash
node bridge/bridge.js --watch "C:\Noah\Export" --allow-origin https://your-tjs-site.example
```

```bash
npm run bridge:mock
```

The second command starts it with sample sessions, which is useful for training or trying it out.

It prints a **pairing code**. In TJS, open a patient, go to **Devices → Fitting PC**, type the code and choose **Pair**. Each code works once. The browser keeps a token, so you pair once per PC and browser.

Options:

| Option | Meaning |
|---|---|
| `--watch <folder>` | Read session files exported into this folder. The folder is checked every 3 seconds, which also works on network drives. |
| `--allow-origin <url>` | The TJS address that may use the bridge. You can give this option more than once. The default is `http://localhost:8080`. |
| `--port <n>` | The port to listen on. The default is 47820, which is the port TJS looks for. |
| `--data <folder>` | Where the bridge keeps its tokens and the list of sessions already imported. The default is `~/.tjs-bridge`. |
| `--mock`, `--mock-every <s>` | Sample sessions: a Phonak fine-tuning and a Cochlear mapping. |

## How sessions match patients

- **Patient:** in the fitting software, enter the patient's **TJS case code** (for example `SLT-26-010`) as the patient number. Sessions with that number appear on that patient's Devices tab. Sessions that match no patient are listed under "not matched", and can be imported into the patient you have open.
- **Device:** devices are matched by **serial number**. A new serial adds a device. A known one gets the new fitting session and firmware.
- **Implants:** T and C/M levels and impedances are imported per electrode when the export includes them.

## Check the export format first

Export files differ between makers and software versions. The parser (`bridge/noah-export.js`) reads the usual element names and ignores anything it does not recognise. These are the names it reads:

- **Patient:** `PatientNo`, `ExternalId`, `FirstName`, `LastName`
- **Session:** `SessionDate`, `FittingSoftware`, `Notes`
- **Device:** `Device`, `HearingInstrument`, `Implant` or `Processor`, with `Manufacturer`, `Model`, `SerialNumber`, `Firmware`, `Program`/`Name` and a `Side` attribute
- **Implant electrodes:** `Electrode` with `number`, `T`, `C` (or `M`/`MCL`) and `impedance`

Before relying on it, export one session from your software and compare it with what TJS shows. If your files use other names, add them to the lists in `noah-export.js`. The tests in `tests/bridge.test.js` show the expected shape.

## Security

- It listens only on `127.0.0.1`, so other computers on the network cannot reach it.
- It answers only the TJS addresses given with `--allow-origin`. It also answers Chrome's Private Network Access check, so an HTTPS TJS site can reach it.
- Every data request needs the token issued at pairing. Tokens are stored hashed. After five wrong codes the pairing code is replaced.
- TJS's Content-Security-Policy allows connections to `http://127.0.0.1:47820` only, and no other local address.
- Patient data stays on the fitting PC and in the TJS page open on it.
