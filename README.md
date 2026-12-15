# 3D Hall

An interactive Three.js web app for planning an event or wedding hall: a **63 m × 18 m × 8 m** hall with a full-width stage, side and centre stairs, and wedding decor. You can resize the hall and decorate it with real-life 3D furniture, flowers and lights.

## What you can do
- **Views:** Aisle, Stage, Side stairs, Whole hall, Floor plan and Entrance.
- **Edit** (button above the bottom bar): pieces are locked while you look around. In Edit mode, tap a piece to select it, then drag it; tap **Done** to lock everything again. Adding a piece turns Edit mode on.
- **Plan** (top bar, or P): a top-down floor plan with a 1 m grid and area names. In Edit mode, pieces snap to 25 cm. The edit bar shows each piece's size and distance from the centre line and the stage; arrow keys nudge it 10 cm (Shift: 50 cm).
- **Walk:** start at the doors like a guest, stroll at a real walking pace (or faster), bump into tables instead of walking through them, and use **Next spot** to hop between the areas. Joystick, W A S D or a game controller.
- **Fly** (top bar, or F): glide through the hall like a small drone. Tap anywhere to fly there, drag to look, use the joystick or W A S D to move where you look, hold the arrows (or E / Q) to go up and down, or tap an area name. Fly up through the ceiling to see the whole hall from above.
- **Tour:** a smooth fly-through of every area of the event, naming each one as it arrives.
- **Decorate:** about 85 pieces (including flower clouds, a flower tunnel arch, OOTD spot, photobooth, check-in desk, wishing tree and a portable air cooler) in seven groups (English garden, seating, tables, flowers and plants, lighting, décor, stage and music).
  - Pieces marked **REAL** are free CC0 scanned or modelled objects from [Poly Haven](https://polyhaven.com), shown at their true real-world size. They load the first time you use them.
  - The others (Chiavari chairs, banquet tables, flower arch, flower wall, cake table, royal umbrella, piano and more) are built in code and can be **recoloured**.
  - Tap a piece to add it, drag it into place, then turn, resize, recolour, copy or remove it from the bar at the bottom. Small pieces sit on top of tables when you drop them there.
  - **Seat my guests** fills the hall with banquet tables. **Undo** and **Clear all** are there too.
  - A small collection meter and ranks (Planner → Master designer) count how many different pieces you have tried.
- **Ready-made event — English Garden wedding:** one tap sets the hall to 63 × 18 m (keeping your ceiling height) and lays out a full event in clear zones, in ivory, champagne gold, sage and blush: stone arches and cake on the stage, with flowers tumbling down the stairs; the bride & groom table in the middle, with no backdrop and a wide path round both sides, so the stage stays in view and easy to reach; a round table for eight beside it on each side for the parents; one long family table on the right and one for friends on the left, each in two parts (30 + 30 seats), with buffets and drinks bars along the walls; flower arches over the walkway beside the dining tables, joined by flowers along the top with open sides (none from the standing area to the entrance), and aisle flowers only as far as the dining tables; then an open floor with standing tables on both sides, sweet carts, drinks and festoon lights; at the back a photobooth, OOTD spot, polaroid guest book and check-in on the left, and a hedge photo wall, floral swing and phone guest book on the right; and a large portable air cooler in each corner. Tables use real sizes (80 cm per guest, 1.1 m wide, 75 cm high). Flower-topped curtains line the side walls. Edit mode looks down on the hall like a map (slide, pinch, twist); tap a piece, drag it, and turn it with the gold knob. Every piece can still be moved, recoloured or removed, and Views gets quick views of each area. The plain site address opens this hall for everyone. Old links (`?event=garden`, or shared links to an older design) open it too. Changes a visitor makes are kept; older designs are replaced once when the layout changes (`layout` in `js/events.js`).
- **Hall:** a Classic gold / English garden style switch, size steppers, show/hide stage decor, stairs, roof and measurements, plus carpet and curtain colours.
- **Lighting:** Ceremony, Daylight, Evening gala and Romantic moods, and a **Best look / Smooth** quality switch (Smooth is the default: simpler far-away flowers, fewer lights, and it rests when nothing moves; add `?stats` to the address to measure speed in the console with `hallStats`).
- **Saving and sharing:** your design saves on this device automatically. **Share** copies a link that contains the whole design.

## Files
- `index.html`: page layout
- `css/app.css`: interface styles (glass panels, light and dark mode)
- `js/app.js`: the hall, camera, walk mode, decorating, saving and interface
- `js/catalog.js`: the decor catalogue, including the pieces built in code (with the English garden collection) and the Poly Haven loader
- `js/events.js`: ready-made event layouts, worked out from the hall size

When you change a file, bump the build stamp everywhere it appears (the `?v=` links in `index.html` and `js/app.js`, `BUILD` in `index.html`, and `version.json`) so browsers fetch the new copy. For example:
```bash
grep -rl 20261216g index.html js/app.js version.json | xargs sed -i '' 's/20261216g/NEWSTAMP/g'
```
Visitors whose browser still holds an old page are reloaded onto the new build automatically, because `index.html` checks `version.json`.

## Preview locally
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080`.

## Publish
The site is plain static files with no build step. You can host the folder on Cloudflare Pages, Netlify Drop or GitHub Pages.
