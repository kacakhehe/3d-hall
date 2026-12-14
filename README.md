# 3D Hall

An interactive Three.js web app for planning an event or wedding hall: a **100 m × 20 m × 8 m** hall with a full-width stage, side and centre stairs, and wedding decor. You can resize the hall and decorate it with real-life 3D furniture, flowers and lights.

## What you can do
- **Views:** Aisle, Stage, Side stairs, Whole hall, Floor plan and Entrance, plus a slow **Tour** and **Walk** mode (joystick, W A S D, or a game controller).
- **Decorate:** about 80 pieces in seven groups (English garden, seating, tables, flowers and plants, lighting, décor, stage and music).
  - Pieces marked **REAL** are free CC0 scanned or modelled objects from [Poly Haven](https://polyhaven.com), shown at their true real-world size. They load the first time you use them.
  - The others (Chiavari chairs, banquet tables, flower arch, flower wall, cake table, royal umbrella, piano and more) are built in code and can be **recoloured**.
  - Tap a piece to add it, drag it to move it, then turn, resize, recolour, copy or remove it from the bar at the bottom. Small pieces sit on top of tables when you drop them there.
  - **Seat my guests** fills the hall with banquet tables. **Undo** and **Clear all** are there too.
  - A small collection meter and ranks (Planner → Master designer) count how many different pieces you have tried.
- **Ready-made event — English Garden wedding:** one tap lays out a full event (stone arches on the stage, flower urns and hydrangeas along a chocolate aisle, a 50-seat family feast table on the left, a bride & groom table, standing mingle tables with a drinks bar and a hedge-wall photo corner, swing and lounge on the right, and a lamp-lit walkway to an arch gateway at the entrance). Every piece can still be moved, recoloured or removed, and Views gets quick views of each area. Direct link that sets it up straight away: `https://kacakhehe.github.io/3d-hall/?event=garden`
- **Hall:** a Classic gold / English garden style switch, size steppers, show/hide stage decor, stairs, roof and measurements, plus carpet and curtain colours.
- **Lighting:** Ceremony, Daylight, Evening gala and Romantic moods, and a **Best look / Smooth** quality switch (Smooth is the default on phones).
- **Saving and sharing:** your design saves on this device automatically. **Share** copies a link that contains the whole design.

## Files
- `index.html`: page layout
- `css/app.css`: interface styles (glass panels, light and dark mode)
- `js/app.js`: the hall, camera, walk mode, decorating, saving and interface
- `js/catalog.js`: the decor catalogue, including the pieces built in code (with the English garden collection) and the Poly Haven loader
- `js/events.js`: ready-made event layouts, worked out from the hall size

When you change a file, bump the build stamp everywhere it appears (the `?v=` links in `index.html` and `js/app.js`, `BUILD` in `index.html`, and `version.json`) so browsers fetch the new copy. For example:
```bash
grep -rl 20261215c index.html js/app.js version.json | xargs sed -i '' 's/20261215c/NEWSTAMP/g'
```
Visitors whose browser still holds an old page are reloaded onto the new build automatically, because `index.html` checks `version.json`.

## Preview locally
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080`.

## Publish
The site is plain static files with no build step. You can host the folder on Cloudflare Pages, Netlify Drop or GitHub Pages.
