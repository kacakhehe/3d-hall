# 3D Hall (100m × 20m)

An interactive Three.js 3D web app modeling a **100m × 20m × 8m** event/wedding hall with a **10m × 20m** full-width stage, left & right side stairs, center ceremonial stairs, and toggleable wedding decor inspired by your reference photo.

## Features
- **Exact Proportions:** 100m length × 20m width × 8m ceiling height, with a 10m × 20m × 1.2m elevated stage.
- **Toggleable Elements:**
  - Wedding Decor & Pelamin (pleated back curtain, gold crests, pelamin backdrop, draped canopy, bridal sofa, cream aisle runner, lush floral arrangements, and 3-tiered gold umbrellas)
  - Side Stairs (left & right with brass handrails)
  - Center Aisle Stairs
  - Guest Banquet Tables (optional layout planning view)
  - Ceiling Cutaway (roof off for bird's-eye inspection)
  - 3D Dimension Guides & Labels
- **Camera Presets & Controls:** Aisle View, Stage & Pelamin, Side Stairs, Full 100m Hall, Top-Down Plan, From Entrance, plus full Orbit/Zoom/Pan and `WASD` / Arrow key walkthrough.
- **Lighting Moods:** Ceremony, Bright, and Evening Gala.

## Preview Locally
Run a quick local server from this folder:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080` in your browser.

## Share with Everyone (Free Hosting Options)
Because this is a single self-contained `index.html` file with zero build steps, you can publish it in under 1 minute:

1. **Cloudflare Pages (Recommended):**
   - Go to [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Upload assets**.
   - Drag and drop this folder (or `index.html`), and you immediately get a public `https://your-hall.pages.dev` link anyone can open on phone or desktop.
2. **Netlify Drop:**
   - Drag and drop this folder onto [app.netlify.com/drop](https://app.netlify.com/drop) for an instant public URL.
3. **GitHub Pages:**
   - Push `index.html` to a GitHub repository and enable **Settings → Pages → Deploy from branch**.
