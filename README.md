# 3D Hall

An interactive Three.js web app for planning an event or wedding hall: a **63 m × 18 m × 8 m** hall with a full-width stage, side and centre stairs, and wedding decor. You can resize the hall and decorate it with real-life 3D furniture, flowers and lights.

## What you can do
- **Views:** Aisle, Stage, Side stairs, Whole hall, Floor plan and Entrance.
- **Plan** (top bar, or P): a top-down floor plan with a 1 m grid and area names. Drag pieces to arrange them; they snap to 25 cm. The edit bar shows each piece's size and distance from the centre line and the stage; arrow keys nudge it 10 cm (Shift: 50 cm).
- **Walk:** start at the doors like a guest, stroll at a real walking pace (or faster), bump into tables instead of walking through them, and use **Next spot** to hop between the areas. Joystick, W A S D or a game controller.
- **Tour:** a smooth fly-through of every area of the event, naming each one as it arrives.
- **Decorate:** about 85 pieces (including flower clouds, a flower tunnel arch, OOTD spot, photobooth, check-in desk, wishing tree and a portable air cooler) in seven groups (English garden, seating, tables, flowers and plants, lighting, décor, stage and music).
  - Pieces marked **REAL** are free CC0 scanned or modelled objects from [Poly Haven](https://polyhaven.com), shown at their true real-world size. They load the first time you use them.
  - The others (Chiavari chairs, banquet tables, flower arch, flower wall, cake table, royal umbrella, piano and more) are built in code and can be **recoloured**.
  - Tap a piece to add it, drag it to move it, then turn, resize, recolour, copy or remove it from the bar at the bottom. Small pieces sit on top of tables when you drop them there.
  - **Seat my guests** fills the hall with banquet tables. **Undo** and **Clear all** are there too.
  - A small collection meter and ranks (Planner → Master designer) count how many different pieces you have tried.
- **Ready-made event — English Garden wedding:** one tap sets the hall to 63 × 18 m (keeping your ceiling height) and lays out a full event in clear zones: stone arches, piano and flower clouds on the stage; the bride & groom table at the front left, looking down the family feast (two face-to-face rows, 60 seats), then a flower divider and the friends' feast (two more rows, 40 seats); an OOTD spot at the front right, standing tables and a drinks bar to the middle, then the cake table; at the back a wishing tree, photobooth and guest check-in on the left, and a hedge photo wall, floral swing, lounge and a second OOTD spot on the right; flower beds lining the whole aisle floor with flower pedestals and a flower tunnel; and a large portable air cooler in each corner with space kept clear around it. Tables use real sizes (80 cm per guest, 1.1 m wide, 75 cm high). Every piece can still be moved, recoloured or removed, and Views gets quick views of each area. Direct link that sets it up straight away: `https://kacakhehe.github.io/3d-hall/?event=garden`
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
grep -rl 20261215l index.html js/app.js version.json | xargs sed -i '' 's/20261215l/NEWSTAMP/g'
```
Visitors whose browser still holds an old page are reloaded onto the new build automatically, because `index.html` checks `version.json`.

## Preview locally
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080`.

## Publish
The site is plain static files with no build step. You can host the folder on Cloudflare Pages, Netlify Drop or GitHub Pages.
