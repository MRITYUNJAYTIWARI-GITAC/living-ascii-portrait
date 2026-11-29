# Living ASCII Portrait

An interactive, animated ASCII portrait built with HTML Canvas and plain JavaScript.
A photo is turned into thousands of characters. They fall into place, the camera zooms
into the face, and the portrait comes alive: the eyes blink and follow your cursor, the
hair sways, the body breathes, and the characters ripple away from your pointer.

**Live demo:** https://mrityunjaytiwari-gitac.github.io/living-ascii-portrait/

## Features

- **In-browser conversion.** Background removal, tone mapping and ASCII conversion all
  run in the browser. To change the portrait, you only replace the photo. No Python step.
- **Cinematic reveal.** The characters rain down and lock into place, then the camera zooms into the face.
- **Living face.** The eyes blink at random (sometimes twice) and the gaze follows the
  cursor. When idle, the eyes drift on their own.
- **Motion.** Flowing hair, stray strands, gentle breathing and a slow camera drift.
- **Interaction.** Characters push away from the cursor on spring physics, and clicks or
  taps send out ripples.
- **Glow, vignette and themes:** `silver`, `matrix`, `amber`, `ice`, `rose`, `gold`.
- **Capture.** Press **S** to save a PNG or **V** to record a 14-second video clip.
- **Works on phones.** Touch is supported, and the detail level adapts to the screen.
- **Try your own photo.** Drag any photo onto the page to see it in ASCII. The photo stays on your device.

## Files

| File | What it does |
|---|---|
| `index.html` | Page structure |
| `style.css` | Full-screen layout and UI |
| `config.js` | **Your settings:** photo, face points, caption, theme |
| `portrait.js` | Engine: image analysis, rendering, animation, interaction |
| `me.webp` | The portrait photo (background removed) |

## Use your own photo

1. **Pick a photo.** Chest-up, facing the camera, both eyes visible. A plain background works
   best. A background-removed PNG (for example from remove.bg) works even better.
2. Save it in this folder as `me.jpg`, or set `image:` in `config.js` to its file name.
3. Open the site with **`?setup`** at the end of the URL, for example
   `http://127.0.0.1:5500/index.html?setup` or `https://<you>.github.io/<repo>/?setup`.
4. Click **the eye on the left side of the picture**, then **the eye on the right side**,
   then **the bottom of your chin**.
5. Click **Copy** and paste the three lines into `config.js` in place of the old
   `leftEye` / `rightEye` / `chin` lines.

That's it. Reload the page without `?setup`.

## Run locally

Browsers won't let a page read image pixels when you open `index.html` by double-clicking it.
Use a local server instead:

- **VS Code:** install the *Live Server* extension, then right-click `index.html` and choose
  **Open with Live Server**.
- **Or in a terminal:** run `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

## Host it on GitHub Pages

1. Create a new **public** repository on GitHub, for example `ascii-portrait`.
2. Upload the files: open **Add file → Upload files**, drag in everything in this folder
   (including your photo), then click **Commit changes**.
   Or push from the command line:
   ```bash
   git init
   git add .
   git commit -m "Living ASCII portrait"
   git branch -M main
   git remote add origin https://github.com/<your-username>/ascii-portrait.git
   git push -u origin main
   ```
3. Go to **Settings → Pages**. Under *Build and deployment*, set **Source: Deploy from a branch**,
   **Branch: `main`** and **folder: `/ (root)`**, then click **Save**.
4. Wait about a minute. Your site will be at `https://<your-username>.github.io/ascii-portrait/`.

> If you name the repository `<your-username>.github.io`, the portrait becomes your main
> GitHub Pages site at `https://<your-username>.github.io/`.

## Settings (`config.js`)

| Setting | Default | Notes |
|---|---|---|
| `image` | `'me.jpg'` | Photo file name |
| `leftEye`, `rightEye`, `chin` | — | Face points as 0–1 fractions. Get them from `?setup` |
| `caption` | your name | Text under the portrait. Use `''` to hide it |
| `theme` | `'silver'` | `silver`, `matrix`, `amber`, `ice`, `rose`, `gold` |
| `hair` | `'short'` | Use `'long'` for more flowing motion |
| `columns` | `140` | Detail level. Raised automatically if the face is small |
| `zoom` | `true` | Cinematic zoom into the face |
| `glow` | `0.45` | Bloom strength. `0` turns it off |
| `removeBackground` | `true` | Auto-removes a plain background |
| `bgTolerance` | `0.16` | Raise it if background bits remain. Lower it if your outline gets cut |
| `shadowFloor` | `0.16` | Keeps dark hair and clothes visible on black |
| `contrast`, `gamma`, `sharpen`, `equalize`, `brightness` | | Tone tuning |

URL options: `?setup`, `?theme=matrix`, `?cols=180`, `?nozoom`

Keys: **R** replays, **Z** toggles zoom, **S** saves a PNG, **V** records a video.
In setup mode, **P** toggles the photo underlay.

## Phone wallpaper

- **Video (works on the lock screen):** open the site with
  `?loop=12&cols=180&caption=&focusy=0.56&zoomto=1.3&autoripple` and record it, or use the ready-made MP4.
  Every motion repeats exactly every 12 seconds, so the video loops seamlessly.
- **Live wallpaper with touch ripples (home screen):** the `android-wallpaper/` folder is a small
  Android app that runs the same animation natively. GitHub Actions builds it on every push and
  publishes the APK under **Releases → wallpaper-latest**. Install it, open **ASCII Portrait** and tap
  **Set wallpaper**.

Extra URL options: `?loop=12` (seamless loop), `?autoripple` (scheduled ripples), `?zoomto=1.3`,
`?focusy=0.56` (vertical position of the face), `?caption=` (empty hides the caption).

## Credits

Inspired by [Living-ASCII-Portrait](https://github.com/mishratanya2311/Living-ASCII-Portrait)
by mishratanya2311. This version is a fresh implementation: it converts any photo in the
browser instead of using pre-generated data.
