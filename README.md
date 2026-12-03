# Cloudhopper ✈️

A little 3D flight simulator that runs in your web browser, built with JavaScript and [Three.js](https://threejs.org/).

Take off from a valley runway, fly through 10 gold rings around a mountainous island, then land back where you started.

## Features

- A low-poly island generated from noise: mountains, a valley, lakes, forests, clouds and the sea
- A simplified but real flight model: thrust, lift, drag, stalls, landing gear and brakes
- A beginner-friendly **flight assist** (press `X` to turn it off for barrel rolls)
- A HUD with an artificial horizon, speed, altitude, vertical speed, G-force and throttle
- A ring course with a timer and saved best times, plus a marker pointing to the next ring
- Chase and cockpit cameras, synthesised engine and wind sounds, crash effects, stall and terrain warnings

## Running it

There's no build step and nothing to install except Python, but browsers block JavaScript modules opened straight from a file, so you need a local web server:

```powershell
python serve.py
```

Then open <http://localhost:8000>. (`serve.py` is a tiny server that turns off caching, so a normal refresh always shows your latest code changes.)

## Controls

| Key | Action |
| --- | --- |
| `W` / `S` (or `↑` / `↓`) | Nose down / nose up |
| `A` / `D` (or `←` / `→`) | Roll left / right, steer on the ground |
| `Q` / `E` | Rudder |
| `R` / `F` | Throttle up / down |
| `Space` | Wheel brakes |
| `C` | Chase / cockpit camera |
| `X` | Flight assist on / off |
| `I` | Invert pitch |
| `P` | Pause |
| `Enter` | Restart |
| `Backspace` | Back to the menu |
| `H` | Help |
| `M` | Sound on / off |

**First flight:** hold `R` for full throttle, and when you pass about 110 km/h, hold `S` to lift off. Tap `A`/`D` to bank and the plane turns.

## How the code is organised

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | The page: menu, HUD and help screen |
| `src/main.js` | Sets everything up and runs the game loop |
| `src/world.js` | Terrain, water, runway, buildings, trees, clouds, sky and lighting |
| `src/aircraft.js` | The plane's 3D model and flight physics |
| `src/course.js` | The ring course |
| `src/camera.js` | Chase, cockpit, menu and crash cameras |
| `src/hud.js` | Instruments, messages and the target marker |
| `src/input.js` | Keyboard input |
| `src/audio.js` | Engine, wind and effect sounds, made with the Web Audio API |
| `src/effects.js` | Crash explosion |
| `src/noise.js` | Random numbers and noise for generating the island |

### The flight model in a nutshell

120 times a second, `Aircraft.step()` works out:

1. **Where the air is coming from.** The *angle of attack* is the angle between where the nose points and where the plane is actually going.
2. **Rotation.** Your stick inputs (which need airflow to work), plus the plane's natural tendency to point into the airflow like an arrow.
3. **Forces.** Gravity, thrust from the propeller, lift (which grows with speed² and angle of attack, until the wing *stalls*), and drag.
4. **Movement.** Velocity changes by force × time, and position changes by velocity × time.
5. **The ground.** A gentle touchdown on flat ground is a landing; anything else is a crash.

## Ideas for what to add next

- Touch or gamepad controls
- Different planes (a fast jet, a slow glider)
- A day/night cycle or weather
- More missions, such as landing on a tiny island or flying under bridges
- A minimap
